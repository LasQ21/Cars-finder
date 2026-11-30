import type { Lang } from '../contracts/settings';
import { ru, type I18nKey } from './ru';
import { uk } from './uk';

export type { I18nKey };
export const dictionaries: Record<Lang, Record<I18nKey, string>> = { ru, uk };

/** Translate a key and substitute `{name}` placeholders. Falls back to ru. */
export function t(lang: Lang, key: I18nKey, vars: Record<string, string | number> = {}): string {
  const template = dictionaries[lang][key] ?? ru[key];
  return template.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in vars ? String(vars[name]) : m,
  );
}

/** Format whole dollars as "5 900" (thin grouping used in UA/RU). */
export function formatUsd(amount: number): string {
  return Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
