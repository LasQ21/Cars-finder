import {
  CatalogResponseSchema,
  DealDtoSchema,
  DealsResponseSchema,
  FavoriteDtoSchema,
  MarketResponseSchema,
  SearchParamsSchema,
  UserSettingsSchema,
  type CatalogResponse,
  type DealDto,
  type DealsQuery,
  type DealsResponse,
  type FavoriteDto,
  type FavoriteUpdate,
  type MarketResponse,
  type SearchParams,
  type UserSettings,
} from '@cars/shared/contracts';
import { ApiError, type ApiClient, type MarketQuery, type SearchInput, type SettingsUpdate } from './client';

interface Parser<T> {
  parse(data: unknown): T;
}

const searchListSchema = SearchParamsSchema.array();
const favoriteListSchema = FavoriteDtoSchema.array();

export interface HttpApiClientOptions {
  baseUrl: string;
  /** Raw Telegram initData; sent as `Authorization: tma <initData>`. */
  getInitData: () => string | null;
  fetchImpl?: typeof fetch;
}

/** Talks to the Worker `/api/*` routes (T8). Responses are validated with contract schemas. */
export class HttpApiClient implements ApiClient {
  private readonly baseUrl: string;
  private readonly getInitData: () => string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.getInitData = options.getInitData;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  getDeals(query: Partial<DealsQuery>): Promise<DealsResponse> {
    const params = new URLSearchParams();
    if (query.sort) params.set('sort', query.sort);
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.limit) params.set('limit', String(query.limit));
    const qs = params.toString();
    return this.request(DealsResponseSchema, 'GET', `/api/deals${qs ? `?${qs}` : ''}`);
  }

  getDeal(listingId: string): Promise<DealDto> {
    return this.request(DealDtoSchema, 'GET', `/api/listings/${encodeURIComponent(listingId)}`);
  }

  getMarket(query: MarketQuery): Promise<MarketResponse> {
    const params = new URLSearchParams({
      make: query.make,
      model: query.model,
      year: String(query.year),
    });
    return this.request(MarketResponseSchema, 'GET', `/api/market?${params.toString()}`);
  }

  getCatalog(): Promise<CatalogResponse> {
    return this.request(CatalogResponseSchema, 'GET', '/api/catalog');
  }

  listSearches(): Promise<SearchParams[]> {
    return this.request(searchListSchema, 'GET', '/api/searches');
  }

  createSearch(input: SearchInput): Promise<SearchParams> {
    return this.request(SearchParamsSchema, 'POST', '/api/searches', input);
  }

  updateSearch(id: string, input: SearchInput): Promise<SearchParams> {
    return this.request(SearchParamsSchema, 'PUT', `/api/searches/${encodeURIComponent(id)}`, input);
  }

  async deleteSearch(id: string): Promise<void> {
    await this.request(null, 'DELETE', `/api/searches/${encodeURIComponent(id)}`);
  }

  listFavorites(): Promise<FavoriteDto[]> {
    return this.request(favoriteListSchema, 'GET', '/api/favorites');
  }

  updateFavorite(listingId: string, update: FavoriteUpdate): Promise<FavoriteDto> {
    return this.request(
      FavoriteDtoSchema,
      'PUT',
      `/api/favorites/${encodeURIComponent(listingId)}`,
      update,
    );
  }

  async removeFavorite(listingId: string): Promise<void> {
    await this.request(null, 'DELETE', `/api/favorites/${encodeURIComponent(listingId)}`);
  }

  getSettings(): Promise<UserSettings> {
    return this.request(UserSettingsSchema, 'GET', '/api/settings');
  }

  updateSettings(update: SettingsUpdate): Promise<UserSettings> {
    return this.request(UserSettingsSchema, 'PUT', '/api/settings', update);
  }

  private async request<T>(
    schema: Parser<T> | null,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const initData = this.getInitData();
    if (initData) headers.Authorization = `tma ${initData}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new ApiError(e instanceof Error ? e.message : 'network error', 0);
    }
    if (!res.ok) throw new ApiError(`${method} ${path} -> ${res.status}`, res.status);
    if (schema === null) return undefined as T;
    return schema.parse(await res.json());
  }
}
