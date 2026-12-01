/**
 * Public OLX search URL (what a visitor gets after choosing Транспорт →
 * Легкові автомобілі → Харківська область, currency USD, "Найновіші"):
 *
 *   /uk/transport/legkovye-avtomobili/kha/      category + Kharkiv oblast (`kha`, OLX regionId 8)
 *   currency=USD                                prices shown/filtered in USD
 *   search[order]=created_at:desc               newest first
 *   search[filter_float_price:to]=<max>         price up to <max> (in `currency`)
 *   page=<n>                                    1-BASED on OLX; page 1 has no `page` param
 *
 * Our loop uses 0-based pages (like AUTO.RIA), so `searchUrl(0)` is OLX page 1
 * without `page`, `searchUrl(1)` is `page=2`, and so on.
 *
 * Confirmed from home on 2026-12-01 (olx-probe): the `kha` path, `currency=USD`
 * and `search[order]=created_at:desc`. UNCONFIRMED: the exact price-filter key
 * `search[filter_float_price:to]` (taken from the site's filter form naming) and
 * that `page=1` equals no `page` param (we never send `page=1`, so it does not matter).
 */
export const OLX_ORIGIN = 'https://www.olx.ua';
export const OLX_SEARCH_PATH = '/uk/transport/legkovye-avtomobili/kha/';

export interface OlxSearchQuery {
  priceToUsd: number;
  /** 0-based (our convention). */
  page: number;
}

/** 0-based page -> OLX `page` value; null = omit the parameter (first page). */
export function olxPageParam(page: number): number | null {
  if (!Number.isInteger(page) || page < 0) throw new RangeError(`bad page ${page}`);
  return page === 0 ? null : page + 1;
}

export function buildOlxSearchUrl(q: OlxSearchQuery): string {
  // Built by hand so the query looks exactly like the one the site itself produces
  // (brackets encoded, `:` kept literal).
  const parts = [
    'currency=USD',
    'search%5Border%5D=created_at:desc',
    `search%5Bfilter_float_price:to%5D=${Math.floor(q.priceToUsd)}`,
  ];
  const p = olxPageParam(q.page);
  if (p !== null) parts.push(`page=${p}`);
  return `${OLX_ORIGIN}${OLX_SEARCH_PATH}?${parts.join('&')}`;
}

/**
 * Uses a user-supplied OLX search URL (copied from the browser) and only swaps
 * the `page` parameter (0-based in, 1-based out).
 */
export function withOlxPage(searchUrl: string, page: number): string {
  const u = new URL(searchUrl);
  const p = olxPageParam(page);
  if (p === null) u.searchParams.delete('page');
  else u.searchParams.set('page', String(p));
  return u.toString();
}

/** A user-supplied search URL must be a public OLX passenger-car search page. */
export function isOlxSearchUrl(url: string): boolean {
  return /^https:\/\/www\.olx\.ua\/(uk\/)?transport\/legkovye-avtomobili\/[^?#]*(\?.*)?$/.test(url);
}

/**
 * Only public OLX listing pages: `https://www.olx.ua/d/[uk/]obyavlenie/<slug>-ID<id>.html`.
 * The collector never fetches them (the search card has every field), but the
 * guard also validates the `url` we store.
 */
export function isOlxListingUrl(url: string): boolean {
  return /^https:\/\/www\.olx\.ua\/d\/(uk\/)?obyavlenie\/[a-z0-9-]*-ID[0-9A-Za-z]+\.html$/.test(url);
}

/** Drops `?query` / `#hash` (OLX adds tracking like `?reason=extended_search`). */
export function canonicalOlxUrl(url: string): string {
  const cut = url.search(/[?#]/);
  return cut >= 0 ? url.slice(0, cut) : url;
}
