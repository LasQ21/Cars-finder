import type { Listing } from '@cars/shared/contracts';

export const SELLER_A = 'a'.repeat(64);
export const SELLER_B = 'b'.repeat(64);

/** A clean private-seller listing; override fields per test. */
export function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: 'autoria:1',
    source: 'autoria',
    externalId: '1',
    url: 'https://auto.ria.com/uk/auto_hyundai_accent_1.html',
    title: 'Hyundai Accent 2008',
    make: 'hyundai',
    model: 'accent',
    generation: null,
    year: 2008,
    mileageKkm: 180,
    priceUsd: 5000,
    fuel: 'бензин',
    engineL: 1.4,
    gearbox: 'механіка',
    city: 'Харків',
    regionId: 7,
    description: '',
    photos: [],
    badges: [],
    sellerKey: SELLER_A,
    isDealer: false,
    importedFrom: null,
    hasAccident: null,
    vin: null,
    plate: null,
    publishedAt: null,
    fetchedAt: '2026-11-30T10:00:00Z',
    ...overrides,
  };
}
