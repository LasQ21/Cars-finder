import { createHash } from 'node:crypto';

/**
 * Pure normalization helpers for AUTO.RIA card/listing strings.
 * Input strings are what the Ukrainian site (`/uk/`) shows; Russian variants
 * are accepted too in case the language prefix changes.
 */

/**
 * Canonical gearbox / fuel values shared with search filters and the Mini App.
 * Unrecognized site wording is passed through lower-cased.
 */
export { FUELS, GEARBOXES } from '@cars/shared/contracts';

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/** "180 тис. км" -> 180, "Без пробігу" -> 0, "500 км" -> 1 (rounded), else null. */
export function parseMileageKkm(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = collapse(text).toLowerCase();
  if (/без пробіг|без пробег/.test(t)) return 0;
  const thousands = /^(\d[\d ]*(?:[.,]\d+)?) ?тис\.? ?км/.exec(t) ?? /^(\d[\d ]*(?:[.,]\d+)?) ?тыс\.? ?км/.exec(t);
  if (thousands?.[1]) return Math.round(Number(thousands[1].replace(/ /g, '').replace(',', '.')));
  const km = /^(\d[\d ]*) ?км/.exec(t);
  if (km?.[1]) return Math.round(Number(km[1].replace(/ /g, '')) / 1000);
  return null;
}

/** "Ручна / Механіка" -> manual, "Автомат" -> automatic, "Не вказано" -> null. */
export function parseGearbox(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = collapse(text).toLowerCase();
  if (!t || /^не (вказано|указано)$/.test(t)) return null;
  if (/механік|механик|ручна|ручная/.test(t)) return 'manual';
  if (/типтронік|типтроник/.test(t)) return 'automatic';
  if (/робот/.test(t)) return 'robot';
  if (/варіатор|вариатор/.test(t)) return 'cvt';
  if (/автомат/.test(t)) return 'automatic';
  return t;
}

/** "Дизель, 1.5 л" -> { fuel: 'diesel', engineL: 1.5 }; "Бензин" -> { 'petrol', null }. */
export function parseFuelEngine(text: string | null | undefined): {
  fuel: string | null;
  engineL: number | null;
} {
  if (!text) return { fuel: null, engineL: null };
  const t = collapse(text);
  const comma = t.indexOf(',');
  const fuelPart = (comma >= 0 ? t.slice(0, comma) : t).trim().toLowerCase();
  const rest = comma >= 0 ? t.slice(comma + 1) : '';
  const vol = /(\d+(?:[.,]\d+)?) ?л(?![а-яіїєґ])/iu.exec(rest);
  const engineL = vol?.[1] ? Number(vol[1].replace(',', '.')) : null;
  return { fuel: normalizeFuel(fuelPart), engineL: engineL && engineL > 0 ? engineL : null };
}

function normalizeFuel(t: string): string | null {
  if (!t || /^не (вказано|указано)$/.test(t)) return null;
  const hasPetrol = /бензин/.test(t);
  const hasGas = /газ|пропан|метан/.test(t);
  if (/електро|электро/.test(t)) return 'electric';
  if (/гібрид|гибрид/.test(t)) return 'hybrid';
  if (/дизель/.test(t)) return 'diesel';
  if (hasGas && hasPetrol) return 'gas_petrol'; // "Газ/Бензин", "Газ пропан-бутан / Бензин", "Газ метан / Бензин"
  if (hasPetrol) return 'petrol';
  if (hasGas) return 'gas'; // "Газ", "Газ метан", "Газ пропан-бутан"
  return t;
}

/** Trailing model year of a card title: "Ford Fiesta 2013" -> 2013. */
export function parseYear(title: string | null | undefined): number | null {
  if (!title) return null;
  const m = /(?:^|\s)(19[5-9]\d|20\d\d)\s*$/.exec(title);
  return m?.[1] ? Number(m[1]) : null;
}

/**
 * Latin make/model slugs and the numeric id from a listing URL:
 * `https://auto.ria.com/uk/auto_vaz-lada_21099_40632201.html`
 * -> { make: 'vaz-lada', model: '21099', id: '40632201' }.
 */
export function parseListingUrl(url: string | null | undefined): {
  make: string;
  model: string;
  id: string;
} | null {
  if (!url) return null;
  const m = /\/auto_([a-z0-9][a-z0-9_-]*?)_(\d+)\.html(?:[?#].*)?$/i.exec(url);
  if (!m?.[1] || !m[2]) return null;
  const parts = m[1].toLowerCase().split('_').filter(Boolean);
  if (parts.length < 2) return null;
  const [make, ...model] = parts;
  return { make: make!, model: model.join('_'), id: m[2] };
}

/** Make/model slugs from a photo URL: `.../photo/ford_fiesta__650291466fx.webp`. */
export function parsePhotoSlug(url: string | null | undefined): { make: string; model: string } | null {
  if (!url) return null;
  const m = /\/photo\/([a-z0-9-]+)_([a-z0-9-]+)__\d+[a-z]*\.\w+$/i.exec(url);
  return m?.[1] && m[2] ? { make: m[1].toLowerCase(), model: m[2].toLowerCase() } : null;
}

const CYR_TO_LAT: Record<string, string> = {
  А: 'A', В: 'B', Е: 'E', І: 'I', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X',
  У: 'Y', Ї: 'I', Ё: 'E',
};

/**
 * Plate in a comparable form: upper-case, Cyrillic look-alikes mapped to
 * Latin, no spaces. "АЕ 0132 СК" (Cyrillic) and "AE 0132 CK" -> "AE0132CK".
 */
export function normalizePlate(text: string | null | undefined): string | null {
  if (!text) return null;
  const up = text.toUpperCase();
  let out = '';
  for (const ch of up) out += CYR_TO_LAT[ch] ?? ch;
  out = out.replace(/[^A-Z0-9]/g, '');
  return out.length >= 4 && out.length <= 10 && /\d/.test(out) ? out : null;
}

/** 17-char VIN (no I/O/Q), upper-cased; masked or partial VINs -> null. */
export function normalizeVin(text: string | null | undefined): string | null {
  if (!text) return null;
  const v = text.trim().toUpperCase();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(v) ? v : null;
}

/** "ТОП 134" -> "ТОП" (the rank changes every minute and is noise). */
export function normalizeBadge(text: string): string {
  const t = collapse(text);
  return /^ТОП\s*\d+$/i.test(t) ? 'ТОП' : t;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const UNITS: Array<[RegExp, number]> = [
  [/^(хвилин|минут)/u, MINUTE],
  [/^(годин|час)/u, HOUR],
  [/^(день|дні|днів|дня|дней)/u, DAY],
  [/^(тиж|недел)/u, 7 * DAY],
  [/^(місяц|месяц)/u, 30 * DAY],
  [/^(рік|роки|років|год|года|лет)/u, 365 * DAY],
];

/**
 * Relative card time ("42 хвилини тому", "Годину тому", "9 днів тому") to an
 * approximate ISO timestamp. Precision degrades with age (a month = 30 days).
 */
export function parseRelativeTime(text: string | null | undefined, now: Date): string | null {
  if (!text) return null;
  const t = collapse(text).toLowerCase();
  if (/^(щойно|тільки що|только что)/u.test(t)) return now.toISOString();
  const m = /^(\d+)?\s*([а-яіїєґ]+)\s+(тому|назад)$/u.exec(t);
  if (!m?.[2]) return null;
  const n = m[1] ? Number(m[1]) : 1;
  const unit = UNITS.find(([re]) => re.test(m[2]!));
  if (!unit) return null;
  return new Date(now.getTime() - n * unit[1]).toISOString();
}

/**
 * Seller key: sha256 of a namespaced stable AUTO.RIA user id.
 * The raw id never leaves the collector.
 */
export function sellerKeyFromUserId(userId: string | number | null | undefined): string | null {
  if (userId === null || userId === undefined) return null;
  const id = String(userId).trim();
  if (!/^\d+$/.test(id) || id === '0') return null;
  return sha256Hex(`autoria:user:${id}`);
}

/** sha256 hex for any value that must not be stored in plain text (e.g. a phone). */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Dealer hint from card badges: "Перевірений дилер" -> true, "Власник авто" -> false. */
export function dealerFromBadges(badges: readonly string[]): boolean | null {
  if (badges.some((b) => /дилер|автосалон/i.test(b))) return true;
  if (badges.some((b) => /^власник авто$|^владелец авто$/i.test(b))) return false;
  return null;
}

/** "Був в ДТП" / "Був у ДТП" / "Был в ДТП" -> true; absence is unknown (null). */
export function accidentFromBadges(badges: readonly string[]): boolean | null {
  return badges.some((b) => /^(був|был)\s+[ув]\s+дтп$/iu.test(collapse(b))) ? true : null;
}

/** "Пригнано з США" -> "США"; "Пригнан из Германии" -> "Германии". */
export function importedFromBadge(badge: string): string | null {
  const m = /^пригнан[оаи]?\s+(?:з|із|зі|из)\s+(.+)$/iu.exec(collapse(badge));
  return m?.[1] ? m[1].trim() : null;
}

const BODY_WORDS: Array<[RegExp, string]> = [
  [/позашлях|внедорож|кросовер|кроссовер/, 'suv'],
  [/універсал|универсал/, 'wagon'],
  [/ліфтбек|лифтбек/, 'liftback'],
  [/хетчбек|хэтчбек|хечбек/, 'hatchback'],
  [/седан/, 'sedan'],
  [/мінівен|минивэн|минивен|мікровен|микровэн/, 'minivan'],
  [/купе/, 'coupe'],
  [/кабріолет|кабриолет|родстер/, 'convertible'],
  [/пікап|пикап/, 'pickup'],
  [/фургон|вантажопас|грузопас/, 'van'],
];

/**
 * Body type from the photo alt text, which starts with it: "<Body> <Title> в <City>".
 * Returns a BODY_TYPES value, the raw lower-cased prefix if unknown, or null.
 */
export function parseBodyType(alt: string | null | undefined, title: string): string | null {
  if (!alt) return null;
  const idx = title ? alt.indexOf(title) : -1;
  const prefix = (idx > 0 ? alt.slice(0, idx) : '').trim().toLowerCase();
  if (!prefix) return null;
  for (const [re, body] of BODY_WORDS) if (re.test(prefix)) return body;
  return prefix;
}
