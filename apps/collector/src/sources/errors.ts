export type ParseErrorCode =
  /** No embedded state script (`window.__PINIA__` / `window.__PRERENDERED_STATE__`) in the HTML. */
  | 'NO_STATE'
  /** The script is there but is not valid JSON. */
  | 'BAD_STATE_JSON'
  /** The listing array (AUTO.RIA `list.lists.items.items`, OLX `listing.listing.ads`) is missing or not an array. */
  | 'NO_ITEMS'
  /** Cards exist, but none of them could be normalized. */
  | 'NO_VALID_CARDS'
  /** Listing page without `page.structures` (AUTO.RIA). */
  | 'NO_LISTING_DATA';

/**
 * Thrown when the page structure is not what the parser expects. Means the
 * site changed its markup: the collector must alert, not silently report 0 cards.
 * Shared by all sources.
 */
export class ParseError extends Error {
  override readonly name = 'ParseError';
  constructor(
    readonly code: ParseErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
  }
}
