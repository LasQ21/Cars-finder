import type { Listing, PriceEstimate } from '@cars/shared/contracts';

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
  priceUsd: number;
}

/** D1 query for close comparables (same make/model, year ±1, recent, not hidden). Implemented in T3. */
export function comparablesQuery(_listing: Listing): SqlQuery {
  throw new Error('not implemented (T3)');
}

/** D1 query for the wider fallback sample (year ±2, any mileage). Implemented in T3. */
export function wideComparablesQuery(_listing: Listing): SqlQuery {
  throw new Error('not implemented (T3)');
}

export interface PricingSettings {
  baseCostsUsd: number;
}

/** Market price + profit before repair. Implemented in T3. */
export function estimatePrice(
  _listing: Listing,
  _close: readonly ComparableRow[],
  _wide: readonly ComparableRow[] | null,
  _settings: PricingSettings,
): PriceEstimate {
  return { marketPriceUsd: null, sampleSize: 0, method: 'none', profitBeforeRepairUsd: null };
}
