import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../../test/d1';
import { makeListing, OK_VERDICT } from '../../test/fixtures';
import { blockedSellers, refreshSellerCounts, upsertListings } from './listings';
import { activeUsers, ensureUser, setUserFlag } from './users';
import { insertDeal } from './deals';

let db: D1Database;
let dispose: () => Promise<void>;
beforeEach(async () => ({ db, dispose } = await createTestDb()));
afterEach(async () => dispose());

const now = new Date('2026-11-30T12:00:00Z');

describe('listings repo', () => {
  it('detects new listings and price changes', async () => {
    const a = makeListing({ priceUsd: 5000 });
    const first = await upsertListings(db, [{ listing: a, verdict: OK_VERDICT }], now);
    expect([...first.newIds]).toEqual([a.id]);

    const again = await upsertListings(db, [{ listing: { ...a, priceUsd: 4700 }, verdict: OK_VERDICT }], now);
    expect(again.newIds.size).toBe(0);
    expect(again.priceChanged.get(a.id)).toBe(5000);

    const row = await db.prepare('SELECT price_usd, price_prev_usd FROM listings WHERE id = ?').bind(a.id).first();
    expect(row).toEqual({ price_usd: 4700, price_prev_usd: 5000 });
  });

  it('counts listings per seller in the 60-day window', async () => {
    const key = 'a'.repeat(64);
    const items = [1, 2, 3].map(() => ({ listing: makeListing({ sellerKey: key }), verdict: OK_VERDICT }));
    await upsertListings(db, items, now);
    const counts = await refreshSellerCounts(db, [key], now);
    expect(counts.get(key)).toBe(3);
    expect((await blockedSellers(db, [key])).size).toBe(0);
  });
});

describe('users and deals', () => {
  it('creates users with defaults and dedups deals', async () => {
    await ensureUser(db, 42);
    const users = await activeUsers(db);
    expect(users[0]?.settings).toMatchObject({ userId: 42, lang: 'ru', baseCostsUsd: 150, minProfitUsd: 800, quietHours: { from: 23, to: 7 } });

    const l = makeListing();
    await upsertListings(db, [{ listing: l, verdict: OK_VERDICT }], now);
    expect(await insertDeal(db, l.id, 42, 900, [], now)).toBe(true);
    expect(await insertDeal(db, l.id, 42, 900, [], now)).toBe(false);

    await setUserFlag(db, 42, 'paused', true);
    expect(await activeUsers(db)).toEqual([]);
  });
});
