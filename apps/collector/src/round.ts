import type { FilterVerdict, Listing, Source } from '@cars/shared/contracts';
import type { Config } from './config';
import { PoliteFetcher } from './http';
import { silentLogger, type Logger } from './log';
import { runCycle, type CycleConfig, type CycleResult } from './poll';
import type { CycleStats, IngestItem } from './sender';
import type { CollectorSource } from './sources/types';
import { createAutoriaSource } from './sources/autoria';
import { createOlxSource } from './sources/olx';
import { StateStore, type CollectorState } from './state';

/**
 * One marketplace in the poll loop: its source adapter, its own polite fetcher
 * (one per site, so a block on one site never pauses the other), and its own
 * state file (`state/autoria.json`, `state/olx.json`).
 */
export interface SourceRunner {
  // `any`: runners with different detail types live in one list; runCycle stays generic.
  source: CollectorSource<any>;
  fetcher: { getText(url: string): Promise<string>; readonly blockedUntil: number };
  state: CollectorState;
  saveState(state: CollectorState): void;
}

export interface RoundDeps {
  sender: {
    addStats(s: CycleStats): void;
    sendItems(items: readonly IngestItem[], source: Source): Promise<{ sent: number; buffered: number }>;
  };
  verdict(listing: Listing): FilterVerdict;
  now(): Date;
  log?: Logger;
  cycle: CycleConfig;
}

export type RunnerOutcome =
  | { source: Source; status: 'blocked'; untilMs: number }
  | { source: Source; status: 'done'; result: CycleResult; sent: number; buffered: number }
  | { source: Source; status: 'crashed'; error: string };

export interface RoundResult {
  outcomes: RunnerOutcome[];
  /** Every runner that ran could not reach its site (network down): retry sooner. */
  offline: boolean;
  /** Every runner is in a 403/429 backoff: earliest moment one of them may run again (0 = not all blocked). */
  allBlockedUntil: number;
}

/**
 * One round of the poll loop: each enabled source in order (autoria -> olx).
 * Sources are isolated: a block, a parse failure or even a crash in one never
 * stops the others. Never throws.
 */
export async function runRound(runners: readonly SourceRunner[], deps: RoundDeps): Promise<RoundResult> {
  const log = deps.log ?? silentLogger;
  const outcomes: RunnerOutcome[] = [];
  for (const r of runners) {
    const id = r.source.id;
    const blockedUntil = r.fetcher.blockedUntil;
    if (blockedUntil > deps.now().getTime()) {
      log.warn('site asked us to slow down, skipping it this round', {
        source: id,
        minutes: Math.round((blockedUntil - deps.now().getTime()) / 60_000),
      });
      outcomes.push({ source: id, status: 'blocked', untilMs: blockedUntil });
      continue;
    }
    try {
      const result = await runCycle(
        r.state,
        {
          source: r.source,
          get: (url) => r.fetcher.getText(url),
          verdict: deps.verdict,
          now: deps.now,
          log,
        },
        deps.cycle,
      );
      r.saveState(r.state);
      deps.sender.addStats(result.stats);
      const s = await deps.sender.sendItems(result.items, id);
      log.info('cycle done', {
        source: id,
        pages: result.pagesFetched,
        cards: result.stats.parsedCards,
        skipped: result.skippedCount,
        new: result.newCount,
        pending: r.state.pending.length,
        sent: result.items.length,
        buffered: s.buffered,
        httpErrors: result.stats.httpErrors,
        ...(result.blocked ? { blocked: true } : {}),
        ...(result.parseFailed ? { parseFailed: true } : {}),
      });
      outcomes.push({ source: id, status: 'done', result, sent: s.sent, buffered: s.buffered });
    } catch (e) {
      // Disk full, a bug, ... keep the other sources and the process alive.
      log.error('cycle crashed', { source: id, error: (e as Error).stack ?? String(e) });
      outcomes.push({ source: id, status: 'crashed', error: String(e) });
    }
  }

  const ran = outcomes.filter((o): o is Extract<RunnerOutcome, { status: 'done' }> => o.status === 'done');
  const blocked = outcomes.filter((o): o is Extract<RunnerOutcome, { status: 'blocked' }> => o.status === 'blocked');
  return {
    outcomes,
    offline: ran.length > 0 && ran.every((o) => o.result.offline),
    allBlockedUntil:
      runners.length > 0 && blocked.length === runners.length ? Math.min(...blocked.map((b) => b.untilMs)) : 0,
  };
}

/**
 * One runner per enabled source. Each site gets its own PoliteFetcher (≥ MIN_GAP_SEC
 * between requests to that site, separate 403/429 backoff) and its own state file.
 */
export function createRunners(cfg: Config): SourceRunner[] {
  const fetcher = () =>
    new PoliteFetcher({
      userAgent: cfg.userAgent,
      minGapMs: cfg.minGapSec * 1000,
      timeoutMs: cfg.requestTimeoutSec * 1000,
    });
  const make = (id: Source): SourceRunner => {
    const store = new StateStore(cfg.stateDir, `${id}.json`);
    return { source: createSource(id, cfg), fetcher: fetcher(), state: store.load(), saveState: (s) => store.save(s) };
  };
  return cfg.sources.map(make);
}

/** Source adapter for one marketplace id. Exhaustive: a new Source must be handled here. */
export function createSource(id: Source, cfg: Config): CollectorSource<any> {
  switch (id) {
    case 'autoria':
      return createAutoriaSource({ stateId: cfg.regionId, priceToUsd: cfg.priceToUsd, searchUrl: cfg.searchUrl });
    case 'olx':
      return createOlxSource({ priceToUsd: cfg.priceToUsd, searchUrl: cfg.olxSearchUrl });
    case 'rst':
      // The RST.ua parser is not written yet (its markup must first be captured
      // from home with `pnpm rst-probe`); config never enables it, see ALL_SOURCES.
      throw new Error('RST.ua source is not available yet: run `pnpm rst-probe` from home first');
  }
}

