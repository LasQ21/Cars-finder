import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeListing } from './testing/fixtures';
import {
  StateStore,
  emptyState,
  markSeen,
  partitionNew,
  pruneState,
  shouldFetchNextPage,
  withCachedDetails,
} from './state';

const NOW = '2026-11-30T23:00:00.000Z';
const page = (from: number, n = 20) => Array.from({ length: n }, (_, i) => makeListing(from + i));

describe('partitionNew', () => {
  it('separates unseen ids from seen and pending ones', () => {
    const s = emptyState();
    markSeen(s, makeListing(1), NOW, false);
    s.pending.push({ listing: makeListing(2), observedAt: NOW, attempts: 0 });
    const { fresh, known } = partitionNew([makeListing(1), makeListing(2), makeListing(3), makeListing(3)], s);
    expect(fresh.map((l) => l.externalId)).toEqual(['3']);
    expect(known.map((l) => l.externalId)).toEqual(['1', '2']);
  });
});

describe('shouldFetchNextPage (catch-up)', () => {
  const seeded = () => {
    const s = emptyState();
    markSeen(s, makeListing(999), NOW, false);
    return s;
  };

  it('goes deeper only when every card on the page is new', () => {
    const s = seeded();
    expect(shouldFetchNextPage({ pageListings: page(1), state: s, pageIndex: 0, maxPages: 5 })).toBe(true);
    const mixed = [...page(1, 19), makeListing(999)];
    expect(shouldFetchNextPage({ pageListings: mixed, state: s, pageIndex: 0, maxPages: 5 })).toBe(false);
  });

  it('stops at the page limit (≤ 5 pages)', () => {
    const s = seeded();
    expect(shouldFetchNextPage({ pageListings: page(1), state: s, pageIndex: 3, maxPages: 5 })).toBe(true);
    expect(shouldFetchNextPage({ pageListings: page(1), state: s, pageIndex: 4, maxPages: 5 })).toBe(false);
  });

  it('does not crawl history on the very first run or on an empty page', () => {
    expect(shouldFetchNextPage({ pageListings: page(1), state: emptyState(), pageIndex: 0, maxPages: 5 })).toBe(false);
    expect(shouldFetchNextPage({ pageListings: [], state: seeded(), pageIndex: 0, maxPages: 5 })).toBe(false);
  });
});

describe('markSeen / withCachedDetails', () => {
  it('remembers details and re-applies them to a later card', () => {
    const s = emptyState();
    const detailed = makeListing(5, { sellerKey: 'a'.repeat(64), isDealer: true, vin: '1FMCU9GX2EUA39113' });
    s.pending.push({ listing: makeListing(5), observedAt: NOW, attempts: 1 });
    markSeen(s, detailed, NOW, true);
    expect(s.pending).toHaveLength(0);

    const later = makeListing(5, { priceUsd: 5500 });
    markSeen(s, later, '2026-12-01T00:00:00.000Z', false);
    expect(s.seen['autoria:5']).toMatchObject({ firstSeenAt: NOW, priceUsd: 5500 });
    expect(withCachedDetails(later, s.seen['autoria:5'])).toMatchObject({
      priceUsd: 5500,
      sellerKey: 'a'.repeat(64),
      isDealer: true,
      vin: '1FMCU9GX2EUA39113',
    });
  });
});

describe('pruneState', () => {
  it('drops old ids, caps seen by recency and caps pending', () => {
    const s = emptyState();
    markSeen(s, makeListing(1), '2026-10-01T00:00:00.000Z', false); // > 30 days
    markSeen(s, makeListing(2), '2026-11-29T00:00:00.000Z', false);
    markSeen(s, makeListing(3), '2026-11-30T00:00:00.000Z', false);
    for (let i = 0; i < 5; i++) s.pending.push({ listing: makeListing(100 + i), observedAt: NOW, attempts: 0 });
    pruneState(s, new Date(NOW), { maxSeen: 1, maxAgeDays: 30, maxPending: 2 });
    expect(Object.keys(s.seen)).toEqual(['autoria:3']);
    expect(s.pending.map((p) => p.listing.externalId)).toEqual(['100', '101']);
  });
});

describe('StateStore', () => {
  let dir: string;
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('round-trips state atomically and starts empty when missing', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-state-'));
    const store = new StateStore(path.join(dir, 'state'));
    expect(store.load()).toEqual(emptyState());
    const s = emptyState();
    markSeen(s, makeListing(1), NOW, false);
    store.save(s);
    expect(store.load()).toEqual(s);
    expect(fs.readdirSync(path.join(dir, 'state'))).toEqual(['autoria.json']);
  });

  it('moves a corrupt file aside instead of crashing', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-state-'));
    fs.writeFileSync(path.join(dir, 'autoria.json'), '{"version":1,"seen":{');
    const store = new StateStore(dir);
    expect(store.load()).toEqual(emptyState());
    expect(fs.readdirSync(dir).some((f) => f.startsWith('autoria.json.corrupt-'))).toBe(true);
  });
});
