import { dictionaries, formatUsd, type I18nKey } from '@cars/shared/i18n';
import type { Listing } from '@cars/shared/contracts';
import type { TFn } from '../i18n/I18nProvider';
import { makeLabel, modelLabel } from './catalog';

/** "$4 300" */
export function usd(amount: number): string {
  return `$${formatUsd(amount)}`;
}

/** "+$900" / "−$200" (true minus sign for readability). */
export function signedUsd(amount: number): string {
  return amount < 0 ? `−$${formatUsd(-amount)}` : `+$${formatUsd(amount)}`;
}

export function carName(listing: Pick<Listing, 'make' | 'model'>): string {
  return `${makeLabel(listing.make)} ${modelLabel(listing.make, listing.model)}`;
}

export function relativeTime(t: TFn, iso: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return t('app.time.justNow');
  if (minutes < 60) return t('app.time.minutes', { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('app.time.hours', { n: hours });
  return t('app.time.days', { n: Math.floor(hours / 24) });
}

/** Translates normalized values; raw site strings (unknown keys) are shown as-is. */
function known(prefix: 'app.gearbox' | 'app.fuel', value: string, t: TFn): string {
  const key = `${prefix}.${value}`;
  return isI18nKey(key) ? t(key) : value;
}

function isI18nKey(key: string): key is I18nKey {
  return Object.prototype.hasOwnProperty.call(dictionaries.ru, key);
}

export function gearboxLabel(t: TFn, value: string): string {
  return known('app.gearbox', value, t);
}

export function fuelLabel(t: TFn, value: string): string {
  return known('app.fuel', value, t);
}

/** "168 тыс. км · Бензин 1.4 л · Механика" */
export function specLine(t: TFn, l: Listing): string {
  const parts: string[] = [];
  if (l.mileageKkm !== null) parts.push(t('app.mileage', { value: l.mileageKkm }));
  const engine = [l.fuel ? fuelLabel(t, l.fuel) : null, l.engineL ? t('app.engine', { value: l.engineL }) : null]
    .filter(Boolean)
    .join(' ');
  if (engine) parts.push(engine);
  if (l.gearbox) parts.push(gearboxLabel(t, l.gearbox));
  return parts.join(' · ');
}
