import {
  DEFAULT_SETTINGS,
  type CatalogResponse,
  type DealDto,
  type FavoriteDto,
  type FlagReason,
  type MarketResponse,
  type SearchParams,
  type UserSettings,
} from '@cars/shared/contracts';
import { carGallery } from './photos';

/** Realistic mock data: cheap cars in Kharkiv and the oblast, $3–8k. */

export const MOCK_USER_ID = 100200300;

interface MockCar {
  externalId: string;
  make: string;
  model: string;
  title: string;
  year: number;
  mileageKkm: number | null;
  priceUsd: number;
  marketPriceUsd: number | null;
  sampleSize: number;
  method: 'own_median' | 'wide_median' | 'none';
  fuel: string | null;
  engineL: number | null;
  gearbox: string | null;
  city: string;
  description: string;
  badges: string[];
  flags: FlagReason[];
  minutesAgo: number;
  hue: number;
  vin?: string;
}

const CARS: MockCar[] = [
  {
    externalId: '38912201',
    make: 'hyundai',
    model: 'accent',
    title: 'Hyundai Accent 1.4 MT',
    year: 2008,
    mileageKkm: 168,
    priceUsd: 4300,
    marketPriceUsd: 5350,
    sampleSize: 34,
    method: 'own_median',
    fuel: 'petrol',
    engineL: 1.4,
    gearbox: 'manual',
    city: 'Харків',
    description:
      'Один владелец в Украине 10 лет. Масло не ест, коробка чёткая. Зимняя резина в подарок. Вопросы по телефону.',
    badges: ['Перевірений VIN'],
    flags: [],
    minutesAgo: 4,
    hue: 210,
    vin: 'KMHCN41BP8U123456',
  },
  {
    externalId: '38911877',
    make: 'chevrolet',
    model: 'aveo',
    title: 'Chevrolet Aveo 1.5',
    year: 2007,
    mileageKkm: 210,
    priceUsd: 3400,
    marketPriceUsd: 4950,
    sampleSize: 21,
    method: 'own_median',
    fuel: 'gas_petrol',
    engineL: 1.5,
    gearbox: 'manual',
    city: 'Мерефа',
    description:
      'ГБО 4 поколения, вписано в техпаспорт. Требует покраски заднего крыла, есть мелкие сколы. Ходовая сделана в прошлом году.',
    badges: ['Торг'],
    flags: ['possible_repair', 'bargain_hint'],
    minutesAgo: 17,
    hue: 0,
  },
  {
    externalId: '38910455',
    make: 'daewoo',
    model: 'lanos',
    title: 'Daewoo Lanos 1.5 SE',
    year: 2008,
    mileageKkm: 145,
    priceUsd: 3100,
    marketPriceUsd: 4100,
    sampleSize: 48,
    method: 'own_median',
    fuel: 'gas_petrol',
    engineL: 1.5,
    gearbox: 'manual',
    city: 'Чугуїв',
    description:
      'Родной пробег, гаражное хранение. Кондиционер работает. Документы в порядке, продаю сам.',
    badges: [],
    flags: [],
    minutesAgo: 42,
    hue: 120,
  },
  {
    externalId: '38909120',
    make: 'toyota',
    model: 'matrix',
    title: 'Toyota Matrix 1.8 AT',
    year: 2005,
    mileageKkm: 232,
    priceUsd: 5900,
    marketPriceUsd: 7100,
    sampleSize: 12,
    method: 'own_median',
    fuel: 'petrol',
    engineL: 1.8,
    gearbox: 'automatic',
    city: 'Харків',
    description:
      'Надійна машина, автомат працює без нарікань. Новий акумулятор, ТО зроблене. Можливий невеликий торг біля авто.',
    badges: ['Торг'],
    flags: ['bargain_hint'],
    minutesAgo: 95,
    hue: 30,
  },
  {
    externalId: '38907781',
    make: 'hyundai',
    model: 'accent',
    title: 'Hyundai Accent 1.4 AT',
    year: 2011,
    mileageKkm: 121,
    priceUsd: 6800,
    marketPriceUsd: 7850,
    sampleSize: 19,
    method: 'own_median',
    fuel: 'petrol',
    engineL: 1.4,
    gearbox: 'automatic',
    city: 'Лозова',
    description: 'Автомат, кондиционер, ABS. Сервисная история. Без ДТП.',
    badges: ['Перевірений VIN', 'Без ДТП'],
    flags: [],
    minutesAgo: 180,
    hue: 260,
  },
  {
    externalId: '38906502',
    make: 'daewoo',
    model: 'lanos',
    title: 'Daewoo Lanos 1.4',
    year: 2012,
    mileageKkm: 98,
    priceUsd: 3950,
    marketPriceUsd: 4950,
    sampleSize: 4,
    method: 'wide_median',
    fuel: 'petrol',
    engineL: 1.4,
    gearbox: 'manual',
    city: 'Ізюм',
    description: '',
    badges: [],
    flags: ['low_data'],
    minutesAgo: 320,
    hue: 50,
  },
  {
    externalId: '38905233',
    make: 'chevrolet',
    model: 'aveo',
    title: 'Chevrolet Aveo 1.2 хетчбек',
    year: 2010,
    mileageKkm: 176,
    priceUsd: 4100,
    marketPriceUsd: 5200,
    sampleSize: 27,
    method: 'own_median',
    fuel: 'petrol',
    engineL: 1.2,
    gearbox: 'manual',
    city: 'Харків',
    description: 'Экономичная, 6 л по городу. Небольшая вмятина на двери, на ходу не влияет.',
    badges: [],
    flags: ['possible_repair'],
    minutesAgo: 610,
    hue: 180,
  },
  {
    externalId: '38903011',
    make: 'toyota',
    model: 'matrix',
    title: 'Toyota Matrix 1.8 MT',
    year: 2008,
    mileageKkm: 199,
    priceUsd: 7400,
    marketPriceUsd: 8950,
    sampleSize: 6,
    method: 'own_median',
    fuel: 'petrol',
    engineL: 1.8,
    gearbox: 'manual',
    city: 'Богодухів',
    description: 'Механіка, кліматконтроль, підігрів сидінь. Свіжі гальма і ремені.',
    badges: ['Перевірений VIN'],
    flags: [],
    minutesAgo: 1500,
    hue: 330,
  },
];

const HEX64 = 'a3f5c2e1b4d6978877665544332211ffeeddccbbaa99887766554433221100aa';

export function createMockDeals(now: Date = new Date()): DealDto[] {
  const base = now.getTime();
  return CARS.map((c) => {
    const notifiedAt = new Date(base - c.minutesAgo * 60_000).toISOString();
    const publishedAt = new Date(base - (c.minutesAgo + 3) * 60_000).toISOString();
    const profit =
      c.marketPriceUsd === null
        ? null
        : c.marketPriceUsd - c.priceUsd - DEFAULT_SETTINGS.baseCostsUsd;
    return {
      listing: {
        id: `autoria:${c.externalId}`,
        source: 'autoria',
        externalId: c.externalId,
        url: `https://auto.ria.com/uk/auto_${c.make}_${c.model}_${c.externalId}.html`,
        title: c.title,
        make: c.make,
        model: c.model,
        generation: null,
        year: c.year,
        mileageKkm: c.mileageKkm,
        priceUsd: c.priceUsd,
        fuel: c.fuel,
        engineL: c.engineL,
        gearbox: c.gearbox,
        city: c.city,
        regionId: 7,
        description: c.description,
        photos: carGallery(c.hue),
        badges: c.badges,
        sellerKey: HEX64,
        isDealer: false,
        importedFrom: null,
        hasAccident: false,
        vin: c.vin ?? null,
        plate: null,
        publishedAt,
        fetchedAt: notifiedAt,
      },
      verdict: { hide: false, hideReasons: [], flags: c.flags, matched: [] },
      price: {
        marketPriceUsd: c.marketPriceUsd,
        sampleSize: c.sampleSize,
        method: c.method,
        profitBeforeRepairUsd: profit,
      },
      notifiedAt,
      favorite: false,
    };
  });
}

/** Favorites at different pipeline stages; mutates `deals[i].favorite`. */
export function createMockFavorites(deals: DealDto[], now: Date = new Date()): FavoriteDto[] {
  const at = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const pick = (externalId: string) => {
    const deal = deals.find((d) => d.listing.externalId === externalId);
    if (!deal) throw new Error(`mock deal ${externalId} missing`);
    deal.favorite = true;
    return deal;
  };
  return [
    {
      deal: pick('38912201'),
      status: 'called',
      note: 'Продавец Сергей, смотреть в субботу после 10.',
      repairEstimateUsd: 250,
      buyPriceUsd: null,
      repairActualUsd: null,
      sellPriceUsd: null,
      updatedAt: at(2),
    },
    {
      deal: pick('38911877'),
      status: 'bought',
      note: 'Сторговал на 200. Крыло красить у Вовы.',
      repairEstimateUsd: 400,
      buyPriceUsd: 3200,
      repairActualUsd: 380,
      sellPriceUsd: null,
      updatedAt: at(60),
    },
    {
      deal: pick('38910455'),
      status: 'sold',
      note: '',
      repairEstimateUsd: 150,
      buyPriceUsd: 2900,
      repairActualUsd: 120,
      sellPriceUsd: 4050,
      updatedAt: at(600),
    },
  ];
}

export function createMockSearches(): SearchParams[] {
  return [
    {
      id: 's1',
      ownerUserId: MOCK_USER_ID,
      enabled: true,
      name: 'Accent / Aveo',
      makes: [
        { make: 'hyundai', models: ['accent'] },
        { make: 'chevrolet', models: ['aveo'] },
      ],
      yearFrom: 2005,
      yearTo: 2012,
      priceTo: 7000,
      mileageToKkm: 250,
      minProfitUsd: 800,
    },
    {
      id: 's2',
      ownerUserId: MOCK_USER_ID,
      enabled: true,
      name: 'Ланосы',
      makes: [{ make: 'daewoo', models: ['lanos'] }],
      priceTo: 4500,
      fuel: ['petrol', 'gas_petrol'],
      minProfitUsd: 700,
    },
    {
      id: 's3',
      ownerUserId: MOCK_USER_ID,
      enabled: false,
      name: 'Matrix автомат',
      makes: [
        { make: 'toyota', models: ['matrix'] },
        { make: 'hyundai', models: ['matrix'] },
      ],
      yearFrom: 2004,
      priceFrom: 4000,
      priceTo: 8000,
      gearbox: ['automatic'],
      minProfitUsd: 900,
    },
  ];
}

export function createMockSettings(): UserSettings {
  return { userId: MOCK_USER_ID, ...DEFAULT_SETTINGS };
}

/** Deterministic market stats around the deal's median. */
export function mockMarket(medianUsd: number | null, sampleSize: number): MarketResponse {
  if (medianUsd === null) return { medianUsd: null, sampleSize: 0, activeListings: 0, history: [] };
  const drift = [180, 150, 120, 60, 80, 20, -30, 0];
  const start = Date.UTC(2026, 9, 5);
  return {
    medianUsd,
    sampleSize,
    activeListings: Math.max(3, Math.round(sampleSize * 0.6)),
    history: drift.map((d, i) => ({
      week: new Date(start + i * 7 * 86_400_000).toISOString().slice(0, 10),
      medianUsd: medianUsd + d,
    })),
  };
}

/** Catalog as the Worker would build it: mock deals plus a few makes outside the hand-picked list. */
export function createMockCatalog(deals: readonly DealDto[]): CatalogResponse {
  const counts = new Map<string, Map<string, number>>();
  const bump = (make: string, model: string, n: number) => {
    const m = counts.get(make) ?? new Map<string, number>();
    m.set(model, (m.get(model) ?? 0) + n);
    counts.set(make, m);
  };
  for (const d of deals) bump(d.listing.make, d.listing.model, 1);
  bump('vaz-lada', '2107', 40);
  bump('vaz-lada', '2110', 25);
  bump('zaz', 'sens', 18);
  bump('mazda', '3', 12);
  bump('mazda', 'cx-5', 4);
  bump('volkswagen', 'passat-b5', 9);
  bump('volkswagen', 'passat-b6', 7);
  bump('honda', 'civic', 6);
  bump('bmw', '5-series', 5);
  bump('audi', 'a6', 5);
  bump('peugeot', '308', 4);
  bump('mercedes-benz', 'e-class', 3);
  bump('subaru', 'forester', 2);
  return [...counts.entries()]
    .map(([make, models]) => ({
      make,
      count: [...models.values()].reduce((a, b) => a + b, 0),
      models: [...models.entries()].map(([model, count]) => ({ model, count })).sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.count - a.count);
}
