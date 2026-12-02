import { SearchParamsSchema, type SearchParams } from '@cars/shared/contracts';
import type { I18nKey } from '@cars/shared/i18n';
import type { SearchInput } from '../api/client';

/** Slider bounds. Extreme positions mean "no limit" and map to `undefined`. */
export const YEAR_MIN = 1995;
export const YEAR_MAX = new Date().getFullYear();
export const PRICE_MIN = 500;
/** The collector only fetches listings up to $12k (PRICE_TO_USD). */
export const PRICE_MAX = 12000;
export const PRICE_STEP = 250;
export const MILEAGE_MIN = 50;
export const MILEAGE_MAX = 400;
export const MILEAGE_STEP = 10;
export const PROFIT_MIN = 300;
export const PROFIT_MAX = 2500;
export const PROFIT_STEP = 50;

/** Form state: every slider always has a number. */
export interface SearchDraft {
  name: string;
  enabled: boolean;
  makes: { make: string; models: string[] }[];
  yearFrom: number;
  yearTo: number;
  priceFrom: number;
  priceTo: number;
  mileageTo: number;
  gearbox: string[];
  fuel: string[];
  minProfitUsd: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function draftFromSearch(s: SearchParams | null, defaultMinProfit: number): SearchDraft {
  return {
    name: s?.name ?? '',
    enabled: s?.enabled ?? true,
    makes: s?.makes.map((m) => ({ make: m.make, models: [...m.models] })) ?? [],
    yearFrom: s?.yearFrom ?? YEAR_MIN,
    yearTo: s?.yearTo ?? YEAR_MAX,
    priceFrom: clamp(s?.priceFrom ?? PRICE_MIN, PRICE_MIN, PRICE_MAX),
    priceTo: clamp(s?.priceTo ?? PRICE_MAX, PRICE_MIN, PRICE_MAX),
    mileageTo: s?.mileageToKkm ?? MILEAGE_MAX,
    gearbox: s?.gearbox ?? [],
    fuel: s?.fuel ?? [],
    minProfitUsd: s?.minProfitUsd ?? defaultMinProfit,
  };
}

export function inputFromDraft(d: SearchDraft, fallbackName: string): SearchInput {
  const input: SearchInput = {
    enabled: d.enabled,
    name: d.name.trim() || fallbackName.slice(0, 64),
    makes: d.makes,
    minProfitUsd: d.minProfitUsd,
  };
  if (d.yearFrom > YEAR_MIN) input.yearFrom = d.yearFrom;
  if (d.yearTo < YEAR_MAX) input.yearTo = d.yearTo;
  if (d.priceFrom > PRICE_MIN) input.priceFrom = d.priceFrom;
  if (d.priceTo < PRICE_MAX) input.priceTo = d.priceTo;
  if (d.mileageTo < MILEAGE_MAX) input.mileageToKkm = d.mileageTo;
  if (d.gearbox.length) input.gearbox = d.gearbox;
  if (d.fuel.length) input.fuel = d.fuel;
  return input;
}

/** Contract schema (minus server-owned fields) plus cross-field rules. */
const SearchInputSchema = SearchParamsSchema.omit({ id: true, ownerUserId: true }).superRefine(
  (v, ctx) => {
    if (v.yearFrom !== undefined && v.yearTo !== undefined && v.yearFrom > v.yearTo)
      ctx.addIssue({ code: 'custom', path: ['yearFrom'], message: 'app.searchForm.error.yearRange' });
    if (v.priceFrom !== undefined && v.priceTo !== undefined && v.priceFrom > v.priceTo)
      ctx.addIssue({ code: 'custom', path: ['priceFrom'], message: 'app.searchForm.error.priceRange' });
  },
);

export type SearchValidation =
  | { ok: true; value: SearchInput }
  | { ok: false; errors: I18nKey[] };

/** Validates with zod; error messages are i18n keys. */
export function validateSearch(input: SearchInput): SearchValidation {
  const res = SearchInputSchema.safeParse(input);
  if (res.success) return { ok: true, value: res.data };
  const errors = new Set<I18nKey>();
  for (const issue of res.error.issues) {
    if (issue.code === 'custom') errors.add(issue.message as I18nKey);
    else if (issue.path[0] === 'name') errors.add('app.searchForm.error.name');
    else errors.add('app.searchForm.error.invalid');
  }
  return { ok: false, errors: [...errors] };
}
