import type {
  CatalogResponse,
  DealDto,
  DealsQuery,
  DealsResponse,
  FavoriteDto,
  FavoriteUpdate,
  MarketResponse,
  SearchParams,
  UserSettings,
} from '@cars/shared/contracts';

/** Search as created/edited by the user; the server owns `id` and `ownerUserId`. */
export type SearchInput = Omit<SearchParams, 'id' | 'ownerUserId'>;

/** Settings fields the user can change. */
export type SettingsUpdate = Partial<Omit<UserSettings, 'userId'>>;

/** Mirrors MarketQuerySchema (no exported type in contracts yet). */
export interface MarketQuery {
  make: string;
  model: string;
  year: number;
}

/**
 * Everything the Mini App needs from the backend. Two implementations:
 * MockApiClient (in-memory, for dev and tests) and HttpApiClient (Worker /api).
 */
export interface ApiClient {
  getDeals(query: Partial<DealsQuery>): Promise<DealsResponse>;
  /** `listingId` is Listing.id, e.g. "autoria:12345". */
  getDeal(listingId: string): Promise<DealDto>;
  getMarket(query: MarketQuery): Promise<MarketResponse>;
  /** Makes/models the bot has seen recently, most listed first. */
  getCatalog(): Promise<CatalogResponse>;

  listSearches(): Promise<SearchParams[]>;
  createSearch(input: SearchInput): Promise<SearchParams>;
  updateSearch(id: string, input: SearchInput): Promise<SearchParams>;
  deleteSearch(id: string): Promise<void>;

  listFavorites(): Promise<FavoriteDto[]>;
  /** Adds the deal to favorites (status "new") or updates an existing favorite. */
  updateFavorite(listingId: string, update: FavoriteUpdate): Promise<FavoriteDto>;
  removeFavorite(listingId: string): Promise<void>;

  getSettings(): Promise<UserSettings>;
  updateSettings(update: SettingsUpdate): Promise<UserSettings>;
}

/** Thrown by clients; `status` is the HTTP status (404 = not found), 0 for network errors. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}
