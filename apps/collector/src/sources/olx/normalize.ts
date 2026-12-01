import type { BodyType } from '@cars/shared/contracts';
import { normalizePlate, normalizeVin, parseFuelEngine, parseGearbox, sha256Hex } from '../autoria/normalize';

/**
 * Pure helpers that map OLX ad params (`{ key, name, value, normalizedValue }`)
 * to the shared `Listing` vocabulary (GEARBOXES / FUELS / BODY_TYPES).
 * Codes were observed on the public Kharkiv search page on 2026-12-01
 * (see olx-probe); anything else falls back to the Ukrainian `value` text.
 */

/** One entry of `ad.params`. `normalizedValue` may be an array (multi-select params). */
export interface OlxParam {
  key: string;
  name?: string;
  value?: unknown;
  normalizedValue?: unknown;
}

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * OLX make slugs (category `normalizedName`) that differ from AUTO.RIA slugs.
 * Market prices are computed over both sources by (make, model), so the slugs
 * must match. Most OLX make/model slugs already equal AUTO.RIA's
 * (volkswagen, skoda, toyota, 3-series, camry, cx-5, sorento, ...).
 * Only `vaz` is confirmed; the rest are UNCONFIRMED best guesses.
 */
export const OLX_MAKE_ALIASES: Readonly<Record<string, string>> = {
  vaz: 'vaz-lada',
  lada: 'vaz-lada',
  moskvich: 'moskvich-azlk', // UNCONFIRMED
};

/**
 * OLX model slugs that differ from AUTO.RIA, keyed `<auto.ria make>/<olx model>`.
 * Known mismatches that cannot be mapped without a generation (left as is):
 * Volkswagen `passat-sedan` / `passat-variant` (AUTO.RIA splits Passat by
 * generation: passat-b5, passat-b6, ...).
 */
export const OLX_MODEL_ALIASES: Readonly<Record<string, string>> = {
  'daewoo/lanos-sens': 'lanos', // OLX "Lanos (Sens)"
  'zaz/lanos-sens': 'lanos', // UNCONFIRMED
  'volvo/v40-kombi': 'v40', // UNCONFIRMED
};

/** OLX category slug -> AUTO.RIA make slug. */
export function normalizeMake(olxSlug: string): string {
  const s = olxSlug.trim().toLowerCase();
  return OLX_MAKE_ALIASES[s] ?? s;
}

/** OLX model slug -> AUTO.RIA model slug (needs the already-normalized make). */
export function normalizeModel(make: string, olxModel: string): string {
  const m = olxModel.trim().toLowerCase();
  return OLX_MODEL_ALIASES[`${make}/${m}`] ?? m;
}

/** OLX's "Інша" / "Other" model: such ads cannot be priced against a market. */
export function isOtherModel(slug: string): boolean {
  return /^(drugie|drugaya|other|inshi|insha|inne)$/.test(slug.trim().toLowerCase());
}

/** First scalar of `normalizedValue` (or the whole list for multi-select). */
export function paramValues(p: OlxParam | undefined): string[] {
  if (!p) return [];
  const v = p.normalizedValue;
  const list = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  return list.map((x) => String(x).trim()).filter(Boolean);
}

export function paramText(p: OlxParam | undefined): string | null {
  if (!p || p.value === undefined || p.value === null) return null;
  const t = collapse(Array.isArray(p.value) ? p.value.join(', ') : String(p.value));
  return t || null;
}

/** `fuel_type`: 542 petrol, 543 diesel, gas = "Газ / бензин"; others by Ukrainian text. */
export function mapFuel(p: OlxParam | undefined): string | null {
  const code = paramValues(p)[0];
  if (code === '542') return 'petrol';
  if (code === '543') return 'diesel';
  if (code === 'gas') return 'gas_petrol';
  const text = paramText(p);
  if (text) return parseFuelEngine(text).fuel;
  return code ? code.toLowerCase() : null;
}

/** `transmission_type`: 545 manual, 546 automatic; Робот / Варіатор / Типтронік by text. */
export function mapGearbox(p: OlxParam | undefined): string | null {
  const code = paramValues(p)[0];
  if (code === '545') return 'manual';
  if (code === '546') return 'automatic';
  const text = paramText(p);
  if (text) return parseGearbox(text);
  return code ? code.toLowerCase() : null;
}

const BODY_CODES: Readonly<Record<string, BodyType | null>> = {
  sedan: 'sedan',
  hatchback: 'hatchback',
  'estate-car': 'wagon',
  liftback: 'liftback',
  'off-road-vehicle': 'suv',
  minibus: 'minivan',
  coupe: 'coupe',
  pickup: 'pickup',
  cabriolet: 'convertible',
  convertible: 'convertible',
  other: null,
};

/** `car_body` slug -> BODY_TYPES value; unknown slugs pass through lower-cased. */
export function mapBodyType(p: OlxParam | undefined): string | null {
  const code = paramValues(p)[0]?.toLowerCase();
  if (!code) return null;
  if (code in BODY_CODES) return BODY_CODES[code] ?? null;
  return code; // already a BODY_TYPES value (e.g. "van") or an unknown slug kept raw
}

/** `motor_mileage_thou` (thousands of km). 0 and ≥ 1000 are junk -> null. */
export function mapMileageKkm(p: OlxParam | undefined): number | null {
  const raw = paramValues(p)[0];
  if (!raw) return null;
  const n = Number(raw.replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  const k = Math.round(n);
  return k > 0 && k < 1000 ? k : null;
}

export function mapYear(p: OlxParam | undefined): number | null {
  const n = Number(paramValues(p)[0]);
  return Number.isInteger(n) && n >= 1950 && n <= 2100 ? n : null;
}

/** `motor_engine_size_litre`: "2.5" -> 2.5. */
export function mapEngineL(p: OlxParam | undefined): number | null {
  const raw = paramValues(p)[0];
  if (!raw) return null;
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 10 ? Math.round(n * 100) / 100 : null;
}

/** `car_from`: usa -> "США" (what the text filter recognises); other countries keep the site's name. */
export function mapImportedFrom(p: OlxParam | undefined): string | null {
  const code = paramValues(p)[0]?.toLowerCase();
  if (!code) return null;
  if (code === 'usa') return 'США';
  return paramText(p) ?? code;
}

/** `condition`: after-an-accident -> true, not-bit -> false, otherwise unknown. */
export function mapAccident(p: OlxParam | undefined): boolean | null {
  const v = paramValues(p);
  if (v.includes('after-an-accident')) return true;
  if (v.includes('not-bit')) return false;
  return null;
}

/** `vin_number`: a valid 17-char VIN or null (junk like phone numbers is common). */
export function mapVin(text: string | null): string | null {
  return normalizeVin(text);
}

/** `license_plate`: normalized like AUTO.RIA; digits-only junk (often a phone number) -> null. */
export function mapPlate(text: string | null): string | null {
  const plate = normalizePlate(text);
  if (!plate || !/[A-Z]/.test(plate)) return null;
  return plate;
}

/** sale_terms that mean the seller is a business (credit / installments / leasing / trade-in). */
export const DEALER_SALE_TERMS: readonly string[] = ['credit', 'installments', 'leasing', 'trade_in'];

export function mapIsDealer(isBusiness: unknown, saleTerms: readonly string[]): boolean | null {
  if (isBusiness === true || saleTerms.some((t) => DEALER_SALE_TERMS.includes(t))) return true;
  if (isBusiness === false) return false;
  return null;
}

/** sha256 of the namespaced OLX user id; the raw id is never stored, sent or logged. */
export function olxSellerKey(userId: unknown): string | null {
  if (typeof userId !== 'number' && typeof userId !== 'string') return null;
  const id = String(userId).trim();
  if (!id || id === '0') return null;
  return sha256Hex(`olx:user:${id}`);
}

/** Photo URL with the size segment set to 1000x750: `.../image;s=2000x2667` -> `.../image;s=1000x750`. */
export function photoUrl(url: string): string {
  return /;s=\d+x\d+/.test(url) ? url.replace(/;s=\d+x\d+/, ';s=1000x750') : url;
}

/**
 * Service lines appended to the description so the existing text filters
 * (`textVerdict` in @cars/core) react to OLX's structured condition params
 * without a contract change. Wording is chosen to hit existing keywords:
 *  - needs_engine_repair    -> "не на ходу" (severe_problem: hide)
 *  - needs_body_repair      -> "потребує ремонту" (possible_repair: flag)
 *  - major_fixes_needed     -> "потрібен ремонт" (possible_repair: flag)
 *  - minor_fixes_needed     -> "дрібний ремонт" (possible_repair: flag)
 */
export function conditionTags(condition: readonly string[], exterior: string | undefined): string[] {
  const out: string[] = [];
  if (condition.includes('needs_engine_repair')) out.push('Потребує ремонту двигуна, не на ходу.');
  if (condition.includes('needs_body_repair')) out.push('Кузов: потребує ремонту.');
  if (exterior === 'major_fixes_needed') out.push('Кузов: потрібне відновлення, потрібен ремонт.');
  if (exterior === 'minor_fixes_needed') out.push('Кузов: дрібний ремонт.');
  return out;
}

/** OLX descriptions may carry `<br />` and HTML entities; turn them into plain text. */
export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** "VOLKSWAGEN" -> as is; empty -> null. Display name for titles. */
export function humanName(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? collapse(v) : null;
}
