import { describe, expect, it } from 'vitest';
import {
  parseBodyType,
  FUELS,
  GEARBOXES,
  accidentFromBadges,
  dealerFromBadges,
  importedFromBadge,
  normalizeBadge,
  normalizePlate,
  normalizeVin,
  parseFuelEngine,
  parseGearbox,
  parseListingUrl,
  parseMileageKkm,
  parsePhotoSlug,
  parseRelativeTime,
  parseYear,
  sellerKeyFromUserId,
  sha256Hex,
} from './normalize';

describe('parseMileageKkm', () => {
  it.each([
    ['180 тис. км', 180],
    ['180 тис.км', 180],
    ['1 тис. км', 1],
    ['21 тис. км', 21],
    ['180 тис. км', 180],
    ['180 тыс. км', 180],
    ['Без пробігу', 0],
    ['500 км', 1],
    ['', null],
    ['Не вказано', null],
  ])('%s -> %s', (input, expected) => {
    expect(parseMileageKkm(input)).toBe(expected);
  });
});

describe('parseGearbox', () => {
  it.each([
    ['Ручна / Механіка', 'manual'],
    ['Ручная / Механика', 'manual'],
    ['Автомат', 'automatic'],
    ['Варіатор', 'cvt'],
    ['Робот', 'robot'],
    ['Типтронік', 'automatic'],
    ['Не вказано', null],
    ['', null],
    ['Щось нове', 'щось нове'],
  ])('%s -> %s', (input, expected) => {
    expect(parseGearbox(input)).toBe(expected);
  });
});

describe('parseFuelEngine', () => {
  it.each([
    ['Дизель, 1.5 л', 'diesel', 1.5],
    ['Бензин, 1.4 л', 'petrol', 1.4],
    ['Бензин, 2 л', 'petrol', 2],
    ['Газ/Бензин, 2.36 л', 'gas_petrol', 2.36],
    ['Газ / Бензин, 2 л', 'gas_petrol', 2],
    ['Газ пропан-бутан / Бензин, 1.5 л', 'gas_petrol', 1.5],
    ['Газ метан / Бензин, 1.6 л', 'gas_petrol', 1.6],
    ['Газ метан', 'gas', null],
    ['Бензин', 'petrol', null],
    ['Електро', 'electric', null],
    ['Гібрид (HEV), 2.5 л', 'hybrid', 2.5],
    ['Дизель, 1,9 л', 'diesel', 1.9],
  ])('%s -> %s %s', (input, fuel, engineL) => {
    expect(parseFuelEngine(input)).toEqual({ fuel, engineL });
  });

  it('handles null', () => {
    expect(parseFuelEngine(null)).toEqual({ fuel: null, engineL: null });
  });
});

describe('canonical values', () => {
  it('known site wordings map onto the shared GEARBOXES / FUELS values', () => {
    for (const g of ['Ручна / Механіка', 'Автомат', 'Типтронік', 'Робот', 'Варіатор'])
      expect(GEARBOXES).toContain(parseGearbox(g));
    for (const f of ['Бензин', 'Газ / Бензин', 'Газ пропан-бутан / Бензин', 'Дизель', 'Гібрид (PHEV)', 'Електро'])
      expect(FUELS).toContain(parseFuelEngine(f).fuel);
  });
});

describe('parseYear', () => {
  it('takes the trailing year of the title', () => {
    expect(parseYear('Ford Fiesta 2013')).toBe(2013);
    expect(parseYear('ВАЗ / Lada 2107 1988')).toBe(1988);
    expect(parseYear('ГАЗ 21 Волга 1965')).toBe(1965);
    expect(parseYear('Peugeot 2008')).toBe(2008); // model "2008" without a year is ambiguous; accepted risk
    expect(parseYear('Ford')).toBeNull();
  });
});

describe('parseListingUrl / parsePhotoSlug', () => {
  it('extracts latin make/model slugs and id', () => {
    expect(parseListingUrl('https://auto.ria.com/uk/auto_ford_fiesta_40155329.html')).toEqual({
      make: 'ford',
      model: 'fiesta',
      id: '40155329',
    });
    expect(parseListingUrl('https://auto.ria.com/uk/auto_vaz-lada_21099_40632201.html')).toEqual({
      make: 'vaz-lada',
      model: '21099',
      id: '40632201',
    });
    expect(parseListingUrl('https://auto.ria.com/uk/auto_volkswagen_cc-passat-cc_36763648.html')?.model).toBe(
      'cc-passat-cc',
    );
    expect(parseListingUrl('https://auto.ria.com/uk/newauto/auto-bmw-x5-123.html')).toBeNull();
    expect(parseListingUrl(null)).toBeNull();
  });

  it('falls back to the photo file name', () => {
    expect(parsePhotoSlug('https://cdn4.riastatic.com/photosnew/auto/photo/ford_fiesta__650291466fx.webp')).toEqual({
      make: 'ford',
      model: 'fiesta',
    });
  });
});

describe('normalizePlate / normalizeVin', () => {
  it('maps Cyrillic look-alikes and strips spaces', () => {
    expect(normalizePlate('АЕ 0132 СК')).toBe('AE0132CK'); // Cyrillic letters
    expect(normalizePlate('AE 0132 CK')).toBe('AE0132CK');
    expect(normalizePlate('ax 6387 io')).toBe('AX6387IO');
    expect(normalizePlate('—')).toBeNull();
  });

  it('accepts only full 17-char VINs', () => {
    expect(normalizeVin('1fmcu9gx2eua39113')).toBe('1FMCU9GX2EUA39113');
    expect(normalizeVin('WVWZZZ1KZ8W******')).toBeNull();
    expect(normalizeVin('')).toBeNull();
  });
});

describe('badges', () => {
  it('collapses the volatile TOP rank', () => {
    expect(normalizeBadge('ТОП 134')).toBe('ТОП');
    expect(normalizeBadge(' Торг ')).toBe('Торг');
  });

  it('derives dealer / accident / import hints', () => {
    expect(dealerFromBadges(['Перевірений дилер'])).toBe(true);
    expect(dealerFromBadges(['Власник авто', 'Торг'])).toBe(false);
    expect(dealerFromBadges(['Торг'])).toBeNull();
    expect(accidentFromBadges(['Був в ДТП'])).toBe(true);
    expect(accidentFromBadges(['Був у ДТП'])).toBe(true);
    expect(accidentFromBadges(['Торг'])).toBeNull();
    expect(importedFromBadge('Пригнано з США')).toBe('США');
    expect(importedFromBadge('Пригнан из США')).toBe('США');
    expect(importedFromBadge('Перша реєстрація')).toBeNull();
  });
});

describe('parseRelativeTime', () => {
  const now = new Date('2026-11-30T23:00:00.000Z');
  it.each([
    ['42 хвилини тому', '2026-11-30T22:18:00.000Z'],
    ['Годину тому', '2026-11-30T22:00:00.000Z'],
    ['2 години тому', '2026-11-30T21:00:00.000Z'],
    ['16 годин тому', '2026-11-30T07:00:00.000Z'],
    ['День тому', '2026-11-29T23:00:00.000Z'],
    ['9 днів тому', '2026-11-21T23:00:00.000Z'],
    ['22 дні тому', '2026-11-08T23:00:00.000Z'],
    ['Місяць тому', '2026-10-31T23:00:00.000Z'],
    ['5 минут назад', '2026-11-30T22:55:00.000Z'],
    ['сьогодні', null],
    ['', null],
  ])('%s -> %s', (input, expected) => {
    expect(parseRelativeTime(input, now)).toBe(expected);
  });
});

describe('sellerKeyFromUserId', () => {
  it('is a namespaced sha256, never the raw id', () => {
    const key = sellerKeyFromUserId('17012592');
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(key).toBe(sha256Hex('autoria:user:17012592'));
    expect(key).not.toContain('17012592');
    expect(sellerKeyFromUserId(17012592)).toBe(key);
  });

  it('rejects empty / non-numeric / zero ids', () => {
    expect(sellerKeyFromUserId('')).toBeNull();
    expect(sellerKeyFromUserId('undefined')).toBeNull();
    expect(sellerKeyFromUserId('0')).toBeNull();
    expect(sellerKeyFromUserId(null)).toBeNull();
  });
});

describe('parseBodyType', () => {
  it.each([
    ['Універсал Skoda Octavia 2016 в Хмельницькому', 'Skoda Octavia 2016', 'wagon'],
    ['Хетчбек Ford Fiesta 2013 в Києві', 'Ford Fiesta 2013', 'hatchback'],
    ['Позашляховик / Кросовер Jeep Compass 2016 в Києві', 'Jeep Compass 2016', 'suv'],
    ['Седан Honda Accord 2008 в Одесі', 'Honda Accord 2008', 'sedan'],
    ['Ліфтбек Skoda Octavia 2010 в Харкові', 'Skoda Octavia 2010', 'liftback'],
    ['Мінівен Renault Scenic 2009 в Харкові', 'Renault Scenic 2009', 'minivan'],
    ['Тарга Porsche 911 1990 в Києві', 'Porsche 911 1990', 'тарга'],
    ['Ford Fiesta 2013 в Києві', 'Ford Fiesta 2013', null],
    [null, 'Ford Fiesta 2013', null],
  ])('%s → %s', (alt, title, expected) => {
    expect(parseBodyType(alt, title)).toBe(expected);
  });
});
