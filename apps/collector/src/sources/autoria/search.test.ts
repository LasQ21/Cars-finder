import { describe, expect, it } from 'vitest';
import { ListingSchema } from '@cars/shared/contracts';
import { fixture, withPinia } from '../../testing/fixtures';
import { ParseError } from './errors';
import { parseSearchPage, parseSearchPageDetailed } from './search';

const fetchedAt = new Date('2026-11-30T23:00:00.000Z');
const search = fixture('autoria-search.html');
const kharkiv = fixture('autoria-search-kharkiv-p2.html');

describe('parseSearchPage (autoria-search.html)', () => {
  const r = parseSearchPageDetailed(search, { fetchedAt, regionId: 7 });
  const byId = new Map(r.listings.map((l) => [l.externalId, l]));

  it('takes only top-level cards, skipping "Пропозиція дня" and ad rows', () => {
    expect(r.cardCount).toBe(4);
    expect(r.listings.map((l) => l.externalId)).toEqual(['40155329', '40646900', '40421120', '40739346']);
    // 40535736 is the nested promoted card inside the OFTD0 block.
    expect(byId.has('40535736')).toBe(false);
    expect(r.skipped).toEqual([]);
    expect(r.totalPages).toBe(9412);
    expect(r.totalCount).toBe(188232);
  });

  it('every listing passes the shared ListingSchema', () => {
    for (const l of r.listings) expect(ListingSchema.safeParse(l).success).toBe(true);
  });

  it('normalizes the Ford Fiesta card', () => {
    expect(byId.get('40155329')).toEqual({
      id: 'autoria:40155329',
      source: 'autoria',
      externalId: '40155329',
      url: 'https://auto.ria.com/uk/auto_ford_fiesta_40155329.html',
      title: 'Ford Fiesta 2013',
      make: 'ford',
      model: 'fiesta',
      generation: 'VII покоління (FL)',
      year: 2013,
      mileageKkm: 180,
      priceUsd: 6000,
      fuel: 'diesel',
      engineL: 1.5,
      gearbox: 'manual',
      bodyType: 'hatchback',
      city: 'Київ',
      regionId: 7,
      description: expect.stringContaining('майданчикам та авто- бізнесменам прохання не турбувати'),
      photos: ['https://cdn4.riastatic.com/photosnew/auto/photo/ford_fiesta__650291466fx.webp'],
      badges: ['Готовий до перевірок', 'Доступний кредит', 'Торг', 'Перевірений VIN', 'ТОП', 'Тільки на AUTO.RIA'],
      sellerKey: null,
      isDealer: null,
      importedFrom: null,
      hasAccident: null,
      vin: null,
      plate: 'KA7847AX',
      publishedAt: '2026-11-21T23:00:00.000Z',
      fetchedAt: '2026-11-30T23:00:00.000Z',
    });
  });

  it('reads accident, dealer and owner badges', () => {
    const jeep = byId.get('40646900')!;
    expect(jeep.hasAccident).toBe(true);
    expect(jeep.fuel).toBe('gas_petrol');
    expect(jeep.engineL).toBe(2.36);
    expect(jeep.gearbox).toBe('automatic');
    expect(jeep.priceUsd).toBe(8400); // price.USD, not the crossed-out discountPrice
    expect(jeep.generation).toBe('I покоління (2nd FL)/MK');

    expect(byId.get('40739346')!.isDealer).toBe(true); // "Перевірений дилер"
    expect(byId.get('40739346')!.plate).toBeNull();
    expect(byId.get('40421120')!.isDealer).toBe(false); // "Власник авто"
    expect(byId.get('40421120')!.publishedAt).toBe('2026-11-30T07:00:00.000Z'); // "16 годин тому"
  });

  it('parseSearchPage returns the listings only', () => {
    expect(parseSearchPage(search, { fetchedAt })).toHaveLength(4);
    expect(parseSearchPage(search, { fetchedAt })[0]!.regionId).toBeNull();
  });
});

describe('parseSearchPage (Kharkiv, sorted by date, page 2)', () => {
  const ls = parseSearchPage(kharkiv, { fetchedAt, regionId: 7 });

  it('handles "Не вказано" gearbox, fuel without volume, compound slugs', () => {
    const [sens, vaz, cc] = ls;
    expect(sens).toMatchObject({ make: 'daewoo', model: 'sens', gearbox: null, fuel: 'gas_petrol', engineL: 1.3 });
    expect(vaz).toMatchObject({ make: 'vaz-lada', model: '2104', fuel: 'petrol', engineL: null, mileageKkm: 21 });
    expect(cc).toMatchObject({ make: 'volkswagen', model: 'cc-passat-cc', hasAccident: true, city: 'Харків' });
    expect(ls.every((l) => l.publishedAt === '2026-11-30T20:00:00.000Z')).toBe(true); // "3 години тому"
  });
});

describe('parseSearchPage: structure checks', () => {
  it('returns [] for an honestly empty result list', () => {
    const empty = withPinia(search, (s) => {
      s.list.lists.items.items = [];
    });
    expect(parseSearchPage(empty)).toEqual([]);
  });

  it('throws ParseError when the state script is gone', () => {
    const html = search.replace('window.__PINIA__', 'window.__SOMETHING_ELSE__');
    expect(() => parseSearchPage(html)).toThrow(ParseError);
    try {
      parseSearchPage(html);
    } catch (e) {
      expect((e as ParseError).code).toBe('NO_STATE');
    }
  });

  it('throws ParseError on invalid JSON', () => {
    const html = search.replace('window.__PINIA__ = {', 'window.__PINIA__ = {oops');
    expect(() => parseSearchPage(html)).toThrow(/BAD_STATE_JSON/);
  });

  it('throws ParseError when the list moved', () => {
    const moved = withPinia(search, (s) => {
      s.list.lists.results = s.list.lists.items;
      delete s.list.lists.items;
    });
    expect(() => parseSearchPage(moved)).toThrow(/NO_ITEMS/);
  });

  it('throws ParseError when cards exist but their fields were renamed', () => {
    const renamed = withPinia(search, (s) => {
      for (const it of s.list.lists.items.items) {
        const d = it.component?.advertisementCard?.data;
        if (d) {
          d.cost = d.price;
          delete d.price;
        }
      }
    });
    expect(() => parseSearchPage(renamed)).toThrow(/NO_VALID_CARDS.*no USD price/);
  });

  it('skips a single broken card but keeps the rest', () => {
    const oneBroken = withPinia(search, (s) => {
      delete s.list.lists.items.items[0].component.advertisementCard.data.link;
      s.list.lists.items.items[0].component.advertisementCard.data.photos = [];
    });
    const r = parseSearchPageDetailed(oneBroken, { fetchedAt });
    expect(r.listings).toHaveLength(3);
    expect(r.skipped).toEqual([{ externalId: '40155329', reason: 'unrecognized link' }]);
  });

  it('ignores hidden cards', () => {
    const hidden = withPinia(search, (s) => {
      s.list.lists.items.items[0].isHide = true;
    });
    expect(parseSearchPage(hidden).map((l) => l.externalId)).not.toContain('40155329');
  });
});
