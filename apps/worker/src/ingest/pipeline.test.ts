import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Deal, IngestBatch, Listing, UserSettings } from '@cars/shared/contracts';
import { createTestDb } from '../../test/d1';
import { makeListing, OK_VERDICT } from '../../test/fixtures';
import { ensureUser } from '../db/users';
import { processBatch } from './pipeline';
import type { Notifier, SendOutcome } from './notifier';

let db: D1Database;
let dispose: () => Promise<void>;
beforeEach(async () => ({ db, dispose } = await createTestDb()));
afterEach(async () => dispose());

const now = new Date('2026-11-30T12:00:00.000Z');

function batch(listings: Listing[], hide = false): IngestBatch {
  return {
    collectorId: 'home-1',
    sentAt: now.toISOString(),
    source: 'autoria',
    listings: listings.map((listing) => ({
      listing,
      textVerdict: hide ? { hide: true, hideReasons: ['us_import'], flags: [], matched: ['copart'] } : OK_VERDICT,
    })),
    stats: { pagesFetched: 1, httpErrors: 0, parsedCards: listings.length },
  };
}

function recorder(outcome: SendOutcome = 'ok') {
  const sent: { user: UserSettings; deal: Deal }[] = [];
  const notifier: Notifier = {
    async sendDeal(user, deal) {
      sent.push({ user, deal });
      return outcome;
    },
    async sendAlert() {},
  };
  return { sent, notifier };
}

/** Eight comparable Accents around $6000 to establish a market price. */
async function seedMarket() {
  const prices = [5650, 5750, 5850, 5950, 6050, 6150, 6250, 6350];
  const market = prices.map((p) => makeListing({ priceUsd: p, fetchedAt: now.toISOString() }));
  const { notifier } = recorder();
  await (await processBatch(db, batch(market), notifier, now)).notifications;
}

describe('processBatch', () => {
  it('notifies a cheap listing once, with profit before repair', async () => {
    await seedMarket();
    await ensureUser(db, 42);
    const { sent, notifier } = recorder();
    const cheap = makeListing({ priceUsd: 4800, fetchedAt: now.toISOString() });

    const out = await processBatch(db, batch([cheap]), notifier, now);
    await out.notifications;
    expect(out.newIds).toEqual([cheap.id]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.deal.price).toMatchObject({
      marketPriceUsd: 6000,
      method: 'own_median',
      profitBeforeRepairUsd: 6000 - 4800 - 150,
    });

    // Same listing again: no duplicate notification.
    const again = await processBatch(db, batch([cheap]), notifier, now);
    await again.notifications;
    expect(sent).toHaveLength(1);
  });

  it('does not notify listings below the threshold or hidden by text filters', async () => {
    await seedMarket();
    await ensureUser(db, 42);
    const { sent, notifier } = recorder();
    const fair = makeListing({ priceUsd: 5500, fetchedAt: now.toISOString() });
    const usImport = makeListing({ priceUsd: 3000, fetchedAt: now.toISOString() });
    await (await processBatch(db, batch([fair]), notifier, now)).notifications;
    await (await processBatch(db, batch([usImport], true), notifier, now)).notifications;
    expect(sent).toHaveLength(0);

    const row = await db.prepare('SELECT hidden FROM listings WHERE id = ?').bind(usImport.id).first();
    expect(row).toEqual({ hidden: 1 });
  });

  it('records a heartbeat for an empty batch and deactivates users who blocked the bot', async () => {
    await seedMarket();
    await ensureUser(db, 42);
    const { notifier } = recorder('blocked');
    await (await processBatch(db, batch([makeListing({ priceUsd: 4000, fetchedAt: now.toISOString() })]), notifier, now)).notifications;
    const user = await db.prepare('SELECT active FROM users WHERE id = 42').first();
    expect(user).toEqual({ active: 0 });

    await processBatch(db, batch([]), notifier, now);
    const hb = await db.prepare('SELECT last_seen_at FROM collector_heartbeat').first();
    expect(hb).toEqual({ last_seen_at: now.toISOString() });
  });
});

describe('processBatch robustness', () => {
  it('writes nothing when the final batch fails, so a retry re-evaluates the listing', async () => {
    await seedMarket();
    await ensureUser(db, 42);
    const cheap = makeListing({ priceUsd: 4800, fetchedAt: now.toISOString() });
    let failOnce = true;
    const flaky = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'batch') {
          return async (stmts: D1PreparedStatement[]) => {
            if (failOnce) {
              failOnce = false;
              throw new Error('D1 hiccup');
            }
            return target.batch(stmts);
          };
        }
        const v = Reflect.get(target, prop, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const { sent, notifier } = recorder();
    await expect(processBatch(flaky, batch([cheap]), notifier, now)).rejects.toThrow('D1 hiccup');
    expect(await db.prepare('SELECT 1 FROM listings WHERE id = ?').bind(cheap.id).first()).toBeNull();

    const retry = await processBatch(flaky, batch([cheap]), notifier, now);
    await retry.notifications;
    expect(retry.newIds).toEqual([cheap.id]);
    expect(sent).toHaveLength(1);
  });

  it('hides a seller with 3+ cars and a blocked seller, keeping them out of deals', async () => {
    await seedMarket();
    await ensureUser(db, 42);
    const { sent, notifier } = recorder();
    const reseller = 'c'.repeat(64);
    const cars = [1, 2, 3].map(() => makeListing({ priceUsd: 4000, sellerKey: reseller, fetchedAt: now.toISOString() }));
    await (await processBatch(db, batch(cars), notifier, now)).notifications;
    const hidden = await db.prepare('SELECT COUNT(*) AS n FROM listings WHERE seller_key = ? AND hidden = 1').bind(reseller).first();
    expect(hidden?.n).toBe(3);
    expect(sent).toHaveLength(0);

    const blockedKey = 'd'.repeat(64);
    await db.prepare("INSERT INTO sellers (seller_key, listings_60d, blocked, updated_at) VALUES (?, 0, 1, '')").bind(blockedKey).run();
    await (await processBatch(db, batch([makeListing({ priceUsd: 4000, sellerKey: blockedKey, fetchedAt: now.toISOString() })]), notifier, now)).notifications;
    expect(sent).toHaveLength(0);
  });
});

describe('backfill mode', () => {
  it('stores listings as comparables without heartbeat, pricing or notifications', async () => {
    await ensureUser(db, 42);
    const { sent, notifier } = recorder();
    const b = { ...batch([makeListing({ priceUsd: 1000, fetchedAt: now.toISOString() })]), mode: 'backfill' as const, collectorId: 'bootstrap' };
    const out = await processBatch(db, b, notifier, now);
    await out.notifications;
    expect(out.newIds).toHaveLength(1);
    expect(sent).toHaveLength(0);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM collector_heartbeat').first()).toEqual({ n: 0 });
    expect(await db.prepare('SELECT COUNT(*) AS n FROM deals').first()).toEqual({ n: 0 });

    // Backfilled listings now serve as the market for a live listing.
    await processBatch(db, { ...batch([1, 2, 3, 4, 5].map(() => makeListing({ priceUsd: 6000, fetchedAt: now.toISOString() }))), mode: 'backfill' }, notifier, now);
    const live = await processBatch(db, batch([makeListing({ priceUsd: 4500, fetchedAt: now.toISOString() })]), notifier, now);
    await live.notifications;
    expect(sent).toHaveLength(1);
    expect(sent[0]!.deal.price.marketPriceUsd).toBe(6000);
  });
});

describe('backfill refresh', () => {
  it('fills a missing body type on already stored listings', async () => {
    const { notifier } = recorder();
    const l = makeListing({ fetchedAt: now.toISOString() });
    await processBatch(db, { ...batch([l]), mode: 'backfill' }, notifier, now);
    await processBatch(db, { ...batch([{ ...l, bodyType: 'wagon' }]), mode: 'backfill' }, notifier, now);
    const row = await db.prepare('SELECT body_type FROM listings WHERE id = ?').bind(l.id).first();
    expect(row).toEqual({ body_type: 'wagon' });
  });
});

describe('cross-site duplicates', () => {
  it('does not notify the same car twice when it appears on OLX after AUTO.RIA', async () => {
    await seedMarket();
    await ensureUser(db, 42);
    const { sent, notifier } = recorder();
    const ria = makeListing({ priceUsd: 4800, plate: 'AX1234KH', fetchedAt: now.toISOString() });
    await (await processBatch(db, batch([ria]), notifier, now)).notifications;
    expect(sent).toHaveLength(1);

    const olx = makeListing({
      id: 'olx:777', source: 'olx', externalId: '777', url: 'https://www.olx.ua/d/uk/obyavlenie/x-ID1.html',
      priceUsd: 4700, plate: 'AX1234KH', fetchedAt: now.toISOString(),
    });
    await (await processBatch(db, { ...batch([olx]), source: 'olx' }, notifier, now)).notifications;
    expect(sent).toHaveLength(1);

    const other = makeListing({
      id: 'olx:778', source: 'olx', externalId: '778', url: 'https://www.olx.ua/d/uk/obyavlenie/y-ID2.html',
      priceUsd: 4700, plate: 'AX9999KH', fetchedAt: now.toISOString(),
    });
    await (await processBatch(db, { ...batch([other]), source: 'olx' }, notifier, now)).notifications;
    expect(sent).toHaveLength(2);
  });
});

describe('price sanity', () => {
  it('hides listings far below the market and flags deep discounts', async () => {
    await seedMarket();
    await ensureUser(db, 42);
    const { sent, notifier } = recorder();
    const wreck = makeListing({ priceUsd: 1300, fetchedAt: now.toISOString() });
    await (await processBatch(db, batch([wreck]), notifier, now)).notifications;
    expect(sent).toHaveLength(0);
    expect(await db.prepare('SELECT hidden, hide_reasons FROM listings WHERE id = ?').bind(wreck.id).first())
      .toEqual({ hidden: 1, hide_reasons: '["suspicious_price"]' });

    const cheap = makeListing({ priceUsd: 3600, fetchedAt: now.toISOString() });
    await (await processBatch(db, batch([cheap]), notifier, now)).notifications;
    expect(sent).toHaveLength(1);
    expect(sent[0]!.deal.verdict.flags).toContain('too_cheap');
  });
});
