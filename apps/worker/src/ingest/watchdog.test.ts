import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../env';
import { createTestDb } from '../../test/d1';
import { makeListing, OK_VERDICT } from '../../test/fixtures';
import { recordHeartbeat } from '../db/heartbeat';
import { upsertListings } from '../db/listings';
import { runWatchdog } from './index';
import type { Notifier } from './notifier';

let db: D1Database;
let dispose: () => Promise<void>;
beforeEach(async () => ({ db, dispose } = await createTestDb()));
afterEach(async () => dispose());

const env = () => ({ DB: db }) as unknown as Env;
const t0 = new Date('2026-11-30T12:00:00.000Z');
const minutes = (m: number) => new Date(t0.getTime() + m * 60_000);

function alerts() {
  const sent: string[] = [];
  const notifier: Notifier = { sendDeal: async () => 'ok', sendAlert: async (t) => void sent.push(t) };
  return { sent, notifier };
}

describe('runWatchdog', () => {
  it('alerts once per hour when the collector is silent', async () => {
    await recordHeartbeat(db, 'home-1', {}, t0);
    await upsertListings(db, [{ listing: makeListing(), verdict: OK_VERDICT }], t0);
    const { sent, notifier } = alerts();
    await runWatchdog(env(), minutes(10), notifier);
    expect(sent).toHaveLength(0);
    await runWatchdog(env(), minutes(25), notifier);
    await runWatchdog(env(), minutes(40), notifier);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/молчит/);
    await runWatchdog(env(), minutes(90), notifier);
    expect(sent).toHaveLength(2);
  });

  it('alerts on parse errors and on no new listings', async () => {
    await recordHeartbeat(db, 'home-1', { parseErrors: 1 }, t0);
    const { sent, notifier } = alerts();
    await runWatchdog(env(), minutes(1), notifier);
    expect(sent[0]).toMatch(/вёрстку/);

    await recordHeartbeat(db, 'home-2', { parseErrors: 0 }, t0);
    await runWatchdog(env(), minutes(2), notifier);
    expect(sent[1]).toMatch(/ни одного нового/);
  });
});
