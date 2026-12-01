import { describe, expect, it } from 'vitest';
import {
  canonicalOlxUrl,
  isOlxListingUrl,
  isOlxSearchUrl,
  mapAccident,
  mapBodyType,
  mapEngineL,
  mapFuel,
  mapGearbox,
  mapImportedFrom,
  mapIsDealer,
  mapMileageKkm,
  mapPlate,
  mapVin,
  normalizeMake,
  normalizeModel,
  olxPageParam,
  olxSellerKey,
  photoUrl,
  plainText,
  type OlxParam,
} from './index';

const p = (normalizedValue: unknown, value?: string): OlxParam => ({ key: 'x', normalizedValue, value });

describe('OLX param mapping', () => {
  it('fuel codes and texts', () => {
    expect(mapFuel(p('542', 'Бензин'))).toBe('petrol');
    expect(mapFuel(p('543', 'Дизель'))).toBe('diesel');
    expect(mapFuel(p('gas', 'Газ / бензин'))).toBe('gas_petrol');
    expect(mapFuel(p('999', 'Газ'))).toBe('gas');
    expect(mapFuel(p('998', 'Гібрид'))).toBe('hybrid');
    expect(mapFuel(p('997', 'Електро'))).toBe('electric');
    expect(mapFuel(p('996', 'Водень'))).toBe('водень');
    expect(mapFuel(undefined)).toBeNull();
  });

  it('gearbox codes and texts', () => {
    expect(mapGearbox(p('545', 'Механічна'))).toBe('manual');
    expect(mapGearbox(p('546', 'Автоматична'))).toBe('automatic');
    expect(mapGearbox(p('547', 'Робот'))).toBe('robot');
    expect(mapGearbox(p('548', 'Варіатор'))).toBe('cvt');
    expect(mapGearbox(p('549', 'Типтронік'))).toBe('automatic');
    expect(mapGearbox(undefined)).toBeNull();
  });

  it('body types', () => {
    const cases: Array<[string, string | null]> = [
      ['sedan', 'sedan'],
      ['hatchback', 'hatchback'],
      ['estate-car', 'wagon'],
      ['liftback', 'liftback'],
      ['off-road-vehicle', 'suv'],
      ['minibus', 'minivan'],
      ['coupe', 'coupe'],
      ['pickup', 'pickup'],
      ['cabriolet', 'convertible'],
      ['convertible', 'convertible'],
      ['other', null],
      ['limousine', 'limousine'],
    ];
    for (const [code, want] of cases) expect(mapBodyType(p(code))).toBe(want);
  });

  it('mileage in thousands of km; 0 and ≥ 1000 are junk', () => {
    expect(mapMileageKkm(p('323'))).toBe(323);
    expect(mapMileageKkm(p('0'))).toBeNull();
    expect(mapMileageKkm(p('1000'))).toBeNull();
    expect(mapMileageKkm(p('abc'))).toBeNull();
  });

  it('engine volume', () => {
    expect(mapEngineL(p('2.45'))).toBe(2.45);
    expect(mapEngineL(p('1,9'))).toBe(1.9);
    expect(mapEngineL(p('0'))).toBeNull();
    expect(mapEngineL(p('2000'))).toBeNull();
  });

  it('import country, accident', () => {
    expect(mapImportedFrom(p('usa', 'США'))).toBe('США');
    expect(mapImportedFrom(p('germany', 'Німеччина'))).toBe('Німеччина');
    expect(mapImportedFrom(undefined)).toBeNull();
    expect(mapAccident(p(['fine_condition', 'after-an-accident']))).toBe(true);
    expect(mapAccident(p(['not-bit', 'garage-storage']))).toBe(false);
    expect(mapAccident(p(['garage-storage']))).toBeNull();
  });

  it('VIN must be a real 17-char VIN; phone-like junk -> null', () => {
    expect(mapVin('KNEJC524585831515')).toBe('KNEJC524585831515');
    expect(mapVin('66544444')).toBeNull();
    expect(mapVin('380963392446')).toBeNull();
    expect(mapVin('KNEJC52458583151O')).toBeNull(); // letter O is not allowed
  });

  it('plates normalized like AUTO.RIA; digits-only (phone) -> null', () => {
    expect(mapPlate('AX5004AM')).toBe('AX5004AM');
    expect(mapPlate('КХ7417АВ')).toBe('KX7417AB');
    expect(mapPlate('KDL 896')).toBe('KDL896');
    expect(mapPlate('0963392446')).toBeNull();
    expect(mapPlate('380963392446')).toBeNull();
    expect(mapPlate(null)).toBeNull();
  });

  it('dealer: business flag or dealer-only sale terms', () => {
    expect(mapIsDealer(true, [])).toBe(true);
    expect(mapIsDealer(false, ['regular_sale', 'possible_exchange'])).toBe(false);
    for (const t of ['credit', 'installments', 'leasing', 'trade_in']) expect(mapIsDealer(false, [t])).toBe(true);
    expect(mapIsDealer(undefined, [])).toBeNull();
  });

  it('seller key hashes and never echoes the id', () => {
    const k = olxSellerKey(123456);
    expect(k).toMatch(/^[a-f0-9]{64}$/);
    expect(olxSellerKey('123456')).toBe(k);
    expect(k).not.toContain('123456');
    expect(olxSellerKey(null)).toBeNull();
    expect(olxSellerKey('')).toBeNull();
  });

  it('make / model aliases', () => {
    expect(normalizeMake('vaz')).toBe('vaz-lada');
    expect(normalizeMake('Volkswagen')).toBe('volkswagen');
    expect(normalizeModel('daewoo', 'lanos-sens')).toBe('lanos');
    expect(normalizeModel('volkswagen', 'passat-cc')).toBe('passat-cc');
  });

  it('photo size and plain text', () => {
    expect(photoUrl('https://ireland.apollo.olxcdn.com:443/v1/files/abc-UA/image;s=2000x2667')).toBe(
      'https://ireland.apollo.olxcdn.com:443/v1/files/abc-UA/image;s=1000x750',
    );
    expect(photoUrl('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
    expect(plainText('a<br />b &quot;c&quot;<p>d</p>')).toBe('a\nb "c"d');
  });
});

describe('OLX URLs', () => {
  it('page mapping: 0-based -> 1-based, first page without param', () => {
    expect(olxPageParam(0)).toBeNull();
    expect(olxPageParam(1)).toBe(2);
    expect(() => olxPageParam(-1)).toThrow();
  });

  it('isOlxListingUrl accepts only public listing pages', () => {
    expect(isOlxListingUrl('https://www.olx.ua/d/uk/obyavlenie/prodam-avto-v-horoshomu-stan-ID11nkvM.html')).toBe(true);
    expect(isOlxListingUrl('https://www.olx.ua/d/obyavlenie/prodam-avto-ID11nkvM.html')).toBe(true);
    expect(isOlxListingUrl('http://www.olx.ua/d/uk/obyavlenie/x-ID11nkvM.html')).toBe(false);
    expect(isOlxListingUrl('https://www.olx.ua/api/v1/offers/936469624')).toBe(false);
    expect(isOlxListingUrl('https://www.olx.ua/d/uk/obyavlenie/x-ID11nkvM.html?reason=x')).toBe(false);
    expect(isOlxListingUrl('https://evil.example/d/uk/obyavlenie/x-ID11nkvM.html')).toBe(false);
    expect(isOlxListingUrl('https://www.olx.ua.evil.example/d/uk/obyavlenie/x-ID11nkvM.html')).toBe(false);
  });

  it('canonical URL drops tracking params', () => {
    expect(canonicalOlxUrl('https://www.olx.ua/d/uk/obyavlenie/x-ID11nkvM.html?reason=extended_search#a')).toBe(
      'https://www.olx.ua/d/uk/obyavlenie/x-ID11nkvM.html',
    );
  });

  it('isOlxSearchUrl accepts passenger-car searches only', () => {
    expect(isOlxSearchUrl('https://www.olx.ua/uk/transport/legkovye-avtomobili/kha/?currency=USD')).toBe(true);
    expect(isOlxSearchUrl('https://www.olx.ua/api/v1/offers/?category_id=108')).toBe(false);
  });
});
