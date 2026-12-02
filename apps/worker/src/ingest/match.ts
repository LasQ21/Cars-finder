import type { Listing, PriceEstimate, SearchParams, UserSettings } from '@cars/shared/contracts';

/**
 * A saved model key matches the listing's model itself and every generation
 * AUTO.RIA splits it into: "passat" matches "passat-b5", "passat-b6", ...
 */
export function modelMatches(saved: string, actual: string): boolean {
  return actual === saved || actual.startsWith(`${saved}-`);
}

/** Does a listing satisfy a saved search's hard filters (ignores profit)? */
export function matchesSearch(l: Listing, s: SearchParams): boolean {
  if (!s.enabled) return false;
  if (s.makes.length > 0) {
    const m = s.makes.find((x) => x.make === l.make);
    if (!m) return false;
    if (m.models.length > 0 && !m.models.some((x) => modelMatches(x, l.model))) return false;
  }
  if (s.yearFrom !== undefined && l.year < s.yearFrom) return false;
  if (s.yearTo !== undefined && l.year > s.yearTo) return false;
  if (s.priceFrom !== undefined && l.priceUsd < s.priceFrom) return false;
  if (s.priceTo !== undefined && l.priceUsd > s.priceTo) return false;
  if (s.mileageToKkm !== undefined && l.mileageKkm !== null && l.mileageKkm > s.mileageToKkm)
    return false;
  if (s.gearbox?.length && l.gearbox !== null && !s.gearbox.includes(l.gearbox)) return false;
  if (s.fuel?.length && l.fuel !== null && !s.fuel.includes(l.fuel)) return false;
  return true;
}

/**
 * Should this user be notified? With no saved searches the user gets every listing
 * above their global profit threshold; otherwise any matching search with its own threshold.
 */
export function shouldNotify(
  l: Listing,
  price: PriceEstimate,
  settings: UserSettings,
  searches: readonly SearchParams[],
): boolean {
  const profit = price.profitBeforeRepairUsd;
  if (profit === null) return false;
  if (searches.length === 0) return profit >= settings.minProfitUsd;
  return searches.some((s) => matchesSearch(l, s) && profit >= s.minProfitUsd);
}
