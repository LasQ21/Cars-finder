import { describe, expect, it, vi } from 'vitest';
import { DealsResponseSchema, FavoriteDtoSchema, SearchParamsSchema, UserSettingsSchema } from '@cars/shared/contracts';
import { readConfig } from '../config';
import { createMockDeals } from '../mocks/data';
import { ApiError } from './client';
import { HttpApiClient } from './http';
import { createApiClient } from './index';
import { MockApiClient } from './mock';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('config flag', () => {
  it('uses mocks unless VITE_USE_MOCKS=false', () => {
    expect(readConfig({}).useMocks).toBe(true);
    expect(readConfig({ VITE_USE_MOCKS: 'true' }).useMocks).toBe(true);
    expect(readConfig({ VITE_USE_MOCKS: 'false', VITE_API_URL: 'https://api.example/' })).toEqual({
      useMocks: false,
      apiUrl: 'https://api.example',
    });
  });

  it('creates the matching client', () => {
    const getInitData = () => null;
    expect(createApiClient({ useMocks: true, apiUrl: '' }, getInitData)).toBeInstanceOf(MockApiClient);
    expect(createApiClient({ useMocks: false, apiUrl: 'https://x.example' }, getInitData)).toBeInstanceOf(
      HttpApiClient,
    );
  });
});

describe('HttpApiClient', () => {
  const deals = createMockDeals(new Date('2026-11-30T12:00:00Z'));

  it('sends tma auth, builds the URL and validates the response', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ items: deals.slice(0, 2), nextCursor: 'abc' }));
    const client = new HttpApiClient({
      baseUrl: 'https://api.example/',
      getInitData: () => 'query_id=1&hash=xyz',
      fetchImpl,
    });
    const res = await client.getDeals({ sort: 'profit', limit: 2 });
    expect(res.items).toHaveLength(2);
    expect(res.nextCursor).toBe('abc');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example/api/deals?sort=profit&limit=2');
    expect((init.headers as Record<string, string>).Authorization).toBe('tma query_id=1&hash=xyz');
  });

  it('sends JSON bodies for writes', async () => {
    const fav = {
      deal: deals[0],
      status: 'called',
      note: '',
      repairEstimateUsd: 200,
      buyPriceUsd: null,
      repairActualUsd: null,
      sellPriceUsd: null,
      updatedAt: '2026-11-30T12:00:00Z',
    };
    const fetchImpl = vi.fn(async () => jsonResponse(fav));
    const client = new HttpApiClient({ baseUrl: 'https://api.example', getInitData: () => null, fetchImpl });
    await client.updateFavorite('autoria:1', { status: 'called', repairEstimateUsd: 200 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example/api/favorites/autoria%3A1');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ status: 'called', repairEstimateUsd: 200 });
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('throws ApiError with status on HTTP errors and on invalid payloads', async () => {
    const client404 = new HttpApiClient({
      baseUrl: 'https://api.example',
      getInitData: () => null,
      fetchImpl: async () => new Response('nope', { status: 404 }),
    });
    await expect(client404.getDeal('autoria:1')).rejects.toMatchObject({ name: 'ApiError', status: 404 });

    const clientBad = new HttpApiClient({
      baseUrl: 'https://api.example',
      getInitData: () => null,
      fetchImpl: async () => jsonResponse({ items: 'oops' }),
    });
    await expect(clientBad.getDeals({})).rejects.toThrow();

    const clientDown = new HttpApiClient({
      baseUrl: 'https://api.example',
      getInitData: () => null,
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(clientDown.getSettings()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('MockApiClient', () => {
  it('returns contract-valid data', async () => {
    const api = new MockApiClient({ now: new Date('2026-11-30T12:00:00Z') });
    DealsResponseSchema.parse(await api.getDeals({}));
    FavoriteDtoSchema.array().parse(await api.listFavorites());
    SearchParamsSchema.array().parse(await api.listSearches());
    UserSettingsSchema.parse(await api.getSettings());
  });

  it('paginates with a cursor', async () => {
    const api = new MockApiClient();
    const first = await api.getDeals({ limit: 5 });
    expect(first.items).toHaveLength(5);
    const second = await api.getDeals({ limit: 5, cursor: first.nextCursor! });
    expect(second.items).toHaveLength(3);
    expect(second.nextCursor).toBeNull();
  });
});
