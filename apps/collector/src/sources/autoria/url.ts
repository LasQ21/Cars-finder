/**
 * Public search URL parameters, confirmed on 30.11.2026 by opening the public
 * search page and reading back the embedded form state
 * (`searchPage.searchResultData.searchString`, selected labels
 * "Харківська" / "Дата додавання"):
 *
 *   search_type=1        all cars (used + new)
 *   category=1           passenger cars
 *   price[0]=1           currency USD; price[2]=<max>
 *   abroad=0             not located abroad
 *   customs_cleared=1    customs-cleared only
 *   state[0]=7           Kharkiv oblast (site normalizes it to all[0].any[0].state=7)
 *   order=7              sort by date added, newest first
 *   page=<0-based>, limit=20
 */
export const AUTORIA_ORIGIN = 'https://auto.ria.com';
export const KHARKIV_STATE_ID = 7;
export const ORDER_BY_DATE_ADDED = 7;
export const PAGE_SIZE = 20;

export interface AutoriaSearchQuery {
  /** Oblast id; null = all of Ukraine. */
  stateId: number | null;
  priceToUsd: number;
  /** 0-based. */
  page: number;
  /** Cards per page; the site offers 10/20/30/50/100. */
  pageSize?: number;
}

export function buildSearchUrl(q: AutoriaSearchQuery): string {
  const params: Array<[string, string | number]> = [
    ['search_type', 1],
    ['category', 1],
    ['price[0]', 1],
    ['price[2]', q.priceToUsd],
    ['abroad', 0],
    ['customs_cleared', 1],
    ...(q.stateId === null ? [] : ([['state[0]', q.stateId]] as Array<[string, number]>)),
    ['order', ORDER_BY_DATE_ADDED],
    ['page', q.page],
    ['limit', q.pageSize ?? PAGE_SIZE],
  ];
  const qs = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
  return `${AUTORIA_ORIGIN}/uk/search/?${qs}`;
}

/**
 * Uses a user-supplied search URL (copied from the browser) and only swaps
 * the `page` parameter.
 */
export function withPage(searchUrl: string, page: number): string {
  const u = new URL(searchUrl);
  u.searchParams.set('page', String(page));
  return u.toString();
}

/** Only public listing pages on auto.ria.com may be fetched. */
export function isPublicListingUrl(url: string): boolean {
  return /^https:\/\/auto\.ria\.com\/(uk\/)?auto_[a-z0-9_-]+_\d+\.html$/i.test(url);
}
