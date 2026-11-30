import { describe, expect, it } from 'vitest';
import { ListingSchema } from '@cars/shared/contracts';
import { fixture, withPinia } from '../../testing/fixtures';
import { mergeDetails, parseListingPage } from './listing';
import { sha256Hex } from './normalize';
import { parseSearchPage } from './search';

const privateSeller = fixture('autoria-listing.html');
const dealer = fixture('autoria-listing-dealer.html');

describe('parseListingPage (private seller, US import)', () => {
  const d = parseListingPage(privateSeller);

  it('extracts seller key as sha256 of the public user id', () => {
    expect(d.sellerKey).toBe(sha256Hex('autoria:user:17012592'));
    expect(d.isDealer).toBe(false);
  });

  it('extracts import country, accident, VIN, plate, created date', () => {
    expect(d).toMatchObject({
      externalId: '39831697',
      importedFrom: 'США',
      hasAccident: true,
      vin: '1FMCU9GX2EUA39113',
      plate: 'AX6387IO',
      createdDate: '2026-12-01',
    });
    expect(d.badges).toContain('Пригнано з США');
  });

  it('collects gallery photos in middle size without duplicates', () => {
    expect(d.photos.length).toBe(5);
    expect(d.photos[0]).toBe('https://cdn0.riastatic.com/photosnew/auto/photo/ford_escape__641338221fx.webp');
    expect(d.photos.every((p) => /__\d+fx\.webp$/.test(p))).toBe(true);
  });

  it('never exposes the masked phone or the raw seller id', () => {
    const json = JSON.stringify(d);
    expect(json).not.toContain('17012592');
    expect(json).not.toContain('XXX');
  });

  it('accident from the "ДТП та страхові випадки" block when the badge is absent', () => {
    const noBadge = withPinia(privateSeller, (s) => {
      const key = Object.keys(s.page.structures)[0]!;
      const walk = (v: any): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') {
          if (v.id === 'descBadges') v.templates = v.templates.filter((t: any) => t.id !== 'descBadges0');
          Object.values(v).forEach(walk);
        }
      };
      walk(s.page.structures[key].templates);
    });
    const r = parseListingPage(noBadge);
    expect(r.badges).not.toContain('Був у ДТП');
    expect(r.hasAccident).toBe(true); // "Зафіксовано"
  });
});

describe('parseListingPage (dealer)', () => {
  const d = parseListingPage(dealer);

  it('detects a company seller', () => {
    expect(d.isDealer).toBe(true);
    expect(d.sellerKey).toBe(sha256Hex('autoria:user:424258'));
  });

  it('no import badge -> null, accident check "Не виявлено" -> false', () => {
    expect(d.importedFrom).toBeNull();
    expect(d.hasAccident).toBe(false);
    expect(d.vin).toBe('VF3LJAHXWFS152359');
    expect(d.plate).toBeNull();
  });
});

describe('parseListingPage: structure checks', () => {
  it('throws ParseError without state', () => {
    expect(() => parseListingPage('<html></html>')).toThrow(/NO_STATE/);
  });

  it('throws ParseError without page structures', () => {
    const html = withPinia(dealer, (s) => {
      s.page.structures = {};
    });
    expect(() => parseListingPage(html)).toThrow(/NO_LISTING_DATA/);
  });

  it('returns nulls (not errors) when optional blocks are missing', () => {
    const html = withPinia(dealer, (s) => {
      const key = Object.keys(s.page.structures)[0]!;
      s.page.structures[key] = { templates: [] };
    });
    expect(parseListingPage(html)).toEqual({
      externalId: '40739346',
      sellerKey: null,
      isDealer: null,
      importedFrom: null,
      hasAccident: null,
      vin: null,
      plate: null,
      photos: [],
      badges: [],
      createdDate: null,
    });
  });
});

describe('mergeDetails', () => {
  it('overlays listing-page details onto the search card', () => {
    const card = parseSearchPage(fixture('autoria-search.html'), {
      fetchedAt: new Date('2026-11-30T23:00:00Z'),
    }).find((l) => l.externalId === '40739346')!;
    const merged = mergeDetails(card, parseListingPage(dealer));
    expect(merged.isDealer).toBe(true);
    expect(merged.sellerKey).toMatch(/^[a-f0-9]{64}$/);
    expect(merged.vin).toBe('VF3LJAHXWFS152359');
    expect(merged.hasAccident).toBe(false);
    expect(merged.photos.length).toBe(5);
    expect(merged.badges).toEqual(expect.arrayContaining(['Перевірений дилер', 'Трейд-ін']));
    expect(merged.priceUsd).toBe(card.priceUsd);
    expect(ListingSchema.safeParse(merged).success).toBe(true);
  });

  it('a card accident badge is never downgraded by the page', () => {
    const card = parseSearchPage(fixture('autoria-search.html')).find((l) => l.externalId === '40646900')!;
    expect(card.hasAccident).toBe(true);
    expect(mergeDetails(card, parseListingPage(dealer)).hasAccident).toBe(true);
  });
});
