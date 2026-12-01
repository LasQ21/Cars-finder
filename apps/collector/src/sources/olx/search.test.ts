import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { textVerdict } from '@cars/core';
import { BODY_TYPES, FUELS, GEARBOXES, IngestBatchSchema, ListingSchema, type Listing } from '@cars/shared/contracts';
import { ParseError } from '../errors';
import { fixture } from '../../testing/fixtures';
import { buildBatches } from '../../sender';
import { createOlxSource, parseOlxSearchPage, parseOlxSearchPageDetailed, SKIP } from './index';

const FETCHED = new Date('2026-12-01T10:30:00.000Z');
const HTML = fixture('olx-search.html');
const STATE_RE = /(window\.__PRERENDERED_STATE__ = )("(?:[^"\\]|\\.)*")/;

/** Rewrites the embedded state of the fixture (double JSON encoding, as on the site). */
function withState(mutate: (state: any) => void, html = HTML): string {
  const m = STATE_RE.exec(html)!;
  const state = JSON.parse(JSON.parse(m[2]!));
  mutate(state);
  return html.replace(STATE_RE, (_all, pre: string) => pre + JSON.stringify(JSON.stringify(state)));
}

const parse = (html = HTML) => parseOlxSearchPage(html, { fetchedAt: FETCHED });
const byId = (ls: Listing[], id: number) => ls.find((l) => l.externalId === String(id))!;
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

describe('parseOlxSearchPage: fixture', () => {
  const r = parseOlxSearchPageDetailed(HTML, { fetchedAt: FETCHED });

  it('reads every ad, skips not-cleared and model "other", all listings valid', () => {
    expect(r.cardCount).toBe(6);
    expect(r.listings.map((l) => l.id)).toEqual(['olx:900000001', 'olx:900000002', 'olx:900000003', 'olx:900000006']);
    expect(r.skipped).toEqual([
      { externalId: '900000004', reason: SKIP.notCleared, expected: true },
      { externalId: '900000005', reason: SKIP.otherModel, expected: true },
    ]);
    for (const l of r.listings) expect(ListingSchema.safeParse(l).success).toBe(true);
  });

  it('maps a full ad', () => {
    const l = byId(r.listings, 900000001);
    expect(l).toMatchObject({
      id: 'olx:900000001',
      source: 'olx',
      externalId: '900000001',
      url: 'https://www.olx.ua/d/uk/obyavlenie/prodam-avto-v-horoshomu-stan-IDevu4g1.html',
      title: 'Volkswagen Passat CC 2008',
      make: 'volkswagen',
      model: 'passat-cc',
      generation: null,
      year: 2008,
      mileageKkm: 323,
      priceUsd: 3500,
      fuel: 'petrol',
      engineL: 2,
      gearbox: 'manual',
      bodyType: 'sedan',
      city: 'Харків',
      regionId: null,
      isDealer: false,
      importedFrom: 'Литва',
      hasAccident: false,
      vin: 'WVWZZZ3CZ8E123456',
      plate: 'AX5004AM',
      publishedAt: '2026-09-30T18:37:05.000Z',
      fetchedAt: FETCHED.toISOString(),
    });
    // Original (often meaningless) OLX title goes first in the description.
    expect(l.description.split('\n')[0]).toBe('Продам авто в хорошому стані');
    expect(l.description).toContain('з документами повний порядок');
  });

  it('keeps at most 10 photos, resized to 1000x750', () => {
    const l = byId(r.listings, 900000001);
    expect(l.photos).toHaveLength(10);
    for (const p of l.photos) expect(p).toMatch(/\/image;s=1000x750$/);
  });

  it('badges: promoted, Торг, обмін', () => {
    expect(byId(r.listings, 900000001).badges).toEqual(['promoted']);
    expect(byId(r.listings, 900000002).badges).toEqual(['Торг', 'обмін']);
    expect(byId(r.listings, 900000003).badges).toEqual([]);
  });

  it('promoted ads are excluded from the catch-up basis', () => {
    expect(r.promotedCount).toBe(1);
    expect(r.catchUpBasis.map((l) => l.externalId)).toEqual(['900000002', '900000003', '900000006']);
  });

  it('metaData.promoted index marks an ad as promoted even without isPromoted', () => {
    const html = withState((s) => {
      s.listing.listing.ads[2].isPromoted = false;
      s.listing.listing.metaData.promoted = [2];
      s.listing.listing.ads[0].isPromoted = false;
    });
    const res = parseOlxSearchPageDetailed(html, { fetchedAt: FETCHED });
    expect(byId(res.listings, 900000003).badges).toContain('promoted');
    expect(byId(res.listings, 900000001).badges).not.toContain('promoted');
  });

  it('Lanos (Sens): aliases, gas fuel, junk mileage / VIN / plate, USA import, accident', () => {
    const l = byId(r.listings, 900000002);
    expect(l).toMatchObject({
      make: 'daewoo',
      model: 'lanos',
      title: 'Daewoo Lanos (Sens) 2006',
      fuel: 'gas_petrol',
      mileageKkm: null, // "1 000 тис.км." is junk
      vin: null, // phone-like
      plate: null, // digits only
      importedFrom: 'США',
      hasAccident: true,
      city: 'Чугуїв',
    });
    // HTML line breaks and entities become plain text.
    expect(l.description).toBe('Daewoo Lanos 2006 газ/бензин\nМашина на ходу.\nЄ торг & обмін.\n\nПригнана давно.');
  });

  it('business seller / credit terms -> dealer; diesel, automatic, SUV', () => {
    const l = byId(r.listings, 900000003);
    expect(l).toMatchObject({ isDealer: true, fuel: 'diesel', gearbox: 'automatic', bodyType: 'suv', engineL: 2.5 });
  });

  it('sale_terms alone make a private seller a dealer', () => {
    const html = withState((s) => {
      const ad = s.listing.listing.ads[2];
      ad.isBusiness = false;
      ad.params.find((p: any) => p.key === 'sale_terms').normalizedValue = ['regular_sale', 'trade_in'];
    });
    expect(byId(parse(html), 900000003).isDealer).toBe(true);
  });

  it('VAZ -> vaz-lada, unknown codes by Ukrainian text, mileage 0 -> null, wagon', () => {
    const l = byId(r.listings, 900000006);
    expect(l).toMatchObject({
      make: 'vaz-lada',
      model: '2101',
      title: 'ВАЗ 2101 1983',
      fuel: 'hybrid',
      gearbox: 'robot',
      bodyType: 'wagon',
      mileageKkm: null,
      engineL: 1.2,
    });
  });

  it('sellerKey is sha256 of the namespaced user id; the raw id is not in the listing', () => {
    expect(byId(r.listings, 900000001).sellerKey).toBe(sha('olx:user:11110001'));
    expect(byId(r.listings, 900000002).sellerKey).toBe(sha('olx:user:11110002')); // string id
    const json = JSON.stringify(r.listings);
    for (const raw of ['11110001', '11110002', '11110003', '11110006']) expect(json).not.toContain(raw);
  });

  it('sellerKey is null without a user id', () => {
    const html = withState((s) => {
      delete s.listing.listing.ads[0].user;
    });
    expect(byId(parse(html), 900000001).sellerKey).toBeNull();
  });

  it('emits only shared gearbox / fuel / body vocabularies for known codes', () => {
    for (const l of r.listings) {
      expect(GEARBOXES as readonly (string | null)[]).toContain(l.gearbox);
      expect(FUELS as readonly (string | null)[]).toContain(l.fuel);
      expect(BODY_TYPES as readonly (string | null | undefined)[]).toContain(l.bodyType);
    }
  });

  it('fits into a valid IngestBatch with source olx', () => {
    const items = r.listings.map((listing) => ({ listing, textVerdict: textVerdict(listing) }));
    const [batch] = buildBatches(items, { pagesFetched: 1, httpErrors: 0, parsedCards: items.length }, {
      collectorId: 'home-1',
      source: 'olx',
      sentAt: FETCHED.toISOString(),
    });
    expect(IngestBatchSchema.safeParse(batch).success).toBe(true);
    expect(batch!.source).toBe('olx');
  });
});

describe('parseOlxSearchPage: condition tags for text filters', () => {
  const ls = parse();

  it('needs_engine_repair -> severe_problem (hide); body repair -> possible_repair (flag)', () => {
    const l = byId(ls, 900000006);
    expect(l.description).toContain('Потребує ремонту двигуна, не на ходу.');
    expect(l.description).toContain('Кузов: потребує ремонту.');
    expect(l.description).toContain('Кузов: потрібне відновлення, потрібен ремонт.');
    const v = textVerdict(l);
    expect(v.hide).toBe(true);
    expect(v.hideReasons).toContain('severe_problem');
    expect(v.flags).toContain('possible_repair');
  });

  it('body repair alone only flags', () => {
    const html = withState((s) => {
      const ad = s.listing.listing.ads[5];
      ad.title = 'Продаю';
      ad.params.find((p: any) => p.key === 'condition').normalizedValue = ['needs_body_repair'];
      ad.params.find((p: any) => p.key === 'exterior_condition').normalizedValue = 'minor_scratches';
    });
    const v = textVerdict(byId(parse(html), 900000006));
    expect(v.hide).toBe(false);
    expect(v.flags).toContain('possible_repair');
  });

  it('exterior major_fixes_needed alone only flags', () => {
    const html = withState((s) => {
      const ad = s.listing.listing.ads[5];
      ad.title = 'Продаю';
      ad.params.find((p: any) => p.key === 'condition').normalizedValue = ['garage-storage'];
    });
    const l = byId(parse(html), 900000006);
    const v = textVerdict(l);
    expect(v.hide).toBe(false);
    expect(v.flags).toContain('possible_repair');
  });

  it('clean ad gets no condition tags; USA import and dealer hide via fields', () => {
    expect(textVerdict(byId(ls, 900000001)).hide).toBe(false);
    expect(textVerdict(byId(ls, 900000002)).hideReasons).toContain('us_import');
    expect(textVerdict(byId(ls, 900000003)).hideReasons).toContain('dealer');
    // "обмін" is only a badge: badges never trigger reseller_words.
    const exchangeOnly = { ...byId(ls, 900000002), importedFrom: null, description: '', title: 'Daewoo Lanos 2006' };
    expect(textVerdict(exchangeOnly).hideReasons).not.toContain('reseller_words');
  });
});

describe('parseOlxSearchPage: policy skips', () => {
  it('skips non-USD prices', () => {
    const html = withState((s) => {
      s.listing.listing.ads[0].price.regularPrice.currencyCode = 'UAH';
    });
    const r = parseOlxSearchPageDetailed(html, { fetchedAt: FETCHED });
    expect(r.listings.map((l) => l.externalId)).not.toContain('900000001');
    expect(r.skipped).toContainEqual({ externalId: '900000001', reason: SKIP.nonUsd, expected: true });
  });

  it('skips ads without a price (exchange / free)', () => {
    const html = withState((s) => {
      s.listing.listing.ads[0].price = { budget: false, free: false, exchange: true, displayValue: 'Обмін' };
    });
    expect(parseOlxSearchPageDetailed(html).skipped).toContainEqual({
      externalId: '900000001',
      reason: SKIP.noPrice,
      expected: true,
    });
  });

  it('rounds a fractional USD price', () => {
    const html = withState((s) => {
      s.listing.listing.ads[0].price.regularPrice.value = 8060.21;
    });
    expect(byId(parse(html), 900000001).priceUsd).toBe(8060);
  });
});

describe('parseOlxSearchPage: categories lookup', () => {
  it('finds the make category at any nesting (arrays of children)', () => {
    const html = withState((s) => {
      const flat = Object.values(s.categories.list) as any[];
      s.categories = {
        tree: [{ id: 1532, normalizedName: 'transport', children: [{ id: 108, normalizedName: 'legkovye-avtomobili', children: flat.filter((c) => c.id !== 108) }] }],
      };
    });
    const ls = parse(html);
    expect(ls.map((l) => l.make)).toEqual(['volkswagen', 'daewoo', 'kia', 'vaz-lada']);
  });

  it('accepts string category ids', () => {
    const html = withState((s) => {
      s.categories = { byId: Object.fromEntries(Object.entries(s.categories.list).map(([k, v]: any) => [k, { ...v, id: String(v.id) }])) };
    });
    expect(parse(html)).toHaveLength(4);
  });

  it('an unknown category is a data problem, not a silent skip', () => {
    const html = withState((s) => {
      delete s.categories.list['1109'];
    });
    const r = parseOlxSearchPageDetailed(html);
    expect(r.skipped).toContainEqual({ externalId: '900000001', reason: 'unknown category (make)', expected: false });
  });
});

describe('parseOlxSearchPage: structure changes fail loudly', () => {
  it('no state script -> NO_STATE', () => {
    const html = HTML.replace('window.__PRERENDERED_STATE__', 'window.__SOMETHING_ELSE__');
    expect(() => parse(html)).toThrow(ParseError);
    try {
      parse(html);
    } catch (e) {
      expect((e as ParseError).code).toBe('NO_STATE');
    }
  });

  it('broken JSON -> BAD_STATE_JSON', () => {
    const html = HTML.replace(STATE_RE, (_a, pre: string) => `${pre}"{not json"`);
    expect(() => parse(html)).toThrow(/BAD_STATE_JSON/);
  });

  it('ads not an array -> NO_ITEMS', () => {
    const html = withState((s) => {
      s.listing.listing.ads = { items: [] };
    });
    expect(() => parse(html)).toThrow(/NO_ITEMS/);
    const moved = withState((s) => {
      s.listing = { results: s.listing.listing };
    });
    expect(() => parse(moved)).toThrow(/NO_ITEMS/);
  });

  it('every ad unreadable -> NO_VALID_CARDS', () => {
    const html = withState((s) => {
      for (const ad of s.listing.listing.ads) delete ad.params;
    });
    expect(() => parse(html)).toThrow(/NO_VALID_CARDS/);
  });

  it('honestly empty ads -> []', () => {
    const html = withState((s) => {
      s.listing.listing.ads = [];
      s.listing.listing.metaData.promoted = [];
    });
    expect(parse(html)).toEqual([]);
  });

  it('also accepts a plain object literal state', () => {
    const m = STATE_RE.exec(HTML)!;
    const html = HTML.replace(STATE_RE, (_a, pre: string) => pre + (JSON.parse(m[2]!) as string));
    expect(parse(html)).toHaveLength(4);
  });
});

describe('createOlxSource', () => {
  const src = createOlxSource({ priceToUsd: 12000 });

  it('is a card-only source', () => {
    expect(src.id).toBe('olx');
    expect(src.needsDetails).toBe(false);
    expect(() => src.parseListingPage('')).toThrow();
  });

  it('parseSearchPage returns the catch-up basis', () => {
    const r = src.parseSearchPage(HTML, FETCHED);
    expect(r.listings).toHaveLength(4);
    expect(r.catchUpBasis).toHaveLength(3);
  });

  it('searchUrl maps our 0-based page to OLX 1-based pages', () => {
    expect(src.searchUrl(0)).toBe(
      'https://www.olx.ua/uk/transport/legkovye-avtomobili/kha/?currency=USD&search%5Border%5D=created_at:desc&search%5Bfilter_float_price:to%5D=12000',
    );
    expect(src.searchUrl(1)).toMatch(/&page=2$/);
    expect(src.searchUrl(4)).toMatch(/&page=5$/);
  });

  it('uses a user-supplied search URL, swapping only the page', () => {
    const custom = createOlxSource({
      priceToUsd: 12000,
      searchUrl: 'https://www.olx.ua/uk/transport/legkovye-avtomobili/kha/?currency=USD&search%5Border%5D=created_at%3Adesc&page=7',
    });
    expect(new URL(custom.searchUrl(0)).searchParams.has('page')).toBe(false);
    expect(new URL(custom.searchUrl(2)).searchParams.get('page')).toBe('3');
    expect(new URL(custom.searchUrl(2)).searchParams.get('search[order]')).toBe('created_at:desc');
  });
});
