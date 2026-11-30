import { TIMEZONE, type UserSettings } from '@cars/shared/contracts';

let kyivHourFormat: Intl.DateTimeFormat | undefined;

/** Hour of day (0..23) in Europe/Kyiv, DST-aware. */
export function kyivHour(now: Date): number {
  kyivHourFormat ??= new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const part = kyivHourFormat.formatToParts(now).find((p) => p.type === 'hour');
  // Some ICU builds render midnight as "24" even with h23; normalize.
  return Number(part?.value ?? 0) % 24;
}

/**
 * True when `now` falls into [from, to) in Kyiv local hours. Supports ranges
 * crossing midnight (23 -> 7). `null` or from === to means no quiet hours.
 */
export function isQuietHour(now: Date, quiet: UserSettings['quietHours']): boolean {
  if (!quiet || quiet.from === quiet.to) return false;
  const h = kyivHour(now);
  return quiet.from < quiet.to ? h >= quiet.from && h < quiet.to : h >= quiet.from || h < quiet.to;
}
