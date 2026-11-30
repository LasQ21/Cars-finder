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

function capitalize(s: string): string {
  return s.length ? s[0]!.toUpperCase() + s.slice(1) : s;
}

export function makeLabel(makeKey: string): string {
  return CATALOG.find((m) => m.key === makeKey)?.label ?? capitalize(makeKey);
}

export function modelLabel(makeKey: string, modelKey: string): string {
  const m = CATALOG.find((c) => c.key === makeKey)?.models.find((x) => x.key === modelKey);
  return m?.label ?? capitalize(modelKey);
}

/** Normalized gearbox / fuel values used in SearchParams (see report: contract request). */
export const GEARBOXES = ['manual', 'automatic', 'robot', 'cvt'] as const;
export const FUELS = ['petrol', 'gas_petrol', 'diesel', 'hybrid', 'electric'] as const;
