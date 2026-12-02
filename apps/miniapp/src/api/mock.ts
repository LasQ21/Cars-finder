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
import {
  MOCK_USER_ID,
  createMockCatalog,
  createMockDeals,
  createMockFavorites,
  createMockSearches,
  createMockSettings,
  mockMarket,
} from '../mocks/data';
import { ApiError, type ApiClient, type MarketQuery, type SearchInput, type SettingsUpdate } from './client';

/** `empty` = no deals/searches/favorites; `error` = every call fails (to see error states). */
export type MockScenario = 'normal' | 'empty' | 'error';

export interface MockApiOptions {
  /** Artificial latency, ms. */
  delayMs?: number;
  scenario?: MockScenario;
  now?: Date;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** In-memory backend with realistic data; state lives for the page session. */
export class MockApiClient implements ApiClient {
  private deals: DealDto[];
  private favorites: FavoriteDto[];
  private searches: SearchParams[];
  private settings: UserSettings;
  private readonly delayMs: number;
  private readonly scenario: MockScenario;
  private seq = 100;

  constructor(options: MockApiOptions = {}) {
    this.delayMs = options.delayMs ?? 0;
    this.scenario = options.scenario ?? 'normal';
    const now = options.now ?? new Date();
    this.deals = createMockDeals(now);
    this.favorites = createMockFavorites(this.deals, now);
    this.searches = createMockSearches();
    this.settings = createMockSettings();
    if (this.scenario === 'empty') {
      this.deals = [];
      this.favorites = [];
      this.searches = [];
    }
  }

  async getDeals(query: Partial<DealsQuery>): Promise<DealsResponse> {
    await this.tick();
    const sort = query.sort ?? 'fresh';
    const limit = query.limit ?? 20;
    const offset = query.cursor ? Number(query.cursor) : 0;
    const sorted = [...this.deals].sort((a, b) =>
      sort === 'profit'
        ? (b.price.profitBeforeRepairUsd ?? -Infinity) - (a.price.profitBeforeRepairUsd ?? -Infinity)
        : b.notifiedAt.localeCompare(a.notifiedAt),
    );
    const items = sorted.slice(offset, offset + limit);
    const next = offset + limit;
    return clone({ items, nextCursor: next < sorted.length ? String(next) : null });
  }

  async getDeal(listingId: string): Promise<DealDto> {
    await this.tick();
    const deal = this.deals.find((d) => d.listing.id === listingId);
    if (!deal) throw new ApiError('not found', 404);
    return clone(deal);
  }

  async getMarket(query: MarketQuery): Promise<MarketResponse> {
    await this.tick();
    const deal = this.deals.find(
      (d) =>
        d.listing.make === query.make &&
        d.listing.model === query.model &&
        d.listing.year === query.year,
    );
    return mockMarket(deal?.price.marketPriceUsd ?? null, deal?.price.sampleSize ?? 0);
  }

  async getCatalog(): Promise<CatalogResponse> {
    await this.tick();
    return createMockCatalog(this.deals);
  }

  async listSearches(): Promise<SearchParams[]> {
    await this.tick();
    return clone(this.searches);
  }

  async createSearch(input: SearchInput): Promise<SearchParams> {
    await this.tick();
    const search: SearchParams = { ...clone(input), id: `s${++this.seq}`, ownerUserId: MOCK_USER_ID };
    this.searches.push(search);
    return clone(search);
  }

  async updateSearch(id: string, input: SearchInput): Promise<SearchParams> {
    await this.tick();
    const i = this.searches.findIndex((s) => s.id === id);
    if (i < 0) throw new ApiError('not found', 404);
    const updated: SearchParams = { ...clone(input), id, ownerUserId: MOCK_USER_ID };
    this.searches[i] = updated;
    return clone(updated);
  }

  async deleteSearch(id: string): Promise<void> {
    await this.tick();
    this.searches = this.searches.filter((s) => s.id !== id);
  }

  async listFavorites(): Promise<FavoriteDto[]> {
    await this.tick();
    return clone(
      [...this.favorites].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );
  }

  async updateFavorite(listingId: string, update: FavoriteUpdate): Promise<FavoriteDto> {
    await this.tick();
    const now = new Date().toISOString();
    let fav = this.favorites.find((f) => f.deal.listing.id === listingId);
    if (!fav) {
      const deal = this.deals.find((d) => d.listing.id === listingId);
      if (!deal) throw new ApiError('not found', 404);
      deal.favorite = true;
      fav = {
        deal,
        status: 'new',
        note: '',
        repairEstimateUsd: null,
        buyPriceUsd: null,
        repairActualUsd: null,
        sellPriceUsd: null,
        updatedAt: now,
      };
      this.favorites.push(fav);
    }
    Object.assign(fav, clone(update), { updatedAt: now });
    return clone(fav);
  }

  async removeFavorite(listingId: string): Promise<void> {
    await this.tick();
    this.favorites = this.favorites.filter((f) => f.deal.listing.id !== listingId);
    const deal = this.deals.find((d) => d.listing.id === listingId);
    if (deal) deal.favorite = false;
  }

  async getSettings(): Promise<UserSettings> {
    await this.tick();
    return clone(this.settings);
  }

  async updateSettings(update: SettingsUpdate): Promise<UserSettings> {
    await this.tick();
    this.settings = { ...this.settings, ...clone(update) };
    return clone(this.settings);
  }

  private async tick(): Promise<void> {
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.scenario === 'error') throw new ApiError('mock failure', 503);
  }
}
