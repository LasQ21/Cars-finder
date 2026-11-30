import type { Listing, Source } from '@cars/shared/contracts';

/** Normalized result of one search page. */
export interface SourceSearchPage {
  listings: Listing[];
  cardCount: number;
  skipped: Array<{ externalId: string | null; reason: string }>;
}

/** Listing-page details a source can overlay onto a search-card listing. */
export interface SourceDetails {
  externalId: string | null;
}

/**
 * What the poll loop needs from a marketplace. All parse functions are pure;
 * the loop owns HTTP, state and sending. OLX (T10) implements the same shape.
 */
export interface CollectorSource<D extends SourceDetails = SourceDetails> {
  readonly id: Source;
  /** Public search page URL, newest first, 0-based page. */
  searchUrl(page: number): string;
  parseSearchPage(html: string, fetchedAt: Date): SourceSearchPage;
  parseListingPage(html: string): D;
  mergeDetails(listing: Listing, details: D): Listing;
}
