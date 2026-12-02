import type { CatalogResponse } from '@cars/shared/contracts';

/**
 * Makes/models offered as chips in the search form. Keys are normalized like
 * Listing.make / Listing.model (lower-case latin); labels are brand names and
 * therefore not translated.
 */
export interface CatalogMake {
  key: string;
  label: string;
  models: { key: string; label: string }[];
}

function make(key: string, label: string, models: [string, string][]): CatalogMake {
  return { key, label, models: models.map(([k, l]) => ({ key: k, label: l })) };
}

export const CATALOG: CatalogMake[] = [
  make('hyundai', 'Hyundai', [
    ['accent', 'Accent'],
    ['matrix', 'Matrix'],
    ['getz', 'Getz'],
    ['elantra', 'Elantra'],
  ]),
  make('chevrolet', 'Chevrolet', [
    ['aveo', 'Aveo'],
    ['lacetti', 'Lacetti'],
    ['lanos', 'Lanos'],
  ]),
  make('daewoo', 'Daewoo', [
    ['lanos', 'Lanos'],
    ['sens', 'Sens'],
    ['nexia', 'Nexia'],
    ['matiz', 'Matiz'],
  ]),
  make('toyota', 'Toyota', [
    ['matrix', 'Matrix'],
    ['corolla', 'Corolla'],
    ['yaris', 'Yaris'],
    ['camry', 'Camry'],
  ]),
  make('kia', 'Kia', [
    ['rio', 'Rio'],
    ['cerato', 'Cerato'],
    ['ceed', 'Ceed'],
  ]),
  make('skoda', 'Skoda', [
    ['octavia', 'Octavia'],
    ['fabia', 'Fabia'],
  ]),
  make('volkswagen', 'Volkswagen', [
    ['golf', 'Golf'],
    ['passat', 'Passat'],
    ['polo', 'Polo'],
  ]),
  make('renault', 'Renault', [
    ['logan', 'Logan'],
    ['megane', 'Megane'],
  ]),
  make('mitsubishi', 'Mitsubishi', [['lancer', 'Lancer']]),
  make('nissan', 'Nissan', [
    ['almera', 'Almera'],
    ['note', 'Note'],
  ]),
  make('ford', 'Ford', [['focus', 'Focus']]),
  make('opel', 'Opel', [
    ['astra', 'Astra'],
    ['vectra', 'Vectra'],
  ]),
];

/** Brand spellings that a slug cannot be turned into mechanically. */
const MAKE_LABELS: Readonly<Record<string, string>> = {
  bmw: 'BMW',
  'mercedes-benz': 'Mercedes-Benz',
  'vaz-lada': 'ВАЗ / Lada',
  zaz: 'ЗАЗ',
  gaz: 'ГАЗ',
  uaz: 'УАЗ',
  'moskvich-azlk': 'Москвич / АЗЛК',
  bogdan: 'Богдан',
  mini: 'MINI',
  byd: 'BYD',
  mg: 'MG',
  gmc: 'GMC',
  seat: 'SEAT',
  ssangyong: 'SsangYong',
  jac: 'JAC',
  faw: 'FAW',
  baic: 'BAIC',
};

const isShort = (t: string) => t.length <= 2 || /^\d+$/.test(t);

/** "passat-b5" -> "Passat B5", "cx-5" -> "CX-5", "3-series" -> "3 Series". */
export function slugLabel(slug: string): string {
  const parts = slug.split('-').filter(Boolean);
  let out = '';
  parts.forEach((t, i) => {
    const word = /\d/.test(t) || t.length <= 2 ? t.toUpperCase() : t[0]!.toUpperCase() + t.slice(1);
    if (i > 0) out += isShort(parts[i - 1]!) && isShort(t) ? '-' : ' ';
    out += word;
  });
  return out || slug;
}

export function makeLabel(makeKey: string): string {
  return CATALOG.find((m) => m.key === makeKey)?.label ?? MAKE_LABELS[makeKey] ?? slugLabel(makeKey);
}

export function modelLabel(makeKey: string, modelKey: string): string {
  const m = CATALOG.find((c) => c.key === makeKey)?.models.find((x) => x.key === modelKey);
  return m?.label ?? slugLabel(modelKey);
}

/** Makes shown before "All makes" is tapped. */
export const POPULAR_MAKES = 16;
/** Models of one make shown before "More" is tapped. */
export const MODELS_SHOWN = 12;

export interface FormMake {
  key: string;
  label: string;
  models: string[];
}

export interface FormCatalog {
  /** Hand-picked makes first, then the most listed ones, then selected leftovers. */
  popular: FormMake[];
  /** Every known make, alphabetically. */
  all: FormMake[];
}

/**
 * Merges the hand-picked CATALOG with the makes/models the bot has actually seen
 * (GET /api/catalog). Models: hand-picked first (a family key such as "passat"
 * also matches every generation), then the most listed. Whatever an existing
 * search has selected is always kept, so old searches never lose their chips.
 */
export function buildFormCatalog(
  server: CatalogResponse,
  selected: readonly { make: string; models: readonly string[] }[] = [],
): FormCatalog {
  const models = new Map<string, string[]>();
  const add = (make: string, list: readonly string[]) => {
    const cur = models.get(make) ?? [];
    for (const m of list) if (!cur.includes(m)) cur.push(m);
    models.set(make, cur);
  };
  for (const c of CATALOG) add(c.key, c.models.map((m) => m.key));
  for (const s of server) add(s.make, s.models.map((m) => m.model));
  for (const s of selected) add(s.make, s.models);

  const toMake = (key: string): FormMake => ({ key, label: makeLabel(key), models: models.get(key) ?? [] });
  const popularKeys = CATALOG.map((c) => c.key);
  for (const s of server) {
    if (popularKeys.length >= POPULAR_MAKES) break;
    if (!popularKeys.includes(s.make)) popularKeys.push(s.make);
  }
  for (const s of selected) if (!popularKeys.includes(s.make)) popularKeys.push(s.make);

  return {
    popular: popularKeys.map(toMake),
    all: [...models.keys()].map(toMake).sort((a, b) => a.label.localeCompare(b.label)),
  };
}

/** Normalized gearbox / fuel values used in SearchParams. */
export { FUELS, GEARBOXES } from '@cars/shared/contracts';
