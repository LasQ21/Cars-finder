import fs from 'node:fs';
import path from 'node:path';
import type { Listing } from '@cars/shared/contracts';

/** Listing-page fields remembered per id, so re-sent listings keep them. */
export type CachedDetails = Pick<Listing, 'sellerKey' | 'isDealer' | 'importedFrom' | 'hasAccident' | 'vin' | 'plate'>;

export interface SeenEntry {
  firstSeenAt: string;
  lastSeenAt: string;
  priceUsd: number;
  /** null = sent without listing-page details. */
  details: CachedDetails | null;
}

/** Seen on a search page, waiting for its listing page to be fetched. */
export interface PendingEntry {
  listing: Listing;
  observedAt: string;
  attempts: number;
}

export interface CollectorState {
  version: 1;
  seen: Record<string, SeenEntry>;
  pending: PendingEntry[];
  lastCycleAt: string | null;
}

export const emptyState = (): CollectorState => ({ version: 1, seen: {}, pending: [], lastCycleAt: null });

export function isKnown(state: CollectorState, id: string): boolean {
  return id in state.seen || state.pending.some((p) => p.listing.id === id);
}

/** Splits observed listings into never-seen ones and already known ones (seen or pending). */
export function partitionNew(listings: readonly Listing[], state: CollectorState): { fresh: Listing[]; known: Listing[] } {
  const fresh: Listing[] = [];
  const known: Listing[] = [];
  const dup = new Set<string>();
  for (const l of listings) {
    if (dup.has(l.id)) continue;
    dup.add(l.id);
    (isKnown(state, l.id) ? known : fresh).push(l);
  }
  return { fresh, known };
}

/**
 * Catch-up rule: fetch the next page only if every card on this one is new
 * (we may have missed more while offline), we are not bootstrapping from an
 * empty state, and the page limit is not reached.
 */
export function shouldFetchNextPage(args: {
  pageListings: readonly Listing[];
  state: CollectorState;
  pageIndex: number;
  maxPages: number;
}): boolean {
  const { pageListings, state, pageIndex, maxPages } = args;
  if (pageIndex + 1 >= maxPages) return false;
  if (pageListings.length === 0) return false;
  if (Object.keys(state.seen).length === 0) return false; // first run: do not crawl history
  return pageListings.every((l) => !isKnown(state, l.id));
}

export function detailsOf(l: Listing): CachedDetails {
  return {
    sellerKey: l.sellerKey,
    isDealer: l.isDealer,
    importedFrom: l.importedFrom,
    hasAccident: l.hasAccident,
    vin: l.vin,
    plate: l.plate,
  };
}

/** Re-applies cached listing-page fields onto a fresh search-card listing. */
export function withCachedDetails(l: Listing, entry: SeenEntry | undefined): Listing {
  const d = entry?.details;
  if (!d) return l;
  return {
    ...l,
    sellerKey: d.sellerKey ?? l.sellerKey,
    isDealer: d.isDealer ?? l.isDealer,
    importedFrom: d.importedFrom ?? l.importedFrom,
    hasAccident: l.hasAccident === true || d.hasAccident === true ? true : (d.hasAccident ?? l.hasAccident),
    vin: d.vin ?? l.vin,
    plate: d.plate ?? l.plate,
  };
}

export function markSeen(state: CollectorState, l: Listing, nowIso: string, withDetails: boolean): void {
  const prev = state.seen[l.id];
  state.seen[l.id] = {
    firstSeenAt: prev?.firstSeenAt ?? nowIso,
    lastSeenAt: nowIso,
    priceUsd: l.priceUsd,
    details: withDetails ? detailsOf(l) : (prev?.details ?? null),
  };
  state.pending = state.pending.filter((p) => p.listing.id !== l.id);
}

export interface PruneOptions {
  maxSeen: number;
  maxAgeDays: number;
  maxPending: number;
}

export const DEFAULT_PRUNE: PruneOptions = { maxSeen: 3000, maxAgeDays: 30, maxPending: 200 };

/** Drops old seen ids (by last sighting) and caps the pending queue (keeps newest). */
export function pruneState(state: CollectorState, now: Date, opts: PruneOptions = DEFAULT_PRUNE): void {
  const minTs = now.getTime() - opts.maxAgeDays * 86_400_000;
  const entries = Object.entries(state.seen)
    .filter(([, e]) => Date.parse(e.lastSeenAt) >= minTs)
    .sort((a, b) => Date.parse(b[1].lastSeenAt) - Date.parse(a[1].lastSeenAt))
    .slice(0, opts.maxSeen);
  state.seen = Object.fromEntries(entries);
  if (state.pending.length > opts.maxPending) state.pending = state.pending.slice(0, opts.maxPending);
}

function isState(v: unknown): v is CollectorState {
  const s = v as CollectorState;
  return !!s && s.version === 1 && typeof s.seen === 'object' && s.seen !== null && Array.isArray(s.pending);
}

/** JSON file persistence with atomic replace (write temp + rename). */
export class StateStore {
  readonly file: string;
  constructor(
    readonly dir: string,
    name = 'autoria.json',
  ) {
    this.file = path.join(dir, name);
  }

  load(): CollectorState {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch {
      return emptyState();
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isState(parsed)) return parsed;
    } catch {
      // fall through
    }
    // Corrupt (e.g. power cut mid-write on a filesystem without atomic rename): keep a copy, start over.
    try {
      fs.renameSync(this.file, `${this.file}.corrupt-${Date.now()}`);
    } catch {
      // ignore
    }
    return emptyState();
  }

  save(state: CollectorState): void {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, this.file);
  }
}
