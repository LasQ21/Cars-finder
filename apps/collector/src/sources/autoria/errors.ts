export type ParseErrorCode =
  /** No `window.__PINIA__ = {...}` script in the HTML. */
  | 'NO_STATE'
  /** The script is there but is not valid JSON. */
  | 'BAD_STATE_JSON'
  /** `list.lists.items.items` is missing or not an array. */
  | 'NO_ITEMS'
  /** Card templates exist, but none of them could be normalized. */
  | 'NO_VALID_CARDS'
  /** Listing page without `page.structures`. */
  | 'NO_LISTING_DATA';

/**
 * Thrown when the page structure is not what the parser expects. Means the
 * site changed its markup: the collector must alert, not silently report 0 cards.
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
