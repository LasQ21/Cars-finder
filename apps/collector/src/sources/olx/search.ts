import { ListingSchema, type Listing } from '@cars/shared/contracts';
import { ParseError } from '../errors';
import { dig, isObject, str } from '../autoria/pinia';
import type { SourceSearchPage } from '../types';
import {
  conditionTags,
  humanName,
  isOtherModel,
  mapAccident,
  mapBodyType,
  mapEngineL,
  mapFuel,
  mapGearbox,
  mapImportedFrom,
  mapIsDealer,
  mapMileageKkm,
  mapPlate,
  mapVin,
  mapYear,
  normalizeMake,
  normalizeModel,
  olxSellerKey,
  paramText,
  paramValues,
  photoUrl,
  plainText,
  type OlxParam,
} from './normalize';
import { extractOlxState } from './state';
import { canonicalOlxUrl, isOlxListingUrl } from './url';

export interface OlxSearchParseOptions {
  /** Defaults to now. */
  fetchedAt?: Date;
}

export interface OlxSkippedAd {
  externalId: string | null;
  reason: string;
  /** true = deliberate policy skip (not cleared, non-USD, model "other"); false = data problem. */
  expected: boolean;
}

export interface OlxSearchPageResult extends SourceSearchPage {
  skipped: OlxSkippedAd[];
  /** Organic (non-promoted) listings: OLX mixes promoted ads into every page regardless of date. */
  catchUpBasis: Listing[];
  promotedCount: number;
}

/** Photos kept per listing. */
export const MAX_PHOTOS = 10;

/** Policy skip reasons (counted, not alarming). */
export const SKIP = {
  notCleared: 'not cleared through customs',
  nonUsd: 'price not in USD',
  noPrice: 'no price',
  otherModel: 'model "other" (cannot be priced)',
  otherMake: 'make "other" (cannot be priced)',
} as const;

/**
 * Parses a public OLX search page into normalized listings. Pure.
 *
 * Data comes from `window.__PRERENDERED_STATE__` (`listing.listing.ads`).
 * Throws `ParseError` when the state is missing, `ads` is not an array, or most
 * ads cannot be read at all; an honestly empty `ads` array returns `[]`.
 * Ads not cleared through customs, priced in another currency or with model
 * "Інша" are skipped (reported in `skipped` with `expected: true`).
 */
export function parseOlxSearchPage(html: string, opts: OlxSearchParseOptions = {}): Listing[] {
  return parseOlxSearchPageDetailed(html, opts).listings;
}

export function parseOlxSearchPageDetailed(html: string, opts: OlxSearchParseOptions = {}): OlxSearchPageResult {
  const state = extractOlxState(html);
  const ads = dig(state, 'listing', 'listing', 'ads');
  if (!Array.isArray(ads)) throw new ParseError('NO_ITEMS', 'listing.listing.ads is not an array');

  const fetchedAt = opts.fetchedAt ?? new Date();
  const categories = indexCategories(state.categories);
  const promotedIdx = new Set(
    (Array.isArray(dig(state, 'listing', 'listing', 'metaData', 'promoted'))
      ? (dig(state, 'listing', 'listing', 'metaData', 'promoted') as unknown[])
      : []
    ).filter((x): x is number => typeof x === 'number'),
  );

  const listings: Listing[] = [];
  const organic: Listing[] = [];
  const skipped: OlxSkippedAd[] = [];
  let promotedCount = 0;

  ads.forEach((ad, index) => {
    const promoted = (isObject(ad) && ad.isPromoted === true) || promotedIdx.has(index);
    if (promoted) promotedCount++;
    const r = adToListing(ad, { fetchedAt, categories, promoted });
    if ('reason' in r) {
      skipped.push(r);
      return;
    }
    listings.push(r);
    if (!promoted) organic.push(r);
  });

  const broken = skipped.filter((s) => !s.expected);
  if (ads.length > 0 && listings.length === 0 && broken.length > 0 && broken.length * 2 >= ads.length) {
    const reasons = [...new Set(broken.map((s) => s.reason))].join('; ');
    throw new ParseError('NO_VALID_CARDS', `${ads.length} ads, none valid (${reasons})`);
  }

  return { listings, cardCount: ads.length, skipped, catchUpBasis: organic, promotedCount };
}

export interface CategoryInfo {
  normalizedName: string;
  name: string | null;
}

/**
 * Index of every object with an `id` and a `normalizedName` anywhere inside
 * `state.categories`. The exact nesting is not known (and may change), so the
 * whole subtree is walked; the first object per id wins.
 */
export function indexCategories(root: unknown): Map<string, CategoryInfo> {
  const out = new Map<string, CategoryInfo>();
  let budget = 200_000; // nodes; guards against a pathological state
  const stack: Array<{ v: unknown; depth: number }> = [{ v: root, depth: 0 }];
  while (stack.length > 0 && budget-- > 0) {
    const { v, depth } = stack.pop()!;
    if (typeof v !== 'object' || v === null || depth > 20) continue;
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push({ v: v[i], depth: depth + 1 });
      continue;
    }
    const o = v as Record<string, unknown>;
    const id = o.id;
    const slug = str(o.normalizedName);
    if ((typeof id === 'number' || typeof id === 'string') && slug && !out.has(String(id))) {
      out.set(String(id), { normalizedName: slug, name: str(o.name) });
    }
    const vals = Object.values(o);
    for (let i = vals.length - 1; i >= 0; i--) stack.push({ v: vals[i], depth: depth + 1 });
  }
  return out;
}

interface AdContext {
  fetchedAt: Date;
  categories: Map<string, CategoryInfo>;
  promoted: boolean;
}

/** Normalizes one ad; returns a skip record when it cannot or must not be sent. */
export function adToListing(ad: unknown, ctx: AdContext): Listing | OlxSkippedAd {
  const bad = (externalId: string | null, reason: string): OlxSkippedAd => ({ externalId, reason, expected: false });
  const policy = (externalId: string | null, reason: string): OlxSkippedAd => ({ externalId, reason, expected: true });

  if (!isObject(ad)) return bad(null, 'ad is not an object');
  const rawId = ad.id;
  const externalId = typeof rawId === 'number' || typeof rawId === 'string' ? String(rawId).trim() : null;
  if (!externalId || !/^\d+$/.test(externalId)) return bad(null, 'bad id');

  const url = typeof ad.url === 'string' ? canonicalOlxUrl(ad.url) : null;
  if (!url || !isOlxListingUrl(url)) return bad(externalId, 'unrecognized url');

  const params = paramMap(ad.params);

  // Policy filters first (same as AUTO.RIA's customs_cleared=1 search filter).
  if (paramValues(params.get('cleared_customs'))[0] === 'no') return policy(externalId, SKIP.notCleared);

  const regular = dig(ad, 'price', 'regularPrice');
  const value = dig(regular, 'value');
  const currency = str(dig(regular, 'currencyCode'));
  if (!isObject(regular) || typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    return policy(externalId, SKIP.noPrice);
  if (currency !== 'USD') return policy(externalId, SKIP.nonUsd);
  const priceUsd = Math.round(value);
  if (priceUsd <= 0) return policy(externalId, SKIP.noPrice);

  const catId = dig(ad, 'category', 'id');
  const category =
    typeof catId === 'number' || typeof catId === 'string' ? ctx.categories.get(String(catId)) : undefined;
  if (!category) return bad(externalId, 'unknown category (make)');
  if (isOtherModel(category.normalizedName)) return policy(externalId, SKIP.otherMake);
  const make = normalizeMake(category.normalizedName);

  const modelParam = params.get('model');
  const modelSlug = paramValues(modelParam)[0];
  if (!modelSlug) return bad(externalId, 'no model');
  if (isOtherModel(modelSlug)) return policy(externalId, SKIP.otherModel);
  const model = normalizeModel(make, modelSlug);

  const year = mapYear(params.get('motor_year'));
  if (!year) return bad(externalId, 'no year');

  const saleTerms = paramValues(params.get('sale_terms'));
  const condition = paramValues(params.get('condition'));
  const exterior = paramValues(params.get('exterior_condition'))[0];

  const makeName = humanName(category.name) ?? make;
  const modelName = paramText(modelParam) ?? modelSlug;
  const title = `${makeName} ${modelName} ${year}`;

  const originalTitle = typeof ad.title === 'string' ? plainText(ad.title) : '';
  const body = typeof ad.description === 'string' ? plainText(ad.description) : '';
  const description = [originalTitle, ...conditionTags(condition, exterior), body].filter(Boolean).join('\n');

  const badges: string[] = [];
  if (ctx.promoted) badges.push('promoted');
  if (dig(regular, 'negotiable') === true) badges.push('Торг');
  if (saleTerms.includes('possible_exchange')) badges.push('обмін');

  const listing: Listing = {
    id: `olx:${externalId}`,
    source: 'olx',
    externalId,
    url,
    title,
    make,
    model,
    generation: null,
    year,
    mileageKkm: mapMileageKkm(params.get('motor_mileage_thou')),
    priceUsd,
    fuel: mapFuel(params.get('fuel_type')),
    engineL: mapEngineL(params.get('motor_engine_size_litre')),
    gearbox: mapGearbox(params.get('transmission_type')),
    bodyType: mapBodyType(params.get('car_body')),
    city: humanName(dig(ad, 'location', 'cityName')),
    // OLX region/city ids do not match AUTO.RIA's; the search is limited to Kharkiv oblast anyway.
    regionId: null,
    description,
    photos: photos(ad.photos),
    badges,
    sellerKey: olxSellerKey(dig(ad, 'user', 'id')),
    isDealer: mapIsDealer(ad.isBusiness, saleTerms),
    importedFrom: mapImportedFrom(params.get('car_from')),
    hasAccident: mapAccident(params.get('condition')),
    vin: mapVin(paramText(params.get('vin_number'))),
    plate: mapPlate(paramText(params.get('license_plate'))),
    publishedAt: isoOrNull(ad.createdTime),
    fetchedAt: ctx.fetchedAt.toISOString(),
  };

  const check = ListingSchema.safeParse(listing);
  if (!check.success) {
    const issue = check.error.issues[0];
    return bad(externalId, `schema: ${issue?.path.join('.')} ${issue?.message}`);
  }
  return check.data;
}

/** `ad.params[]` by key (first occurrence wins). */
function paramMap(raw: unknown): Map<string, OlxParam> {
  const out = new Map<string, OlxParam>();
  if (!Array.isArray(raw)) return out;
  for (const p of raw) {
    if (!isObject(p) || typeof p.key !== 'string' || out.has(p.key)) continue;
    out.set(p.key, p as unknown as OlxParam);
  }
  return out;
}

function photos(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const p of raw) {
    // Strings on the observed page; `{ link }` objects accepted just in case (UNCONFIRMED).
    const u = typeof p === 'string' ? p : str(dig(p, 'link')) ?? str(dig(p, 'url'));
    if (!u || !/^https:\/\//.test(u)) continue;
    const sized = photoUrl(u);
    if (!out.includes(sized)) out.push(sized);
    if (out.length >= MAX_PHOTOS) break;
  }
  return out;
}

function isoOrNull(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
