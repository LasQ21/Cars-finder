import type { CollectorSource } from '../types';
import { mergeDetails, parseListingPage, type ListingDetails } from './listing';
import { parseSearchPageDetailed } from './search';
import { buildSearchUrl, isPublicListingUrl, withPage } from './url';

export * from './errors';
export * from './listing';
export * from './normalize';
export * from './search';
export * from './url';

export interface AutoriaSourceOptions {
  stateId: number;
  priceToUsd: number;
  /** Optional search URL copied from the browser; overrides stateId/priceToUsd. */
  searchUrl?: string | null;
}

export function createAutoriaSource(opts: AutoriaSourceOptions): CollectorSource<ListingDetails> {
  return {
    id: 'autoria',
    searchUrl: (page) =>
      opts.searchUrl
        ? withPage(opts.searchUrl, page)
        : buildSearchUrl({ stateId: opts.stateId, priceToUsd: opts.priceToUsd, page }),
    parseSearchPage: (html, fetchedAt) => parseSearchPageDetailed(html, { fetchedAt, regionId: opts.stateId }),
    isListingUrl: isPublicListingUrl,
    parseListingPage,
    mergeDetails,
  };
}
