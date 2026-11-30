import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../env';
import { createTestDb } from '../../test/d1';
import { makeListing, OK_VERDICT } from '../../test/fixtures';
import { app } from '../index';

let db: D1Database;
let dispose: () => Promise<void>;
beforeEach(async () => ({ db, dispose } = await createTestDb()));
afterEach(async () => dispose());

const env = (): Env => ({
  DB: db, MINIAPP_URL: 'https://x.pages.dev', BOT_TOKEN: '1:T', WEBHOOK_SECRET: 'w',
  INGEST_TOKEN: 'secret-token', ALLOWED_USER_IDS: '1', DEV_USER_ID: '1',
});
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

function post(body: string, token = 'secret-token') {
  return app.request('/ingest', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body,
  }, env(), ctx);
}

const valid = () => JSON.stringify({
  collectorId: 'home-1',
  sentAt: new Date().toISOString(),
  source: 'autoria',
  listings: [{ listing: makeListing(), textVerdict: OK_VERDICT }],
  stats: { pagesFetched: 1, httpErrors: 0, parsedCards: 1 },
});

describe('POST /ingest', () => {
  it('requires the bearer token', async () => {
    expect((await post(valid(), 'wrong')).status).toBe(401);
  });
  it('rejects invalid JSON and invalid batches', async () => {
    expect((await post('{nope')).status).toBe(400);
    expect((await post(JSON.stringify({ collectorId: 'x' }))).status).toBe(400);
  });
  it('rejects bodies over 1 MB counted in bytes', async () => {
    const big = JSON.stringify({ pad: 'ж'.repeat(600_000) }); // ~1.2 MB in UTF-8
    expect((await post(big)).status).toBe(413);
  });
  it('accepts a valid batch and reports new ids', async () => {
    const res = await post(valid());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { accepted: number; newIds: string[] };
    expect(body.accepted).toBe(1);
    expect(body.newIds).toHaveLength(1);
  });
});
