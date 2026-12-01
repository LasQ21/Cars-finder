import type { FilterVerdict, Listing } from '@cars/shared/contracts';
import { BlockedError, HttpError, NetworkError } from './http';
import { silentLogger, type Logger } from './log';
import type { IngestItem, CycleStats } from './sender';
import type { CollectorSource, SourceDetails } from './sources/types';
import {
  markSeen,
  partitionNew,
  pruneState,
  shouldFetchNextPage,
  withCachedDetails,
  type CollectorState,
} from './state';

export interface CycleConfig {
  /** Pages to walk back when every card on a page is new (≤ 5). */
  maxPages: number;
  /** Listing pages fetched per cycle (each is one more request ≥ 3 s apart). */
  detailsPerCycle: number;
  /** Pending listings older than this are sent without details. */
  pendingMaxAgeMs: number;
  /** Fetch attempts per listing page before sending without details. */
  maxDetailAttempts: number;
  /** 'changed': re-send seen listings only when the price changed; 'all': every time. */
  resendSeen: 'changed' | 'all';
}

export const DEFAULT_CYCLE_CONFIG: CycleConfig = {
  maxPages: 5,
  detailsPerCycle: 8,
  pendingMaxAgeMs: 2 * 3600_000,
  maxDetailAttempts: 3,
  resendSeen: 'changed',
};

export interface CycleDeps<D extends SourceDetails> {
  source: CollectorSource<D>;
  /** Polite, serialized GET (PoliteFetcher.getText). */
  get(url: string): Promise<string>;
  verdict(listing: Listing): FilterVerdict;
  now(): Date;
  log?: Logger;
}

export interface CycleResult {
  items: IngestItem[];
  stats: CycleStats;
  /** Set when the site blocked us; the loop must pause until `blocked.untilMs`. */
  blocked: BlockedError | null;
  /** Page 0 could not be fetched due to a network problem (e.g. right after resume). */
  offline: boolean;
  /** Site markup changed (ParseError on the search page). */
  parseFailed: boolean;
  /** Cards dropped by the parser this cycle (not cleared through customs, non-USD, ...). */
  skippedCount: number;
  newCount: number;
  pagesFetched: number;
}

/**
 * One poll cycle. Mutates `state`; never throws for HTTP/parse problems.
 *  1. Page 0 of the newest-first search; next pages only while every card is new.
 *  2. New ids go to the pending queue; known ids with a changed price are re-sent.
 *  3. Up to `detailsPerCycle` pending listings get their listing page (newest first).
 *  4. Returns items ready to send (listing + text verdict).
 */
export async function runCycle<D extends SourceDetails>(
  state: CollectorState,
  deps: CycleDeps<D>,
  cfg: CycleConfig = DEFAULT_CYCLE_CONFIG,
): Promise<CycleResult> {
  const log = deps.log ?? silentLogger;
  const stats: CycleStats = { pagesFetched: 0, httpErrors: 0, parsedCards: 0 };
  let blocked: BlockedError | null = null;
  let offline = false;
  let parseFailed = false;
  let skippedCount = 0;

  // 1. Search pages.
  const observed: Listing[] = [];
  for (let page = 0; page < cfg.maxPages; page++) {
    let html: string;
    try {
      html = await deps.get(deps.source.searchUrl(page));
    } catch (e) {
      stats.httpErrors++;
      if (e instanceof BlockedError) blocked = e;
      else if (e instanceof NetworkError && page === 0) offline = true;
      log.warn('search page fetch failed', { page, error: (e as Error).message });
      break;
    }
    stats.pagesFetched++;
    let pageListings: Listing[];
    let catchUpBasis: Listing[];
    try {
      const r = deps.source.parseSearchPage(html, deps.now());
      pageListings = r.listings;
      catchUpBasis = r.catchUpBasis ?? r.listings;
      stats.parsedCards += r.listings.length;
      skippedCount += r.skipped.length;
      // Policy skips (e.g. not cleared through customs) are routine; anything else may be a markup change.
      const unexpected = r.skipped.filter((x) => !x.expected);
      if (unexpected.length) log.warn('cards skipped', { page, skipped: unexpected.slice(0, 5) });
      if (r.skipped.length > unexpected.length)
        log.debug('cards skipped by policy', { page, skipped: r.skipped.filter((x) => x.expected).slice(0, 10) });
    } catch (e) {
      parseFailed = true;
      stats.parseErrors = (stats.parseErrors ?? 0) + 1;
      log.error('search page parse failed - site markup changed?', { page, error: (e as Error).message });
      break;
    }
    const goDeeper = shouldFetchNextPage({
      pageListings: catchUpBasis,
      state,
      pageIndex: page,
      maxPages: cfg.maxPages,
    });
    observed.push(...pageListings);
    if (!goDeeper) break;
    log.info('catch-up: every card on the page is new, fetching the next page', { page: page + 1 });
  }

  const now = deps.now();
  const nowIso = now.toISOString();
  const ready: Listing[] = [];

  // 2. New vs known.
  const { fresh, known } = partitionNew(observed, state);
  for (const l of known) {
    const entry = state.seen[l.id];
    if (!entry) {
      // Still pending: refresh the card data (price may have changed).
      const p = state.pending.find((x) => x.listing.id === l.id);
      if (p) p.listing = l;
      continue;
    }
    const changed = entry.priceUsd !== l.priceUsd;
    if (changed || cfg.resendSeen === 'all') ready.push(withCachedDetails(l, entry));
    markSeen(state, l, nowIso, false);
  }
  if (deps.source.needsDetails === false) {
    // The search card is complete (OLX): send new listings right away.
    for (const l of fresh) {
      ready.push(l);
      markSeen(state, l, nowIso, true);
    }
  } else {
    // Page order is newest first; keep it in the queue.
    state.pending = [...fresh.map((listing) => ({ listing, observedAt: nowIso, attempts: 0 })), ...state.pending];
  }

  // 3. Listing pages for pending ids.
  let budget = blocked ? 0 : cfg.detailsPerCycle;
  for (const p of [...state.pending]) {
    if (budget <= 0) break;
    budget--;
    p.attempts++;
    let details: D;
    try {
      if (!deps.source.isListingUrl(p.listing.url)) {
        throw new Error(`refusing to fetch non-listing URL ${p.listing.url}`);
      }
      details = deps.source.parseListingPage(await deps.get(p.listing.url));
    } catch (e) {
      if (e instanceof BlockedError) {
        stats.httpErrors++;
        blocked = e;
        log.warn('listing page blocked', { id: p.listing.id });
        break;
      }
      if (e instanceof HttpError && e.gone) {
        stats.httpErrors++;
        log.info('listing removed before details were fetched', { id: p.listing.id });
        markSeen(state, p.listing, nowIso, false); // never send it
        continue;
      }
      if (e instanceof HttpError || e instanceof NetworkError) {
        stats.httpErrors++;
        log.warn('listing page fetch failed', { id: p.listing.id, error: e.message });
        if (e instanceof NetworkError) break; // network is down: stop spending requests
        continue;
      }
      // Parse problem: send the card data without details rather than lose it.
      log.warn('listing page parse failed, sending without details', { id: p.listing.id, error: (e as Error).message });
      ready.push(p.listing);
      markSeen(state, p.listing, nowIso, false);
      continue;
    }
    const merged = deps.source.mergeDetails(p.listing, details);
    ready.push(merged);
    markSeen(state, merged, nowIso, true);
  }

  // Give up on details for listings stuck too long / too many attempts.
  for (const p of [...state.pending]) {
    const age = now.getTime() - Date.parse(p.observedAt);
    if (age >= cfg.pendingMaxAgeMs || p.attempts >= cfg.maxDetailAttempts) {
      log.warn('sending without listing-page details', { id: p.listing.id, attempts: p.attempts });
      ready.push(p.listing);
      markSeen(state, p.listing, nowIso, false);
    }
  }

  state.lastCycleAt = nowIso;
  pruneState(state, now);

  const items: IngestItem[] = ready.map((listing) => ({ listing, textVerdict: deps.verdict(listing) }));
  return {
    items,
    stats,
    blocked,
    offline,
    parseFailed,
    skippedCount,
    newCount: fresh.length,
    pagesFetched: stats.pagesFetched,
  };
}
