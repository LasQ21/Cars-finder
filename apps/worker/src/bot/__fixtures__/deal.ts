import { DEFAULT_SETTINGS, type Deal, type Lang } from '@cars/shared/contracts';
import { vi } from 'vitest';
import type { BotRepo, BotStatus, BotUser } from '../repo';

export function makeDeal(
  overrides: {
    listing?: Partial<Deal['listing']>;
    verdict?: Partial<Deal['verdict']>;
    price?: Partial<Deal['price']>;
  } = {},
): Deal {
  return {
    listing: {
      id: 'autoria:40155329',
      source: 'autoria',
      externalId: '40155329',
      url: 'https://auto.ria.com/uk/auto_hyundai_accent_40155329.html',
      title: 'Hyundai Accent 2008',
      make: 'hyundai',
      model: 'accent',
      generation: null,
      year: 2008,
      mileageKkm: 180,
      priceUsd: 5000,
      fuel: 'Бензин',
      engineL: 1.4,
      gearbox: 'Ручна / Механіка',
      city: 'Харків',
      regionId: 7,
      description: 'Терміново',
      photos: ['https://cdn.riastatic.com/photosnew/auto/photo/hyundai_accent__1f.jpg'],
      badges: ['Торг'],
      sellerKey: null,
      isDealer: false,
      importedFrom: null,
      hasAccident: null,
      vin: null,
      plate: null,
      publishedAt: '2025-07-15T10:00:00Z',
      fetchedAt: '2025-07-15T10:01:00Z',
      ...overrides.listing,
    },
    verdict: { hide: false, hideReasons: [], flags: [], matched: [], ...overrides.verdict },
    price: {
      marketPriceUsd: 5900,
      sampleSize: 34,
      method: 'own_median',
      profitBeforeRepairUsd: 900,
      ...overrides.price,
    },
  };
}

export function makeUser(id: number, lang: Lang = 'ru', extra: Partial<BotUser> = {}): BotUser {
  return { userId: id, ...DEFAULT_SETTINGS, lang, paused: false, active: true, ...extra };
}

/** In-memory BotRepo with spies on every method. */
export function makeRepo(initial: BotUser[] = [], status?: Partial<BotStatus>) {
  const users = new Map(initial.map((u) => [u.userId, { ...u }]));
  const repo = {
    users,
    ensureUser: vi.fn(async (userId: number, defaults: { lang: Lang }) => {
      const existing = users.get(userId);
      const u = existing ? { ...existing, active: true } : makeUser(userId, defaults.lang);
      users.set(userId, u);
      return u;
    }),
    getSettings: vi.fn(async (userId: number) => users.get(userId) ?? null),
    setLang: vi.fn(async (userId: number, lang: Lang) => {
      const u = users.get(userId);
      if (u) u.lang = lang;
    }),
    setPaused: vi.fn(async (userId: number, paused: boolean) => {
      const u = users.get(userId);
      if (u) u.paused = paused;
    }),
    addFavorite: vi.fn(async () => {}),
    addFeedback: vi.fn(async () => {}),
    blockSellerByListing: vi.fn(async () => ({ blocked: true })),
    getStatus: vi.fn(async (): Promise<BotStatus> => ({
      lastHeartbeatAt: null,
      listings24h: 0,
      deals24h: 0,
      ...status,
    })),
  } satisfies BotRepo & { users: Map<number, BotUser> };
  return repo;
}
