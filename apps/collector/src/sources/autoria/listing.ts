import type { Listing } from '@cars/shared/contracts';
import { ParseError } from './errors';
import {
  importedFromBadge,
  normalizePlate,
  normalizeVin,
  sellerKeyFromUserId,
} from './normalize';
import { dig, elementTexts, extractPinia, isObject, str } from './pinia';

/** Fields only the public listing page exposes. `null` = not shown / unknown. */
export interface ListingDetails {
  externalId: string | null;
  /** sha256 of the AUTO.RIA user id that owns the listing. */
  sellerKey: string | null;
  isDealer: boolean | null;
  importedFrom: string | null;
  hasAccident: boolean | null;
  vin: string | null;
  plate: string | null;
  /** Gallery photos (middle size), first one is the cover. */
  photos: string[];
  /** Raw badges under the description: "Пригнано з США", "Перша реєстрація", ... */
  badges: string[];
  /** "Оголошення створене 28.11.2026" -> "2026-11-28" (Kyiv calendar date). */
  createdDate: string | null;
}

const MAX_PHOTOS = 12;

/**
 * Parses a public AUTO.RIA listing page (`/uk/auto_<make>_<model>_<id>.html`).
 * Pure. Walks the server-rendered SDUI tree by template ids instead of fixed
 * paths, so moving blocks around the page does not break it.
 */
export function parseListingPage(html: string): ListingDetails {
  const state = extractPinia(html);
  const structures = dig(state, 'page', 'structures');
  if (!isObject(structures) || Object.keys(structures).length === 0) {
    throw new ParseError('NO_LISTING_DATA', 'page.structures is empty');
  }
  const [structKey, structure] = Object.entries(structures)[0]!;
  const nodes = indexById(dig(structure, 'templates'));
  const ld = dig(structure, 'ldJSON');

  // Seller: the phone button carries userId/companyId/isCompany in its action params.
  const phoneParams = firstParams(nodes, /^sellerInfoPhone\d*$/);
  const userId = str(dig(phoneParams, 'userId')) ?? str(dig(firstParams(nodes, /^sellerInfoUserRating/), 'ownerId'));
  const sellerKey = sellerKeyFromUserId(userId);

  let isDealer: boolean | null = null;
  if (phoneParams) {
    isDealer =
      dig(phoneParams, 'isCompany') === '1' ||
      nonEmpty(dig(phoneParams, 'companyId')) ||
      nonEmpty(dig(phoneParams, 'salonId'));
  } else {
    const segment = elementTexts(nodes.get('sellerInfoSegment')).join(' ');
    if (/компанія|компания|автосалон|дилер/i.test(segment)) isDealer = true;
    else if (/продавець|продавец/i.test(segment)) isDealer = false;
  }

  const badges = collectTexts(nodes.get('descBadges'));
  const importedFrom = badges.map(importedFromBadge).find((x): x is string => !!x) ?? null;

  let hasAccident: boolean | null = badges.some((b) => /^(був|был)\s+[ув]\s+дтп$/iu.test(b)) ? true : null;
  if (hasAccident === null) hasAccident = provenAccident(nodes);

  const vin =
    normalizeVin(str(dig(ld, 'vehicleIdentificationNumber'))) ??
    normalizeVin(elementTexts(nodes.get('badgesVin')).join(''));
  const plate = normalizePlate(elementTexts(nodes.get('badgesPlateNumber')).join(' '));

  const created = /(\d{2})\.(\d{2})\.(\d{4})/.exec(
    elementTexts(nodes.get('advertStatisticPublicationData')).join(' '),
  );

  const idFromPath = /auto_[^/]*?_(\d+)\.html/.exec(structKey)?.[1] ?? /_(\d+)\.html/.exec(str(dig(ld, 'url')) ?? '')?.[1];

  return {
    externalId: idFromPath ?? null,
    sellerKey,
    isDealer,
    importedFrom,
    hasAccident,
    vin,
    plate,
    photos: galleryPhotos(dig(structure, 'photoLdJSON', 'image')),
    badges,
    createdDate: created ? `${created[3]}-${created[2]}-${created[1]}` : null,
  };
}

/**
 * Overlays listing-page details onto a search-card listing. Details win where
 * they are known; card values stay as fallback.
 */
export function mergeDetails(listing: Listing, d: ListingDetails): Listing {
  return {
    ...listing,
    sellerKey: d.sellerKey ?? listing.sellerKey,
    isDealer: d.isDealer ?? listing.isDealer,
    importedFrom: d.importedFrom ?? listing.importedFrom,
    hasAccident: listing.hasAccident === true || d.hasAccident === true ? true : (d.hasAccident ?? listing.hasAccident),
    vin: d.vin ?? listing.vin,
    plate: d.plate ?? listing.plate,
    photos: d.photos.length > listing.photos.length ? d.photos : listing.photos,
    badges: [...new Set([...listing.badges, ...d.badges])],
  };
}

function nonEmpty(v: unknown): boolean {
  return typeof v === 'string' ? v.trim() !== '' && v !== 'undefined' && v !== '0' : typeof v === 'number' && v > 0;
}

/** First occurrence of every node with a string `id`. */
function indexById(root: unknown): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  const stack: unknown[] = [root];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    } else if (isObject(v)) {
      if (typeof v.id === 'string' && !map.has(v.id)) map.set(v.id, v);
      for (const x of Object.values(v)) if (x && typeof x === 'object') stack.push(x);
    }
  }
  return map;
}

function firstParams(nodes: Map<string, Record<string, unknown>>, idRe: RegExp): Record<string, unknown> | null {
  for (const [id, node] of nodes) {
    if (!idRe.test(id)) continue;
    const params = dig(node, 'actionData', 'params');
    if (isObject(params)) return params;
  }
  return null;
}

/** All Text contents in a subtree, in document order, de-duplicated. */
function collectTexts(root: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isObject(v)) {
      if (v.type === 'Text' && typeof v.content === 'string' && v.content.trim()) out.push(v.content.trim());
      for (const [k, x] of Object.entries(v)) if (k !== 'actionData' && x && typeof x === 'object') walk(x);
    }
  };
  walk(root);
  return [...new Set(out)];
}

/**
 * "ДТП та страхові випадки" block: pairs `verifyingsProvenDamageName{i}` with
 * `verifyingsProvenDamageText{i}0`. "Зафіксовано" -> true, "Не виявлено" -> false.
 */
function provenAccident(nodes: Map<string, Record<string, unknown>>): boolean | null {
  for (let i = 0; i < 10; i++) {
    const name = elementTexts(nodes.get(`verifyingsProvenDamageName${i}`)).join(' ');
    if (!name) break;
    if (!/^дтп$/i.test(name)) continue;
    const status = elementTexts(nodes.get(`verifyingsProvenDamageText${i}0`))[0] ?? '';
    if (/^зафіксовано|^зафиксировано/i.test(status)) return true;
    if (/не виявлено|не обнаружено|не зафіксовано|немає/i.test(status)) return false;
  }
  return null;
}

/** riastatic gallery photos normalized to the middle ("fx") size used by search cards. */
function galleryPhotos(images: unknown): string[] {
  if (!Array.isArray(images)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const img of images) {
    const u = str(dig(img, 'contentUrl')) ?? str(dig(img, 'image'));
    const m = u ? /^(https:\/\/cdn\d*\.riastatic\.com\/photosnew\/auto\/photo\/[a-z0-9_-]+__)(\d+)[a-z]*\.(webp|jpg)$/i.exec(u) : null;
    if (!m || seen.has(m[2]!)) continue;
    seen.add(m[2]!);
    out.push(`${m[1]}${m[2]}fx.${m[3]}`);
    if (out.length >= MAX_PHOTOS) break;
  }
  return out;
}
