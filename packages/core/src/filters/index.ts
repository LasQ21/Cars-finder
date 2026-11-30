import type { FilterVerdict, Listing } from '@cars/shared/contracts';
import { EMPTY_VERDICT } from '@cars/shared/contracts';

/** Context for filters that need stored data (runs in the Worker). */
export interface SellerContext {
  /** Distinct cars this seller listed within RESELLER_WINDOW_DAYS. */
  sellerListings60d: number;
  blockedSellers: ReadonlySet<string>;
}

/**
 * Text/field-only filters (US imports, reseller phrases, severe problems, flags).
 * Pure; runs in the collector. Implemented in T2.
 */
export function textVerdict(_listing: Listing, _customStopWords: readonly string[] = []): FilterVerdict {
  return { ...EMPTY_VERDICT, hideReasons: [], flags: [], matched: [] };
}

/** Filters that need DB-derived context (dealer flag, reseller seller, blocked). Implemented in T2. */
export function sellerVerdict(_listing: Listing, _ctx: SellerContext): FilterVerdict {
  return { ...EMPTY_VERDICT, hideReasons: [], flags: [], matched: [] };
}

/** Union of two verdicts; `hide` if either hides. */
export function mergeVerdicts(a: FilterVerdict, b: FilterVerdict): FilterVerdict {
  const uniq = <T>(xs: T[]) => [...new Set(xs)];
  const hideReasons = uniq([...a.hideReasons, ...b.hideReasons]);
  return {
    hide: a.hide || b.hide || hideReasons.length > 0,
    hideReasons,
    flags: uniq([...a.flags, ...b.flags]),
    matched: uniq([...a.matched, ...b.matched]),
  };
}
