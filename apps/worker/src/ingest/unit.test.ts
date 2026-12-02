import { describe, expect, it } from 'vitest';
import { makeListing } from '../../test/fixtures';
import { bearerMatches } from './auth';
import { matchesSearch, shouldNotify } from './match';
import type { SearchParams, UserSettings } from '@cars/shared/contracts';

const settings: UserSettings = { userId: 1, lang: 'ru', baseCostsUsd: 150, minProfitUsd: 800, quietHours: null };
const search = (over: Partial<SearchParams> = {}): SearchParams => ({
  id: 's', ownerUserId: 1, enabled: true, name: 'x', makes: [], minProfitUsd: 800, ...over,
});
const price = (profit: number | null) => ({ marketPriceUsd: 6000, sampleSize: 10, method: 'own_median' as const, profitBeforeRepairUsd: profit });

describe('bearerMatches', () => {
  it('accepts only the exact token', () => {
    expect(bearerMatches('Bearer secret', 'secret')).toBe(true);
    expect(bearerMatches('Bearer secreT', 'secret')).toBe(false);
    expect(bearerMatches('Bearer secret2', 'secret')).toBe(false);
    expect(bearerMatches('secret', 'secret')).toBe(false);
    expect(bearerMatches(undefined, 'secret')).toBe(false);
    expect(bearerMatches('Bearer ', '')).toBe(false);
  });
});

describe('matching', () => {
  const l = makeListing({ make: 'hyundai', model: 'accent', year: 2008, priceUsd: 5000, mileageKkm: 180 });
  it('applies make/model/year/price/mileage filters', () => {
    expect(matchesSearch(l, search())).toBe(true);
    expect(matchesSearch(l, search({ makes: [{ make: 'hyundai', models: [] }] }))).toBe(true);
    expect(matchesSearch(l, search({ makes: [{ make: 'hyundai', models: ['getz'] }] }))).toBe(false);
    expect(matchesSearch(l, search({ yearFrom: 2010 }))).toBe(false);
    expect(matchesSearch(l, search({ priceTo: 4000 }))).toBe(false);
    expect(matchesSearch(l, search({ mileageToKkm: 150 }))).toBe(false);
    expect(matchesSearch(l, search({ enabled: false }))).toBe(false);
  });
  it('keeps an existing "Accent" search working and matches model generations', () => {
    const accent = search({ makes: [{ make: 'hyundai', models: ['accent'] }], minProfitUsd: 800 });
    expect(matchesSearch(l, accent)).toBe(true);
    expect(shouldNotify(l, price(900), settings, [accent])).toBe(true);
    expect(matchesSearch(makeListing({ make: 'hyundai', model: 'getz' }), accent)).toBe(false);

    const passat = search({ makes: [{ make: 'volkswagen', models: ['passat'] }] });
    const vw = (model: string) => makeListing({ make: 'volkswagen', model, year: 2008, priceUsd: 5000, mileageKkm: 180 });
    expect(matchesSearch(vw('passat-b6'), passat)).toBe(true);
    expect(matchesSearch(vw('passat'), passat)).toBe(true);
    expect(matchesSearch(vw('cc-passat-cc'), passat)).toBe(false);
    expect(matchesSearch(vw('passatx'), passat)).toBe(false);
    // An exact generation stays exact.
    expect(matchesSearch(vw('passat-b5'), search({ makes: [{ make: 'volkswagen', models: ['passat-b6'] }] }))).toBe(false);
  });
  it('uses the global threshold without searches and per-search thresholds otherwise', () => {
    expect(shouldNotify(l, price(800), settings, [])).toBe(true);
    expect(shouldNotify(l, price(799), settings, [])).toBe(false);
    expect(shouldNotify(l, price(600), settings, [search({ minProfitUsd: 500 })])).toBe(true);
    expect(shouldNotify(l, price(null), settings, [])).toBe(false);
  });
});
