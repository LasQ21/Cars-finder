import { describe, expect, it } from 'vitest';
import { isQuietHour, kyivHour } from './quiet';

const NIGHT = { from: 23, to: 7 };
const at = (iso: string) => new Date(iso);

describe('kyivHour', () => {
  it('uses UTC+3 in summer and UTC+2 in winter', () => {
    expect(kyivHour(at('2025-07-15T20:00:00Z'))).toBe(23);
    expect(kyivHour(at('2025-01-15T21:00:00Z'))).toBe(23);
    expect(kyivHour(at('2025-07-15T21:00:00Z'))).toBe(0);
    expect(kyivHour(at('2025-01-15T22:00:00Z'))).toBe(0);
  });
});

describe('isQuietHour 23 -> 7 (Europe/Kyiv)', () => {
  // [description, UTC instant, expected] — summer is UTC+3 (EEST), winter UTC+2 (EET).
  const cases: Array<[string, string, boolean]> = [
    ['summer 22:59', '2025-07-15T19:59:00Z', false],
    ['summer 23:00', '2025-07-15T20:00:00Z', true],
    ['summer 03:00', '2025-07-16T00:00:00Z', true],
    ['summer 06:59', '2025-07-16T03:59:00Z', true],
    ['summer 07:00', '2025-07-16T04:00:00Z', false],
    ['winter 22:59', '2025-01-15T20:59:00Z', false],
    ['winter 23:00', '2025-01-15T21:00:00Z', true],
    ['winter 00:30', '2025-01-15T22:30:00Z', true],
    ['winter 06:59', '2025-01-16T04:59:00Z', true],
    ['winter 07:00', '2025-01-16T05:00:00Z', false],
    ['winter 12:00', '2025-01-16T10:00:00Z', false],
    // DST switch night 2025-03-30: 03:00 EET -> 04:00 EEST at 01:00 UTC.
    ['spring-forward 02:59 EET', '2025-03-30T00:59:00Z', true],
    ['spring-forward 04:00 EEST', '2025-03-30T01:00:00Z', true],
    ['spring-forward 07:00 EEST', '2025-03-30T04:00:00Z', false],
    // DST end 2025-10-26: 04:00 EEST -> 03:00 EET at 01:00 UTC.
    ['fall-back 06:59 EET', '2025-10-26T04:59:00Z', true],
    ['fall-back 07:00 EET', '2025-10-26T05:00:00Z', false],
  ];
  it.each(cases)('%s', (_name, iso, expected) => {
    expect(isQuietHour(at(iso), NIGHT)).toBe(expected);
  });
});

describe('isQuietHour other ranges', () => {
  it('null or empty range means never quiet', () => {
    expect(isQuietHour(at('2025-07-15T20:00:00Z'), null)).toBe(false);
    expect(isQuietHour(at('2025-07-15T20:00:00Z'), { from: 23, to: 23 })).toBe(false);
  });
  it('same-day range 13 -> 15', () => {
    const r = { from: 13, to: 15 };
    expect(isQuietHour(at('2025-07-15T09:59:00Z'), r)).toBe(false); // 12:59
    expect(isQuietHour(at('2025-07-15T10:00:00Z'), r)).toBe(true); // 13:00
    expect(isQuietHour(at('2025-07-15T11:59:00Z'), r)).toBe(true); // 14:59
    expect(isQuietHour(at('2025-07-15T12:00:00Z'), r)).toBe(false); // 15:00
  });
  it('range starting at midnight 0 -> 6', () => {
    const r = { from: 0, to: 6 };
    expect(isQuietHour(at('2025-01-15T22:00:00Z'), r)).toBe(true); // 00:00
    expect(isQuietHour(at('2025-01-15T21:59:00Z'), r)).toBe(false); // 23:59
  });
});
