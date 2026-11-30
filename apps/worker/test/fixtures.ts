import type { FilterVerdict, Listing } from '@cars/shared/contracts';

export const OK_VERDICT: FilterVerdict = { hide: false, hideReasons: [], flags: [], matched: [] };

let seq = 1000;
export function makeListing(over: Partial<Listing> = {}): Listing {
  const externalId = over.externalId ?? String(seq++);
  return {
    id: `autoria:${externalId}`,
    source: 'autoria',
    externalId,
    url: `https://auto.ria.com/uk/auto_hyundai_accent_${externalId}.html`,
    title: 'Hyundai Accent 2008',
    make: 'hyundai',
    model: 'accent',
    generation: null,
    year: 2008,
    mileageKkm: 180,
    priceUsd: 5000,
    fuel: 'petrol',
    engineL: 1.4,
    gearbox: 'manual',
    city: 'Харків',
    regionId: null,
    description: 'Продаю свою машину',
    photos: [],
    badges: [],
    sellerKey: null,
    isDealer: false,
    importedFrom: null,
    hasAccident: null,
    vin: null,
    plate: null,
    publishedAt: null,
    fetchedAt: '2026-11-30T10:00:00.000Z',
    ...over,
  };
}
