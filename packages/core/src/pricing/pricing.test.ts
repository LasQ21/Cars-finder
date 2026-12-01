import { describe, expect, it } from 'vitest';
import type { Listing } from '@cars/shared/contracts';
import {
  COMPARABLES_LIMIT,
  type ComparableRow,
  comparablesQuery,
  estimatePrice,
  isLowData,
  lastSeenCutoffIso,
  needsWideSample,
  priceSanity,
  wideComparablesQuery,
} from './index';

function listing(over: Partial<Listing> = {}): Listing {
  return {
    id: 'autoria:100',
    source: 'autoria',
    externalId: '100',
    url: 'https://auto.ria.com/uk/auto_x_100.html',
    title: 'Hyundai Accent 2010',
    make: 'hyundai',
    model: 'accent',
    generation: null,
    year: 2010,
    mileageKkm: 200,
    priceUsd: 4000,
    fuel: 'бензин',
    engineL: 1.4,
    gearbox: 'ручна',
    city: 'Харків',
    regionId: 7,
    description: '',
    photos: [],
    badges: [],
    sellerKey: null,
    isDealer: false,
    importedFrom: null,
    hasAccident: null,
    vin: null,
    plate: null,
    publishedAt: null,
    fetchedAt: '2026-11-30T12:00:00.000Z',
    ...over,
  };
}

let seq = 0;
function row(priceUsd: number, over: Partial<ComparableRow> = {}): ComparableRow {
  seq += 1;
  return { id: `olx:c${seq}`, year: 2010, mileageKkm: 200, gearbox: 'ручна', priceUsd, ...over };
}
const rows = (prices: number[], over: Partial<ComparableRow> = {}) =>
  prices.map((p) => row(p, over));

// Legacy thresholds keep these fixtures small; defaults are tested separately.
const settings = { baseCostsUsd: 150, minOwnSample: 5, minWideSample: 3 };

describe('comparablesQuery / wideComparablesQuery', () => {
  it('builds a parameterized close query (year ±1, 45-day cutoff, excludes itself)', () => {
    const q = comparablesQuery(listing());
    expect(q.params).toEqual([
      'hyundai',
      'accent',
      2009,
      2011,
      '2026-10-16T12:00:00.000Z',
      'autoria:100',
    ]);
    expect(q.sql).toContain('make = ? AND model = ? AND year BETWEEN ? AND ?');
    expect(q.sql).toContain('hidden = 0');
    expect(q.sql).toContain('last_seen_at >= ?');
    expect(q.sql).toContain('id <> ?');
    expect(q.sql).toContain(`LIMIT ${COMPARABLES_LIMIT}`);
    // Placeholder count matches params.
    expect(q.sql.split('?').length - 1).toBe(q.params.length);
  });

  it('aliases columns to ComparableRow fields', () => {
    const { sql } = comparablesQuery(listing());
    expect(sql).toMatch(
      /SELECT id, year, mileage_kkm AS mileageKkm, gearbox, fuel, body_type AS bodyType, engine_l AS engineL, price_usd AS priceUsd FROM listings/,
    );
  });

  it('never inlines user data into SQL', () => {
    const evil = listing({
      make: "x' OR 1=1 --",
      model: 'm"; DROP TABLE listings;',
      id: "autoria:1'",
    });
    const q = comparablesQuery(evil);
    expect(q.sql).not.toContain('OR 1=1');
    expect(q.sql).not.toContain('DROP');
    expect(q.params[0]).toBe("x' OR 1=1 --");
  });

  it('wide query uses year ±2 with the same filters', () => {
    const q = wideComparablesQuery(listing({ year: 2008 }));
    expect(q.params).toEqual([
      'hyundai',
      'accent',
      2006,
      2010,
      '2026-10-16T12:00:00.000Z',
      'autoria:100',
    ]);
    expect(q.sql).toBe(comparablesQuery(listing()).sql);
  });

  it('accepts an explicit now (Date or ISO string)', () => {
    expect(comparablesQuery(listing(), { now: new Date('2026-03-01T00:00:00Z') }).params[4]).toBe(
      '2026-01-15T00:00:00.000Z',
    );
    expect(comparablesQuery(listing(), { now: '2026-03-01T02:00:00+02:00' }).params[4]).toBe(
      '2026-01-15T00:00:00.000Z',
    );
  });

  it('cutoff is normalized to UTC ISO even if fetchedAt has an offset', () => {
    expect(lastSeenCutoffIso(listing({ fetchedAt: '2026-11-30T14:00:00+02:00' }))).toBe(
      '2026-10-16T12:00:00.000Z',
    );
  });
});

describe('estimatePrice — own median', () => {
  it('odd sample: exact median', () => {
    const e = estimatePrice(listing(), rows([5000, 5200, 5400, 5600, 5800]), null, settings);
    expect(e).toEqual({
      marketPriceUsd: 5400,
      sampleSize: 5,
      method: 'own_median',
      profitBeforeRepairUsd: 1250,
    });
    expect(isLowData(e)).toBe(false);
  });

  it('even sample: mean of middle two, rounded to whole dollars', () => {
    // middle: 5300, 5301 → 5300.5 → 5301
    const e = estimatePrice(listing(), rows([5000, 5100, 5300, 5301, 5500, 5600]), null, settings);
    expect(e.marketPriceUsd).toBe(5301);
    expect(e.sampleSize).toBe(6);
    expect(e.profitBeforeRepairUsd).toBe(5301 - 4000 - 150);
    expect(Number.isInteger(e.profitBeforeRepairUsd)).toBe(true);
  });

  it('rounds profit when base costs are fractional', () => {
    const e = estimatePrice(listing(), rows([5000, 5000, 5000, 5000, 5000]), null, {
      ...settings,
      baseCostsUsd: 150.6,
    });
    expect(e.profitBeforeRepairUsd).toBe(849);
  });

  it('profit can be negative (overpriced listing)', () => {
    const e = estimatePrice(
      listing({ priceUsd: 6000 }),
      rows([5000, 5000, 5000, 5000, 5000]),
      null,
      settings,
    );
    expect(e.profitBeforeRepairUsd).toBe(-1150);
  });

  it('drops outliers before taking the median', () => {
    // Without IQR the 1 000 "на запчастини" and 15 000 typo would shift nothing here,
    // but they must not count towards sampleSize either.
    const close = rows([1000, 5000, 5100, 5200, 5300, 5400, 15000]);
    const e = estimatePrice(listing(), close, null, settings);
    expect(e.marketPriceUsd).toBe(5200);
    expect(e.sampleSize).toBe(5);
    expect(e.method).toBe('own_median');
  });

  it('outlier removal can push the close sample below the threshold', () => {
    // 5 rows, but one is an outlier → 4 usable → not own_median.
    const close = rows([5000, 5100, 5200, 5300, 20000]);
    const e = estimatePrice(listing(), close, null, settings);
    expect(e.method).toBe('none');
    expect(e.sampleSize).toBe(4);
  });

  it('ignores the listing itself if it slipped into the rows', () => {
    const close = [...rows([5000, 5000, 5000, 5000]), row(4000, { id: 'autoria:100' })];
    expect(estimatePrice(listing(), close, null, settings).method).toBe('none');
  });

  it('ignores rows outside year ±1 and with non-positive prices', () => {
    const close = [...rows([5000, 5000, 5000, 5000]), row(9000, { year: 2012 }), row(0), row(-5)];
    const e = estimatePrice(listing(), close, null, settings);
    expect(e.method).toBe('none');
    expect(e.sampleSize).toBe(4);
  });

  it('is deterministic regardless of row order', () => {
    const prices = [5600, 5000, 5400, 5200, 5800, 5100];
    const a = estimatePrice(listing(), rows(prices), null, settings);
    const b = estimatePrice(listing(), rows([...prices].reverse()), null, settings);
    expect(a).toEqual(b);
  });
});

describe('estimatePrice — mileage filter (±40 %)', () => {
  it.each([
    { name: 'lower bound inclusive (120 for 200)', m: 120, kept: true },
    { name: 'upper bound inclusive (280 for 200)', m: 280, kept: true },
    { name: 'just below (119)', m: 119, kept: false },
    { name: 'just above (281)', m: 281, kept: false },
    { name: 'row mileage unknown → kept', m: null, kept: true },
    { name: 'row mileage 0 (placeholder) → kept', m: 0, kept: true },
  ])('$name', ({ m, kept }) => {
    const close = [...rows([5000, 5000, 5000, 5000]), row(5000, { mileageKkm: m })];
    const e = estimatePrice(listing(), close, null, settings);
    expect(e.method).toBe(kept ? 'own_median' : 'none');
  });

  it('listing mileage null → no mileage filtering', () => {
    const close = rows([5000, 5100, 5200, 5300, 5400]).map((r, i) => ({
      ...r,
      mileageKkm: 20 + i * 200,
    }));
    const e = estimatePrice(listing({ mileageKkm: null }), close, null, settings);
    expect(e.method).toBe('own_median');
    expect(e.sampleSize).toBe(5);
  });

  it('listing mileage 0 is treated as unknown', () => {
    const close = rows([5000, 5100, 5200, 5300, 5400], { mileageKkm: 250 });
    expect(estimatePrice(listing({ mileageKkm: 0 }), close, null, settings).method).toBe(
      'own_median',
    );
  });

  it('low-mileage car is not priced against worn-out ones', () => {
    const close = [
      ...rows([7000, 7100, 7200, 7300, 7400], { mileageKkm: 100 }),
      ...rows([4000, 4100, 4200], { mileageKkm: 300 }),
    ];
    const e = estimatePrice(listing({ mileageKkm: 100 }), close, null, settings);
    expect(e.marketPriceUsd).toBe(7200);
    expect(e.sampleSize).toBe(5);
  });
});

describe('estimatePrice — gearbox', () => {
  it('excludes rows with a different known gearbox (case/space-insensitive match)', () => {
    const close = [
      ...rows([5000, 5100], { gearbox: 'ручна' }),
      ...rows([5200, 5300], { gearbox: ' Ручна ' }),
      row(5400, { gearbox: null }),
      ...rows([7000, 7000, 7000], { gearbox: 'автомат' }),
    ];
    const e = estimatePrice(listing(), close, null, settings);
    expect(e.method).toBe('own_median');
    expect(e.marketPriceUsd).toBe(5200);
    expect(e.sampleSize).toBe(5);
  });

  it('listing gearbox unknown → rows of any gearbox are used', () => {
    const close = [
      ...rows([5000, 5100, 5200], { gearbox: 'ручна' }),
      ...rows([5300, 5400], { gearbox: 'автомат' }),
    ];
    expect(estimatePrice(listing({ gearbox: null }), close, null, settings).sampleSize).toBe(5);
  });

  it('empty gearbox string is treated as unknown', () => {
    const close = rows([5000, 5100, 5200, 5300, 5400], { gearbox: 'автомат' });
    expect(estimatePrice(listing({ gearbox: '  ' }), close, null, settings).method).toBe(
      'own_median',
    );
  });
});

describe('estimatePrice — fallback chain', () => {
  const fewClose = rows([5000, 5200]);

  it('needsWideSample is true when close sample < 5', () => {
    expect(needsWideSample(listing(), fewClose, 5)).toBe(true);
    expect(needsWideSample(listing(), rows([5000, 5000, 5000, 5000, 5000]), 5)).toBe(false);
  });

  it('close < 5 and wide not provided → none', () => {
    const e = estimatePrice(listing(), fewClose, null, settings);
    expect(e).toEqual({
      marketPriceUsd: null,
      sampleSize: 2,
      method: 'none',
      profitBeforeRepairUsd: null,
    });
    expect(isLowData(e)).toBe(false);
  });

  it('close < 5, wide ≥ 3 → wide_median, low data', () => {
    const wide = [
      row(4600, { year: 2008, mileageKkm: 300 }),
      row(5000, { year: 2012, mileageKkm: 100 }),
      row(5400, { year: 2010 }),
    ];
    const e = estimatePrice(listing(), fewClose, wide, settings);
    expect(e).toEqual({
      marketPriceUsd: 5000,
      sampleSize: 3,
      method: 'wide_median',
      profitBeforeRepairUsd: 850,
    });
    expect(isLowData(e)).toBe(true);
  });

  it('wide ignores rows outside year ±2 and with a different gearbox', () => {
    const wide = [
      row(5000, { year: 2008 }),
      row(5100, { year: 2012 }),
      row(9000, { year: 2013 }),
      row(9000, { year: 2007 }),
      row(9000, { gearbox: 'автомат' }),
    ];
    const e = estimatePrice(listing(), [], wide, settings);
    expect(e.method).toBe('none');
    expect(e.sampleSize).toBe(2);
  });

  it('close < 5 and wide < 3 → none (no price invented from 2 cars)', () => {
    const e = estimatePrice(listing(), fewClose, rows([5000, 5200]), settings);
    expect(e.method).toBe('none');
    expect(e.marketPriceUsd).toBeNull();
    expect(e.profitBeforeRepairUsd).toBeNull();
  });

  it('own_median wins even if wide is provided', () => {
    const e = estimatePrice(
      listing(),
      rows([5000, 5000, 5000, 5000, 5000]),
      rows([9000, 9000, 9000]),
      settings,
    );
    expect(e.method).toBe('own_median');
    expect(e.marketPriceUsd).toBe(5000);
  });

  it('no data at all → none with sampleSize 0', () => {
    expect(estimatePrice(listing(), [], [], settings)).toEqual({
      marketPriceUsd: null,
      sampleSize: 0,
      method: 'none',
      profitBeforeRepairUsd: null,
    });
  });
});

describe('fuel, body type and default thresholds', () => {
  const base = { baseCostsUsd: 150 };

  it('needs 8 close comparables by default, else falls back to 5 wide', () => {
    expect(estimatePrice(listing(), rows([5000, 5000, 5000, 5000, 5000, 5000, 5000]), null, base).method).toBe('none');
    expect(estimatePrice(listing(), rows([5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000]), null, base).method).toBe('own_median');
    expect(estimatePrice(listing(), rows([5000, 5000]), rows([5000, 5000, 5000, 5000]), base).method).toBe('none');
    expect(estimatePrice(listing(), rows([5000, 5000]), rows([5000, 5000, 5000, 5000, 5000]), base).method).toBe('wide_median');
  });

  it('compares diesel only with diesel and wagons only with wagons', () => {
    const l = listing({ fuel: 'diesel', bodyType: 'wagon' });
    const close = [
      ...rows([9000, 9100, 9200, 9300, 9400], { fuel: 'diesel', bodyType: 'wagon' }),
      ...rows([7000, 7000, 7000], { fuel: 'petrol', bodyType: 'wagon' }),
      ...rows([7500, 7500], { fuel: 'diesel', bodyType: 'hatchback' }),
    ];
    const e = estimatePrice(l, close, null, settings);
    expect(e.sampleSize).toBe(5);
    expect(e.marketPriceUsd).toBe(9200);
  });

  it('keeps rows whose fuel or body is unknown', () => {
    const l = listing({ fuel: 'diesel', bodyType: 'wagon' });
    const close = rows([9000, 9100, 9200, 9300, 9400], { fuel: null, bodyType: undefined });
    expect(estimatePrice(l, close, null, settings).sampleSize).toBe(5);
  });
});

describe('wide sample mileage', () => {
  it('excludes far-off mileage in the fallback too (±60 %)', () => {
    const l = listing({ mileageKkm: 420 });
    const wide = [
      ...rows([2000, 2050, 2100, 2150, 2200], { mileageKkm: 400 }),
      ...rows([2800, 2900, 3000], { mileageKkm: 150 }),
    ];
    const e = estimatePrice(l, [], wide, { baseCostsUsd: 150 });
    expect(e.method).toBe('wide_median');
    expect(e.marketPriceUsd).toBe(2100);
    expect(e.sampleSize).toBe(5);
  });
});

describe('priceSanity', () => {
  it('flags deep discounts and hides absurd ones', () => {
    expect(priceSanity(4800, 6000)).toBe('ok'); // 80 %
    expect(priceSanity(3800, 6000)).toBe('too_cheap'); // 63 %
    expect(priceSanity(1300, 5699)).toBe('suspicious'); // 23 % — the wrecked Megane
    expect(priceSanity(1000, null)).toBe('ok');
  });
});

describe('engine size', () => {
  it('compares only similar engines (±15 %)', () => {
    const l = listing({ engineL: 3.5 });
    const close = [
      ...rows([7000, 7100, 7200, 7300, 7400], { engineL: 3.5 }),
      ...rows([9000, 9000, 9000], { engineL: 2.4 }),
      row(7150, { engineL: 3.3 }),
    ];
    const e = estimatePrice(l, close, null, settings);
    expect(e.sampleSize).toBe(6);
    expect(e.marketPriceUsd).toBe(7175);
  });
  it('treats 1.6 vs 2.0 as different and unknown as compatible', () => {
    const l = listing({ engineL: 1.6 });
    const close = [...rows([5000, 5000, 5000, 5000], { engineL: 2.0 }), ...rows([4000, 4000, 4000, 4000, 4000], { engineL: null })];
    expect(estimatePrice(l, close, null, settings).sampleSize).toBe(5);
  });
});
