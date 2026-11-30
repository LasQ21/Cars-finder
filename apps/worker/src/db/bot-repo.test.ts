import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../../test/d1';
import { makeListing, OK_VERDICT } from '../../test/fixtures';
import { D1BotRepo } from './bot-repo';
import { upsertListings } from './listings';
import { recordHeartbeat } from './heartbeat';
import { insertDeal } from './deals';

let db: D1Database;
let dispose: () => Promise<void>;
beforeEach(async () => ({ db, dispose } = await createTestDb()));
afterEach(async () => dispose());

const now = new Date('2026-11-30T12:00:00.000Z');

describe('D1BotRepo', () => {
  it('registers users idempotently and re-activates them', async () => {
    const repo = new D1BotRepo(db, () => now);
    const u = await repo.ensureUser(7, { lang: 'uk' });
    expect(u).toMatchObject({ userId: 7, lang: 'uk', paused: false, active: true, minProfitUsd: 800 });
    await repo.setLang(7, 'ru');
    await repo.setPaused(7, true);
    await db.prepare('UPDATE users SET active = 0 WHERE id = 7').run();
    const again = await repo.ensureUser(7, { lang: 'uk' });
    expect(again).toMatchObject({ lang: 'ru', paused: true, active: true });
  });

  it('stores favorites/feedback once and blocks the seller of a listing', async () => {
    const repo = new D1BotRepo(db, () => now);
    await repo.ensureUser(7, { lang: 'ru' });
    const key = 'b'.repeat(64);
    const a = makeListing({ sellerKey: key });
    const b = makeListing({ sellerKey: key });
    const noSeller = makeListing();
    await upsertListings(db, [a, b, noSeller].map((listing) => ({ listing, verdict: OK_VERDICT })), now);

    await repo.addFavorite(7, a.id);
    await repo.addFavorite(7, a.id);
    await repo.addFavorite(7, 'autoria:unknown');
    await repo.addFeedback(7, a.id, 'reseller');
    await repo.addFeedback(7, a.id, 'reseller');
    expect((await db.prepare('SELECT COUNT(*) AS n FROM favorites').first())?.n).toBe(1);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM feedback').first())?.n).toBe(1);

    expect(await repo.blockSellerByListing(7, noSeller.id)).toEqual({ blocked: false });
    expect(await repo.blockSellerByListing(7, a.id)).toEqual({ blocked: true });
    expect(await db.prepare('SELECT blocked, blocked_by FROM sellers WHERE seller_key = ?').bind(key).first()).toEqual({ blocked: 1, blocked_by: 7 });
    const hidden = await db.prepare('SELECT COUNT(*) AS n FROM listings WHERE seller_key = ? AND hidden = 1').bind(key).first();
    expect(hidden?.n).toBe(2);
  });

  it('reports status for the last 24 hours', async () => {
    const repo = new D1BotRepo(db, () => now);
    expect(await repo.getStatus(7)).toEqual({ lastHeartbeatAt: null, listings24h: 0, deals24h: 0 });
    await repo.ensureUser(7, { lang: 'ru' });
    const l = makeListing();
    await upsertListings(db, [{ listing: l, verdict: OK_VERDICT }], now);
    await insertDeal(db, l.id, 7, 900, [], now);
    await recordHeartbeat(db, 'home-1', {}, now);
    expect(await repo.getStatus(7)).toEqual({ lastHeartbeatAt: now.toISOString(), listings24h: 1, deals24h: 1 });
  });
});
