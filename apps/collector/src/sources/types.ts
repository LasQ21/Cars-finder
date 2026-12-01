import type { Listing, Source } from '@cars/shared/contracts';

/** Normalized result of one search page. */
export interface SourceSearchPage {
  listings: Listing[];
  cardCount: number;
  /** `expected`: a deliberate policy skip (logged at debug), not a parse anomaly. */
  skipped: Array<{ externalId: string | null; reason: string; expected?: boolean }>;
  /**
   * Listings that decide catch-up ("every card on the page is new -> read the
   * next page"). Defaults to `listings`. OLX passes only organic (date-sorted)
   * ads here: promoted ads are mixed into every page regardless of date, so
   * they would block catch-up forever.
   */
  catchUpBasis?: Listing[];
}

/** Listing-page details a source can overlay onto a search-card listing. */
export interface SourceDetails {
  externalId: string | null;
}

/**
 * What the poll loop needs from a marketplace. All parse functions are pure;
 * the loop owns HTTP, state and sending.
 */
export interface CollectorSource<D extends SourceDetails = SourceDetails> {
  readonly id: Source;
  /**
   * false: the search card already has every field (OLX), so new listings are
   * sent straight away and listing pages are never fetched. Default true.
   */
  readonly needsDetails?: boolean;
  /** Public search page URL, newest first, 0-based page. */
  searchUrl(page: number): string;
  /** Guard: only public listing pages of this site may be fetched. */
  isListingUrl(url: string): boolean;
  parseSearchPage(html: string, fetchedAt: Date): SourceSearchPage;
  parseListingPage(html: string): D;
  mergeDetails(listing: Listing, details: D): Listing;
}
