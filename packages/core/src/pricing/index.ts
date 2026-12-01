import type { Listing, PriceEstimate } from '@cars/shared/contracts';
import { medianSorted, sortedCopy, withoutOutliersSorted } from './stats';

export { medianSorted, quantileSorted, sortedCopy, withoutOutliersSorted } from './stats';

export interface SqlQuery {
  sql: string;
  params: (string | number | null)[];
}

/** Minimal row shape the pricing logic needs from the `listings` table. */
export interface ComparableRow {
  id: string;
  year: number;
  mileageKkm: number | null;
  gearbox: string | null;
  /** Normalized fuel / body type; older rows may lack them. */
  fuel?: string | null;
  bodyType?: string | null;
  /** Engine displacement, litres. */
  engineL?: number | null;
  priceUsd: number;
}

export interface PricingSettings {
  baseCostsUsd: number;
  /** Overrides for MIN_OWN_SAMPLE / MIN_WIDE_SAMPLE (tests, tuning). */
  minOwnSample?: number;
  minWideSample?: number;
}

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/** Close sample: same make/model, year within ±1. */
export const CLOSE_YEAR_DELTA = 1;
/** Wide fallback sample: same make/model, year within ±2, mileage ignored. */
export const WIDE_YEAR_DELTA = 2;
/** Only listings seen on the market within this window count as comparables. */
export const COMPARABLES_MAX_AGE_DAYS = 45;
/** Hard cap on rows pulled per query (keeps D1 read + CPU bounded). */
export const COMPARABLES_LIMIT = 200;
/** Comparable mileage must lie within ±40 % of the listing's mileage. */
export const MILEAGE_TOLERANCE = 0.4;
/** Looser mileage band for the wide (year ±2) fallback sample. */
export const WIDE_MILEAGE_TOLERANCE = 0.6;
/** Minimum close comparables (after outlier removal) for `own_median`. */
export const MIN_OWN_SAMPLE = 8;
/** Minimum wide comparables (after outlier removal) for `wide_median`. */
export const MIN_WIDE_SAMPLE = 5;

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------

export interface ComparablesQueryOptions {
  /**
   * Reference "now" for the 45-day freshness window. Defaults to
   * `listing.fetchedAt` so the query stays a pure function of its inputs.
   */
  now?: Date | string;
}

/**
 * Lower bound for `last_seen_at`, as an ISO-8601 UTC string
 * (`YYYY-MM-DDTHH:mm:ss.sssZ`, same shape the schema's strftime default produces,
 * so plain string comparison in SQLite is chronological).
 */
export function lastSeenCutoffIso(listing: Listing, opts: ComparablesQueryOptions = {}): string {
  const ref = opts.now ?? listing.fetchedAt;
  let ms = (ref instanceof Date ? ref : new Date(ref)).getTime();
  if (!Number.isFinite(ms)) ms = Date.now();
  return new Date(ms - COMPARABLES_MAX_AGE_DAYS * DAY_MS).toISOString();
}

function buildComparablesQuery(
  listing: Listing,
  yearDelta: number,
  opts: ComparablesQueryOptions,
): SqlQuery {
  // Uses idx_listings_model_year (make, model, year) for the range scan.
  const sql =
    'SELECT id, year, mileage_kkm AS mileageKkm, gearbox, fuel, body_type AS bodyType, engine_l AS engineL, ' +
    'price_usd AS priceUsd ' +
    'FROM listings ' +
    'WHERE make = ? AND model = ? AND year BETWEEN ? AND ? ' +
    'AND hidden = 0 AND last_seen_at >= ? AND id <> ? AND price_usd > 0 ' +
    'ORDER BY last_seen_at DESC ' +
    `LIMIT ${COMPARABLES_LIMIT}`;
  return {
    sql,
    params: [
      listing.make,
      listing.model,
      listing.year - yearDelta,
      listing.year + yearDelta,
      lastSeenCutoffIso(listing, opts),
      listing.id,
    ],
  };
}

/** D1 query for close comparables (same make/model, year ±1, recent, not hidden, not itself). */
export function comparablesQuery(listing: Listing, opts: ComparablesQueryOptions = {}): SqlQuery {
  return buildComparablesQuery(listing, CLOSE_YEAR_DELTA, opts);
}

/** D1 query for the wider fallback sample (year ±2, any mileage). */
export function wideComparablesQuery(
  listing: Listing,
  opts: ComparablesQueryOptions = {},
): SqlQuery {
  return buildComparablesQuery(listing, WIDE_YEAR_DELTA, opts);
}

// ---------------------------------------------------------------------------
// Estimation
// ---------------------------------------------------------------------------

function normGearbox(g: string | null | undefined): string | null {
  if (g === null || g === undefined) return null;
  const t = g.trim().toLowerCase();
  return t === '' ? null : t;
}

/** Max relative engine-size difference: 1.6 ≈ 1.8, but 1.6 ≠ 2.0 and 2.4 ≠ 3.5. */
export const ENGINE_TOLERANCE = 0.15;

function similarEngine(a: number | null | undefined, b: number | null | undefined): boolean {
  if (!a || !b || a <= 0 || b <= 0) return true;
  return Math.abs(a - b) / Math.max(a, b) <= ENGINE_TOLERANCE + 1e-9;
}

/** Same value, or unknown on either side. */
function compatible(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normGearbox(a);
  const y = normGearbox(b);
  return x === null || y === null || x === y;
}

/** Mileage 0 or null is treated as unknown (0 is a placeholder in this segment). */
function knownMileage(m: number | null): number | null {
  return m !== null && Number.isFinite(m) && m > 0 ? m : null;
}

interface SampleFilter {
  yearDelta: number;
  useMileage: boolean;
  mileageTolerance: number;
}

/** Prices of rows that pass the comparability rules, sorted ascending, outliers removed. */
function samplePrices(listing: Listing, rows: readonly ComparableRow[], f: SampleFilter): number[] {
  const gb = normGearbox(listing.gearbox);
  const m = f.useMileage ? knownMileage(listing.mileageKkm) : null;
  const mLo = m === null ? 0 : m * (1 - f.mileageTolerance);
  const mHi = m === null ? 0 : m * (1 + f.mileageTolerance);

  const prices: number[] = [];
  for (const r of rows) {
    if (r.id === listing.id) continue;
    if (!Number.isFinite(r.priceUsd) || r.priceUsd <= 0) continue;
    if (Math.abs(r.year - listing.year) > f.yearDelta) continue;
    if (gb !== null) {
      const rg = normGearbox(r.gearbox);
      if (rg !== null && rg !== gb) continue;
    }
    // Diesel vs petrol and wagon vs hatchback differ noticeably in price.
    if (!compatible(listing.fuel, r.fuel)) continue;
    if (!compatible(listing.bodyType, r.bodyType)) continue;
    if (!similarEngine(listing.engineL, r.engineL)) continue;
    if (m !== null) {
      const rm = knownMileage(r.mileageKkm);
      if (rm !== null && (rm < mLo || rm > mHi)) continue;
    }
    prices.push(r.priceUsd);
  }
  return withoutOutliersSorted(sortedCopy(prices));
}

const CLOSE_FILTER: SampleFilter = {
  yearDelta: CLOSE_YEAR_DELTA,
  useMileage: true,
  mileageTolerance: MILEAGE_TOLERANCE,
};
// A 423k-km car must not be priced against 150k-km ones even in the fallback.
const WIDE_FILTER: SampleFilter = {
  yearDelta: WIDE_YEAR_DELTA,
  useMileage: true,
  mileageTolerance: WIDE_MILEAGE_TOLERANCE,
};

/** Number of usable close comparables (after all filters and outlier removal). */
export function closeSampleSize(listing: Listing, close: readonly ComparableRow[]): number {
  return samplePrices(listing, close, CLOSE_FILTER).length;
}

/**
 * Whether the Worker should run `wideComparablesQuery` before calling
 * `estimatePrice` (i.e. the close sample alone is too small).
 */
export function needsWideSample(
  listing: Listing,
  close: readonly ComparableRow[],
  minOwnSample = MIN_OWN_SAMPLE,
): boolean {
  return closeSampleSize(listing, close) < minOwnSample;
}

function withMarket(
  listing: Listing,
  sorted: readonly number[],
  method: 'own_median' | 'wide_median',
  settings: PricingSettings,
): PriceEstimate {
  const market = Math.round(medianSorted(sorted));
  return {
    marketPriceUsd: market,
    sampleSize: sorted.length,
    method,
    profitBeforeRepairUsd: Math.round(market - listing.priceUsd - settings.baseCostsUsd),
  };
}

/**
 * Market price (median of comparables) + profit before repair.
 *
 * 1. Close rows: year ±1, mileage ±40 % (only when both sides know it, 0 = unknown),
 *    same gearbox / fuel / body type (only when both sides know it), Tukey IQR outliers dropped.
 *    ≥ MIN_OWN_SAMPLE → `own_median`.
 * 2. Otherwise wide rows (year ±2, mileage ignored, gearbox rule kept), IQR.
 *    ≥ MIN_WIDE_SAMPLE → `wide_median` (Worker adds `low_data`, see `isLowData`).
 * 3. Otherwise `none` (no made-up price from 1–2 cars).
 *
 * Pass `wide = null` when the wide query was not run.
 */
export function estimatePrice(
  listing: Listing,
  close: readonly ComparableRow[],
  wide: readonly ComparableRow[] | null,
  settings: PricingSettings,
): PriceEstimate {
  const own = samplePrices(listing, close, CLOSE_FILTER);
  if (own.length >= (settings.minOwnSample ?? MIN_OWN_SAMPLE))
    return withMarket(listing, own, 'own_median', settings);

  const wideSample = wide === null ? [] : samplePrices(listing, wide, WIDE_FILTER);
  if (wideSample.length >= (settings.minWideSample ?? MIN_WIDE_SAMPLE))
    return withMarket(listing, wideSample, 'wide_median', settings);

  return {
    marketPriceUsd: null,
    sampleSize: Math.max(own.length, wideSample.length),
    method: 'none',
    profitBeforeRepairUsd: null,
  };
}

/** True when the estimate came from the wide fallback sample → Worker adds flag `low_data`. */
export function isLowData(estimate: PriceEstimate): boolean {
  return estimate.method === 'wide_median';
}

/** Below this share of the market price a listing is hidden (wrecked / parts / scam). */
export const SUSPICIOUS_PRICE_RATIO = 0.5;
/** Below this share it is notified with a 🚩 "too cheap" warning. */
export const TOO_CHEAP_RATIO = 0.65;

/**
 * Classifies how far below the market a price is. Real bargains for resale are
 * 15–30 % under the market; far deeper discounts almost always hide damage.
 */
export function priceSanity(priceUsd: number, marketPriceUsd: number | null): 'ok' | 'too_cheap' | 'suspicious' {
  if (marketPriceUsd === null || marketPriceUsd <= 0) return 'ok';
  const ratio = priceUsd / marketPriceUsd;
  if (ratio < SUSPICIOUS_PRICE_RATIO) return 'suspicious';
  if (ratio < TOO_CHEAP_RATIO) return 'too_cheap';
  return 'ok';
}
