import { describe, expect, it } from 'vitest';
import { EMPTY_VERDICT, type Source } from '@cars/shared/contracts';
import { loadConfig } from './config';
import { BlockedError, NetworkError } from './http';
import { DEFAULT_CYCLE_CONFIG, runCycle } from './poll';
import { createRunners, runRound, type SourceRunner } from './round';
import type { CycleStats, IngestItem } from './sender';
import { createAutoriaSource, KHARKIV_STATE_ID } from './sources/autoria';
import { createOlxSource } from './sources/olx';
import { emptyState, markSeen, type CollectorState } from './state';
import { fixture, makeListing } from './testing/fixtures';

const NOW = new Date('2026-12-01T10:30:00.000Z');
const verdict = () => ({ ...EMPTY_VERDICT, hideReasons: [], flags: [], matched: [] });
const OLX_HTML = fixture('olx-search.html');

const seeded = (ids: string[]): CollectorState => {
  const s = emptyState();
  for (const id of ids) {
    const [source, ext] = id.split(':') as [Source, string];
    markSeen(s, makeListing(Number(ext), { id, source, externalId: ext }), '2026-12-01T09:00:00.000Z', true);
  }
  return s;
};

describe('runCycle with the OLX source (card-only)', () => {
  const olx = createOlxSource({ priceToUsd: 12000 });

  function harness(pages: Record<number, string>) {
    const requested: string[] = [];
    const get = async (url: string) => {
      requested.push(url);
      for (const [n, html] of Object.entries(pages)) if (olx.searchUrl(Number(n)) === url) return html;
      throw new Error(`unexpected request ${url}`);
    };
    return { requested, deps: { source: olx, get, verdict, now: () => NOW } };
  }

  it('first run: reads only page 1, sends every new ad at once, never opens listing pages', async () => {
    const state = emptyState();
    const { deps, requested } = harness({ 0: OLX_HTML, 1: OLX_HTML });
    const r = await runCycle(state, deps, DEFAULT_CYCLE_CONFIG);
    expect(requested).toEqual([olx.searchUrl(0)]);
    expect(r.items.map((i) => i.listing.id)).toEqual(['olx:900000001', 'olx:900000002', 'olx:900000003', 'olx:900000006']);
    expect(r.skippedCount).toBe(2);
    expect(state.pending).toEqual([]);
    expect(Object.keys(state.seen)).toHaveLength(4);
    expect(state.seen['olx:900000002']!.details?.sellerKey).toMatch(/^[a-f0-9]{64}$/);
  });

  it('second run: the same ads (promoted included) are not sent again', async () => {
    const state = emptyState();
    const { deps } = harness({ 0: OLX_HTML });
    await runCycle(state, deps, DEFAULT_CYCLE_CONFIG);
    const r = await runCycle(state, deps, DEFAULT_CYCLE_CONFIG);
    expect(r.items).toEqual([]);
    expect(r.newCount).toBe(0);
  });

  it('catch-up ignores promoted ads: known promoted + all-new organic -> next page', async () => {
    const state = seeded(['olx:900000001']); // only the promoted ad is known
    const { deps, requested } = harness({ 0: OLX_HTML, 1: OLX_HTML });
    await runCycle(state, deps, { ...DEFAULT_CYCLE_CONFIG, maxPages: 2 });
    expect(requested).toEqual([olx.searchUrl(0), olx.searchUrl(1)]);
  });

  it('a known organic ad stops catch-up', async () => {
    const state = seeded(['olx:900000003']);
    const { deps, requested } = harness({ 0: OLX_HTML, 1: OLX_HTML });
    await runCycle(state, deps, { ...DEFAULT_CYCLE_CONFIG, maxPages: 2 });
    expect(requested).toEqual([olx.searchUrl(0)]);
  });
});

/** In-memory runner: `get` decides what each request returns. */
function fakeRunner(
  id: Source,
  get: (url: string) => Promise<string>,
  opts: { blockedUntil?: number; state?: CollectorState } = {},
): SourceRunner & { saved: number } {
  const source =
    id === 'olx'
      ? createOlxSource({ priceToUsd: 12000 })
      : {
          id: 'autoria' as const,
          searchUrl: (p: number) => `autoria:${p}`,
          isListingUrl: () => true,
          parseSearchPage: (html: string) => {
            const ids: number[] = JSON.parse(html);
            return { listings: ids.map((n) => makeListing(n)), cardCount: ids.length, skipped: [] };
          },
          parseListingPage: () => ({ externalId: null }),
          mergeDetails: (l: ReturnType<typeof makeListing>) => l,
        };
  const runner = {
    source,
    fetcher: { getText: get, blockedUntil: opts.blockedUntil ?? 0 },
    state: opts.state ?? emptyState(),
    saved: 0,
    saveState: () => {
      runner.saved++;
    },
  };
  return runner;
}

function fakeSender() {
  const sent: Array<{ source: Source; ids: string[] }> = [];
  const stats: CycleStats[] = [];
  return {
    sent,
    stats,
    addStats: (s: CycleStats) => void stats.push(s),
    sendItems: async (items: readonly IngestItem[], source: Source) => {
      sent.push({ source, ids: items.map((i) => i.listing.id) });
      return { sent: 1, buffered: 0 };
    },
  };
}

const roundDeps = (sender: ReturnType<typeof fakeSender>) => ({
  sender,
  verdict,
  now: () => NOW,
  cycle: { ...DEFAULT_CYCLE_CONFIG, detailsPerCycle: 0, pendingMaxAgeMs: 0 },
});

const autoriaOk = async () => JSON.stringify([1, 2]);

describe('runRound: sources are isolated', () => {
  it('polls autoria then olx, each batch tagged with its source', async () => {
    const sender = fakeSender();
    const a = fakeRunner('autoria', autoriaOk);
    const o = fakeRunner('olx', async () => OLX_HTML);
    const r = await runRound([a, o], roundDeps(sender));
    expect(sender.sent.map((s) => s.source)).toEqual(['autoria', 'olx']);
    expect(sender.sent[0]!.ids).toEqual(['autoria:1', 'autoria:2']);
    expect(sender.sent[1]!.ids).toHaveLength(4);
    expect(a.saved).toBe(1);
    expect(o.saved).toBe(1);
    expect(r.offline).toBe(false);
    expect(r.allBlockedUntil).toBe(0);
  });

  it('OLX 403 does not stop AUTO.RIA', async () => {
    const sender = fakeSender();
    const o = fakeRunner('olx', async (url) => {
      throw new BlockedError(403, url, NOW.getTime() + 60_000);
    });
    const a = fakeRunner('autoria', autoriaOk);
    const r = await runRound([a, o], roundDeps(sender));
    expect(sender.sent.find((s) => s.source === 'autoria')!.ids).toEqual(['autoria:1', 'autoria:2']);
    const olxOutcome = r.outcomes.find((x) => x.source === 'olx')!;
    expect(olxOutcome.status).toBe('done');
    expect(olxOutcome.status === 'done' && olxOutcome.result.blocked).toBeInstanceOf(BlockedError);
  });

  it('an OLX site in backoff is skipped without a request; AUTO.RIA still runs', async () => {
    const sender = fakeSender();
    let olxRequests = 0;
    const o = fakeRunner(
      'olx',
      async () => {
        olxRequests++;
        return OLX_HTML;
      },
      { blockedUntil: NOW.getTime() + 10 * 60_000 },
    );
    const a = fakeRunner('autoria', autoriaOk);
    const r = await runRound([a, o], roundDeps(sender));
    expect(olxRequests).toBe(0);
    expect(r.outcomes.map((x) => [x.source, x.status])).toEqual([
      ['autoria', 'done'],
      ['olx', 'blocked'],
    ]);
    expect(r.allBlockedUntil).toBe(0);
  });

  it('OLX markup change or a crash does not stop AUTO.RIA', async () => {
    const sender = fakeSender();
    const broken = fakeRunner('olx', async () => '<html>new layout</html>');
    const r1 = await runRound([broken, fakeRunner('autoria', autoriaOk)], roundDeps(sender));
    expect(r1.outcomes[0]!.status === 'done' && r1.outcomes[0]!.result.parseFailed).toBe(true);
    expect(sender.stats[0]!.parseErrors).toBe(1);

    const crashing = fakeRunner('olx', async () => OLX_HTML);
    crashing.saveState = () => {
      throw new Error('disk full');
    };
    const r2 = await runRound([crashing, fakeRunner('autoria', autoriaOk)], roundDeps(sender));
    expect(r2.outcomes.map((x) => x.status)).toEqual(['crashed', 'done']);
    expect(sender.sent.filter((s) => s.source === 'autoria')).toHaveLength(2);
  });

  it('every site in backoff -> earliest unblock time', async () => {
    const t1 = NOW.getTime() + 5 * 60_000;
    const t2 = NOW.getTime() + 2 * 60_000;
    const r = await runRound(
      [fakeRunner('autoria', autoriaOk, { blockedUntil: t1 }), fakeRunner('olx', autoriaOk, { blockedUntil: t2 })],
      roundDeps(fakeSender()),
    );
    expect(r.allBlockedUntil).toBe(t2);
  });

  it('offline only when every source that ran could not reach its site', async () => {
    const down = async (url: string): Promise<string> => {
      throw new NetworkError(url, 'ENOTFOUND');
    };
    const both = await runRound([fakeRunner('autoria', down), fakeRunner('olx', down)], roundDeps(fakeSender()));
    expect(both.offline).toBe(true);
    const one = await runRound([fakeRunner('autoria', autoriaOk), fakeRunner('olx', down)], roundDeps(fakeSender()));
    expect(one.offline).toBe(false);
  });
});

describe('createRunners', () => {
  const base = { INGEST_URL: 'https://x.example.workers.dev/ingest', INGEST_TOKEN: 't', STATE_DIR: '/nonexistent-cars-state' };

  it('one runner per enabled source, separate fetchers and state files', () => {
    const runners = createRunners(loadConfig(base));
    expect(runners.map((r) => r.source.id)).toEqual(['autoria', 'olx']);
    expect(runners[0]!.fetcher).not.toBe(runners[1]!.fetcher);
    expect(runners[1]!.source.searchUrl(0)).toMatch(/^https:\/\/www\.olx\.ua\/uk\/transport\/legkovye-avtomobili\/kha\//);
    expect(runners[0]!.source.searchUrl(0)).toBe(
      createAutoriaSource({ stateId: KHARKIV_STATE_ID, priceToUsd: 12000 }).searchUrl(0),
    );
  });

  it('SOURCES=autoria disables OLX', () => {
    expect(createRunners(loadConfig({ ...base, SOURCES: 'autoria' })).map((r) => r.source.id)).toEqual(['autoria']);
  });
});
