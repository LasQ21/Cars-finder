import type { CollectorSource, SourceDetails } from '../types';
import { parseOlxSearchPageDetailed } from './search';
import { buildOlxSearchUrl, isOlxListingUrl, withOlxPage } from './url';

export * from './normalize';
export * from './search';
export * from './state';
export * from './url';

export interface OlxSourceOptions {
  priceToUsd: number;
  /** Optional OLX search URL copied from the browser; overrides priceToUsd. */
  searchUrl?: string | null;
}

/**
 * OLX passenger cars, Kharkiv oblast, newest first. The search card already
 * carries every field we need (seller, dealer flag, VIN, plate, condition), so
 * listing pages are never fetched (`needsDetails: false`).
 */
export function createOlxSource(opts: OlxSourceOptions): CollectorSource<SourceDetails> {
  return {
    id: 'olx',
    needsDetails: false,
    searchUrl: (page) =>
      opts.searchUrl ? withOlxPage(opts.searchUrl, page) : buildOlxSearchUrl({ priceToUsd: opts.priceToUsd, page }),
    isListingUrl: isOlxListingUrl,
    parseSearchPage: (html, fetchedAt) => parseOlxSearchPageDetailed(html, { fetchedAt }),
    parseListingPage: () => {
      throw new Error('OLX listing pages are never fetched (needsDetails: false)');
    },
    mergeDetails: (listing) => listing,
  };
}
