import { describe, expect, it } from 'vitest';
import { EMPTY_VERDICT, IngestBatchSchema, type Listing } from '@cars/shared/contracts';
import { textVerdict } from '@cars/core';
import { BlockedError, HttpError, NetworkError } from './http';
import { DEFAULT_CYCLE_CONFIG, runCycle, type CycleConfig } from './poll';
import { buildBatches } from './sender';
import { createAutoriaSource, KHARKIV_STATE_ID } from './sources/autoria';
import type { CollectorSource, SourceDetails } from './sources/types';
import { emptyState, markSeen, type CollectorState } from './state';
import { fixture, makeListing } from './testing/fixtures';

const NOW = new Date('2026-11-30T23:00:00.000Z');
const verdict = () => ({ ...EMPTY_VERDICT, hideReasons: [], flags: [], matched: [] });

interface FakeDetails extends SourceDetails {
  sellerKey: string;
}

/** Synthetic source: page N lists ids from `pages[N]`, newest first. */
function fakeSource(pages: number[][]): CollectorSource<FakeDetails> {
  return {
    id: 'autoria',
    searchUrl: (p) => `search:${p}`,
    isListingUrl: () => true,
    parseSearchPage: (html) => {
      const ids: number[] = JSON.parse(html);
      return { listings: ids.map((id) => makeListing(id)), cardCount: ids.length, skipped: [] };
    },
    parseListingPage: (html) => ({ externalId: html, sellerKey: 'f'.repeat(64) }),
    mergeDetails: (l, d) => ({ ...l, sellerKey: d.sellerKey }),
  };
}

function harness(pages: number[][], opts: { fail?: Record<string, Error> } = {}) {
  const requested: string[] = [];
  const get = async (url: string) => {
    requested.push(url);
    const err = opts.fail?.[url];
    if (err) throw err;
    const m = /^search:(\d+)$/.exec(url);
    if (m) return JSON.stringify(pages[Number(m[1])] ?? []);
    return /_(\d+)\.html$/.exec(url)![1]!;
  };
  return { requested, deps: { source: fakeSource(pages), get, verdict, now: () => NOW } };
}

const seededState = (ids: number[]): CollectorState => {
  const s = emptyState();
  for (const id of ids) markSeen(s, makeListing(id), '2026-11-30T22:00:00.000Z', true);
  return s;
};

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
const cfg = (over: Partial<CycleConfig> = {}): CycleConfig => ({ ...DEFAULT_CYCLE_CONFIG, ...over });

describe('runCycle: catch-up', () => {
  it('reads only page 0 when it contains already-seen cards', async () => {
    const state = seededState([100]);
    const { deps, requested } = harness([[1, 2, 100], [3, 4]]);
    const r = await runCycle(state, deps, cfg());
    expect(requested.filter((u) => u.startsWith('search:'))).toEqual(['search:0']);
    expect(r.newCount).toBe(2);
  });

  it('walks back while every card is new, at most 5 pages', async () => {
    const state = seededState([999]);
    const pages = [range(1, 20), range(21, 20), range(41, 20), range(61, 20), range(81, 20), range(101, 20)];
    const { deps, requested } = harness(pages);
    const r = await runCycle(state, deps, cfg({ detailsPerCycle: 0 }));
    expect(requested).toEqual(['search:0', 'search:1', 'search:2', 'search:3', 'search:4']);
    expect(r.newCount).toBe(100);
    expect(r.stats).toEqual({ pagesFetched: 5, httpErrors: 0, parsedCards: 100 });
  });

  it('stops at the page where known cards appear again', async () => {
    const state = seededState([30]);
    const { deps, requested } = harness([range(1, 20), range(21, 20), range(41, 20)]);
    const r = await runCycle(state, deps, cfg({ detailsPerCycle: 0 }));
    expect(requested).toEqual(['search:0', 'search:1']);
    expect(r.newCount).toBe(39);
  });

  it('first run (empty state) never crawls history', async () => {
    const { deps, requested } = harness([range(1, 20), range(21, 20)]);
    await runCycle(emptyState(), deps, cfg({ detailsPerCycle: 0 }));
    expect(requested).toEqual(['search:0']);
  });
});

describe('runCycle: new ids and details', () => {
  it('fetches listing pages only for new ids, newest first, within budget', async () => {
    const state = seededState([100]);
    const { deps, requested } = harness([[1, 2, 3, 100]]);
    const r = await runCycle(state, deps, cfg({ detailsPerCycle: 2 }));
    const detailUrls = requested.filter((u) => !u.startsWith('search:'));
    expect(detailUrls).toEqual([makeListing(1).url, makeListing(2).url]);
    expect(r.items.map((i) => i.listing.externalId)).toEqual(['1', '2']);
    expect(r.items.every((i) => i.listing.sellerKey === 'f'.repeat(64))).toBe(true);
    expect(state.pending.map((p) => p.listing.externalId)).toEqual(['3']);

    // Next cycle: id 3 is still pending and is not counted as new again.
    const next = harness([[4, 1, 2, 3, 100]]);
    const r2 = await runCycle(state, next.deps, cfg({ detailsPerCycle: 2 }));
    expect(r2.newCount).toBe(1);
    expect(r2.items.map((i) => i.listing.externalId)).toEqual(['4', '3']);
    expect(state.pending).toEqual([]);
  });

  it('re-sends a seen listing only when its price changed, with cached details', async () => {
    const state = emptyState();
    markSeen(state, makeListing(1, { sellerKey: 'a'.repeat(64), isDealer: false }), NOW.toISOString(), true);
    markSeen(state, makeListing(2), NOW.toISOString(), true);
    const src = fakeSource([]);
    src.parseSearchPage = () => ({
      listings: [makeListing(1, { priceUsd: 5500 }), makeListing(2)],
      cardCount: 2,
      skipped: [],
    });
    const r = await runCycle(state, { source: src, get: async () => '', verdict, now: () => NOW }, cfg());
    expect(r.items).toHaveLength(1);
    expect(r.items[0]!.listing).toMatchObject({ externalId: '1', priceUsd: 5500, sellerKey: 'a'.repeat(64) });
    expect(state.seen['autoria:1']!.priceUsd).toBe(5500);

    const all = await runCycle(state, { source: src, get: async () => '', verdict, now: () => NOW }, cfg({ resendSeen: 'all' }));
    expect(all.items).toHaveLength(2);
  });

  it('drops listings removed before details (404), never sends them', async () => {
    const state = seededState([100]);
    const url = makeListing(1).url;
    const { deps } = harness([[1, 100]], { fail: { [url]: new HttpError(404, url) } });
    const r = await runCycle(state, deps, cfg());
    expect(r.items).toEqual([]);
    expect(state.pending).toEqual([]);
    expect(state.seen['autoria:1']).toBeDefined();
  });

  it('sends without details after too many failed attempts', async () => {
    const state = seededState([100]);
    const url = makeListing(1).url;
    const { deps } = harness([[1, 100]], { fail: { [url]: new HttpError(503, url) } });
    expect((await runCycle(state, deps, cfg({ maxDetailAttempts: 2 }))).items).toEqual([]);
    const r = await runCycle(state, deps, cfg({ maxDetailAttempts: 2 }));
    expect(r.items.map((i) => i.listing.externalId)).toEqual(['1']);
    expect(r.items[0]!.listing.sellerKey).toBeNull();
    expect(r.stats.httpErrors).toBe(1);
  });

  it('sends stale pending listings without details', async () => {
    const state = seededState([100]);
    state.pending.push({ listing: makeListing(7), observedAt: '2026-11-30T20:00:00.000Z', attempts: 0 });
    const { deps } = harness([[100]]);
    const r = await runCycle(state, deps, cfg({ detailsPerCycle: 0, pendingMaxAgeMs: 3600_000 }));
    expect(r.items.map((i) => i.listing.externalId)).toEqual(['7']);
  });
});

describe('runCycle: failures', () => {
  it('blocked on page 0: no further requests, reports the block', async () => {
    const until = NOW.getTime() + 60_000;
    const { deps, requested } = harness([[1]], { fail: { 'search:0': new BlockedError(429, 'search:0', until) } });
    const r = await runCycle(seededState([100]), deps, cfg());
    expect(requested).toEqual(['search:0']);
    expect(r.blocked?.untilMs).toBe(until);
    expect(r.stats.httpErrors).toBe(1);
    expect(r.items).toEqual([]);
  });

  it('blocked while fetching details: keeps the rest pending', async () => {
    const url = makeListing(2).url;
    const state = seededState([100]);
    const { deps } = harness([[1, 2, 3, 100]], {
      fail: { [url]: new BlockedError(403, url, NOW.getTime() + 60_000) },
    });
    const r = await runCycle(state, deps, cfg());
    expect(r.blocked).not.toBeNull();
    expect(r.items.map((i) => i.listing.externalId)).toEqual(['1']);
    expect(state.pending.map((p) => p.listing.externalId)).toEqual(['2', '3']);
  });

  it('network down on page 0 (e.g. just resumed from sleep) -> offline flag, state untouched', async () => {
    const state = seededState([100]);
    const { deps } = harness([[1]], { fail: { 'search:0': new NetworkError('search:0', 'ECONNRESET') } });
    const r = await runCycle(state, deps, cfg());
    expect(r.offline).toBe(true);
    expect(state.pending).toEqual([]);
  });

  it('parse error on the search page is reported, not swallowed as 0 cards', async () => {
    const src = fakeSource([]);
    src.parseSearchPage = () => {
      throw new Error('NO_ITEMS: moved');
    };
    const r = await runCycle(seededState([1]), { source: src, get: async () => '', verdict, now: () => NOW }, cfg());
    expect(r.parseFailed).toBe(true);
    expect(r.stats.pagesFetched).toBe(1);
  });
});

describe('runCycle with the real AUTO.RIA parser and fixtures', () => {
  it('produces items that form a valid IngestBatch', async () => {
    const source = createAutoriaSource({ stateId: KHARKIV_STATE_ID, priceToUsd: 12000 });
    const pages: Record<string, string> = {
      [source.searchUrl(0)]: fixture('autoria-search.html'),
      'https://auto.ria.com/uk/auto_peugeot_308_40739346.html': fixture('autoria-listing-dealer.html'),
    };
    const get = async (url: string) => {
      const html = pages[url];
      if (!html) throw new HttpError(404, url);
      return html;
    };
    // Everything except the Peugeot was seen before at the same price.
    const state = emptyState();
    for (const l of source.parseSearchPage(fixture('autoria-search.html'), NOW).listings) {
      if (l.externalId !== '40739346') markSeen(state, l, NOW.toISOString(), true);
    }
    const r = await runCycle(state, { source, get, verdict: (l: Listing) => textVerdict(l), now: () => NOW }, cfg());
    expect(r.newCount).toBe(1);
    expect(r.items).toHaveLength(1);
    const peugeot = r.items[0]!.listing;
    expect(peugeot).toMatchObject({ externalId: '40739346', isDealer: true, regionId: 7, vin: 'VF3LJAHXWFS152359' });

    const [batch] = buildBatches(r.items, r.stats, {
      collectorId: 'home-1',
      source: 'autoria',
      sentAt: NOW.toISOString(),
    });
    const parsed = IngestBatchSchema.safeParse(batch);
    expect(parsed.success).toBe(true);
    expect(batch!.stats).toEqual({ pagesFetched: 1, httpErrors: 0, parsedCards: 4 });
  });

  it('builds the confirmed public search URL', () => {
    const source = createAutoriaSource({ stateId: KHARKIV_STATE_ID, priceToUsd: 12000 });
    expect(source.searchUrl(1)).toBe(
      'https://auto.ria.com/uk/search/?search_type=1&category=1&price%5B0%5D=1&price%5B2%5D=12000&abroad=0&customs_cleared=1&state%5B0%5D=7&order=7&page=1&limit=20',
    );
    const custom = createAutoriaSource({
      stateId: 7,
      priceToUsd: 1,
      searchUrl: 'https://auto.ria.com/uk/search/?state%5B0%5D=7&order=7&page=0',
    });
    expect(custom.searchUrl(3)).toBe('https://auto.ria.com/uk/search/?state%5B0%5D=7&order=7&page=3');
  });
});
