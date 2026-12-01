import { ListingSchema, type Listing } from '@cars/shared/contracts';
import { ParseError } from './errors';
import {
  accidentFromBadges,
  dealerFromBadges,
  normalizeBadge,
  normalizePlate,
  parseFuelEngine,
  parseGearbox,
  parseListingUrl,
  parseMileageKkm,
  parsePhotoSlug,
  parseRelativeTime,
  parseYear,
  parseBodyType,
} from './normalize';
import { dig, elementTexts, extractPinia, isObject, str } from './pinia';

export interface SearchParseOptions {
  /** Defaults to now. */
  fetchedAt?: Date;
  /**
   * Region the search was filtered by (AUTO.RIA state id, Kharkiv oblast = 7).
   * Cards themselves only carry a city name.
   */
  regionId?: number | null;
}

export interface SkippedCard {
  externalId: string | null;
  reason: string;
}

export interface SearchPageResult {
  listings: Listing[];
  /** Card templates seen at the top level of the result list (ads/promo blocks excluded). */
  cardCount: number;
  skipped: SkippedCard[];
  /** 0-based page index reported by the page, if present. */
  page: number | null;
  totalPages: number | null;
  totalCount: number | null;
}

const CARD_TEMPLATE = 'AdvertisementCardTemplate';

/**
 * Parses an AUTO.RIA public search page into normalized listings.
 * Pure. Throws `ParseError` when the embedded state is missing or no card can
 * be normalized; an honestly empty result list returns `[]`.
 *
 * Only top-level cards are taken: nested blocks such as "Пропозиція дня"
 * (promoted cards that ignore the filters) and ad rows are skipped.
 */
export function parseSearchPage(html: string, opts: SearchParseOptions = {}): Listing[] {
  return parseSearchPageDetailed(html, opts).listings;
}

export function parseSearchPageDetailed(html: string, opts: SearchParseOptions = {}): SearchPageResult {
  const state = extractPinia(html);
  const block = dig(state, 'list', 'lists', 'items');
  const items = dig(block, 'items');
  if (!Array.isArray(items)) throw new ParseError('NO_ITEMS', 'list.lists.items.items is not an array');

  const fetchedAt = opts.fetchedAt ?? new Date();
  const listings: Listing[] = [];
  const skipped: SkippedCard[] = [];
  let cardCount = 0;

  for (const item of items) {
    if (!isObject(item) || item.type !== CARD_TEMPLATE || item.isHide === true) continue;
    cardCount++;
    const data = dig(item, 'component', 'advertisementCard', 'data');
    const result = cardToListing(data, fetchedAt, opts.regionId ?? null);
    if (typeof result === 'string') {
      skipped.push({ externalId: idOf(data), reason: result });
    } else {
      listings.push(result);
    }
  }

  if (cardCount > 0 && listings.length === 0) {
    const reasons = [...new Set(skipped.map((s) => s.reason))].join('; ');
    throw new ParseError('NO_VALID_CARDS', `${cardCount} cards, none valid (${reasons})`);
  }

  const searchData = dig(state, 'searchPage', 'searchResultData');
  return {
    listings,
    cardCount,
    skipped,
    page: num(dig(block, 'page')),
    totalPages: num(dig(block, 'totalPage')) ?? num(dig(searchData, 'maxPage')),
    totalCount: num(dig(searchData, 'count')),
  };
}

function idOf(data: unknown): string | null {
  const id = dig(data, 'id');
  return typeof id === 'number' || typeof id === 'string' ? String(id) : null;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Badge texts from a list of `BadgeTemplate` nodes. */
function badgeTexts(nodes: unknown): string[] {
  if (!Array.isArray(nodes)) return [];
  const out: string[] = [];
  for (const n of nodes) {
    if (dig(n, 'type') !== 'BadgeTemplate' || dig(n, 'isHide') === true) continue;
    const text = elementTexts(n).join(' ');
    if (text) out.push(text);
  }
  return out;
}

/** Normalizes one card; returns a skip reason string on failure. */
export function cardToListing(data: unknown, fetchedAt: Date, regionId: number | null): Listing | string {
  if (!isObject(data)) return 'card data missing';
  const externalId = idOf(data);
  if (!externalId || !/^\d+$/.test(externalId)) return 'bad id';

  const url = str(data.link);
  const title = str(dig(data, 'title', 'content'))?.trim() ?? '';
  const photos = photoUrls(data.photos);

  const slug = parseListingUrl(url) ?? parsePhotoSlug(photos[0]);
  if (!url || !slug) return 'unrecognized link';
  if ('id' in slug && slug.id !== externalId) return 'link id mismatch';

  const year = parseYear(title);
  if (!year) return 'no year in title';

  const usd = dig(data, 'price', 'USD');
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd <= 0) return 'no USD price';

  const info = basicInfo(data.basicInfo);
  const { fuel, engineL } = parseFuelEngine(info.fuel);

  const pc = data.photoContainer;
  const leftTop = Array.isArray(dig(pc, 'leftTopBadges'))
    ? (dig(pc, 'leftTopBadges') as unknown[]).map((b) => str(dig(b, 'content'))).filter((b): b is string => !!b)
    : [];
  const badges = [
    ...new Set(
      [...badgeTexts(data.labels), ...badgeTexts(dig(pc, 'badges')), ...leftTop]
        .map(normalizeBadge)
        .filter(Boolean),
    ),
  ];
  const plateNode = (Array.isArray(dig(pc, 'badges')) ? (dig(pc, 'badges') as unknown[]) : []).find(
    (b) => dig(b, 'type') === 'CarNumberTemplate',
  );

  const subtitle = str(data.subtitle);
  const generation = subtitle?.split('•')[0]?.trim() || null;

  const listing: Listing = {
    id: `autoria:${externalId}`,
    source: 'autoria',
    externalId,
    url,
    title,
    make: slug.make,
    model: slug.model,
    generation,
    year,
    mileageKkm: parseMileageKkm(info.mileage),
    priceUsd: Math.round(usd),
    fuel,
    engineL,
    gearbox: parseGearbox(info.gearbox),
    bodyType: parseBodyType(photoAlt(data.photos), title),
    city: info.city,
    regionId,
    description: str(dig(data, 'description', 'content'))?.trim() ?? '',
    photos,
    badges,
    sellerKey: null,
    isDealer: dealerFromBadges(badges),
    importedFrom: null,
    hasAccident: accidentFromBadges(badges),
    vin: null,
    plate: plateNode ? normalizePlate(elementTexts(plateNode).join(' ')) : null,
    publishedAt: parseRelativeTime(str(data.publishTime), fetchedAt),
    fetchedAt: fetchedAt.toISOString(),
  };

  const check = ListingSchema.safeParse(listing);
  if (!check.success) {
    const issue = check.error.issues[0];
    return `schema: ${issue?.path.join('.')} ${issue?.message}`;
  }
  return check.data;
}

interface BasicInfo {
  mileage: string | null;
  gearbox: string | null;
  fuel: string | null;
  city: string | null;
}

/**
 * `basicInfo[]` rows are identified by icon style; falls back to content
 * patterns if the icon is missing.
 */
function basicInfo(rows: unknown): BasicInfo {
  const out: BasicInfo = { mileage: null, gearbox: null, fuel: null, city: null };
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const content = str(dig(row, 'content'))?.trim();
    if (!content) continue;
    const icon = str(dig(row, 'icon', 'data', 'style')) ?? '';
    if (icon.includes('speedometer') || (!icon && /км$/.test(content))) out.mileage ??= content;
    else if (icon.includes('transmission') || icon.includes('automat') || icon.includes('gearbox'))
      out.gearbox ??= content;
    else if (icon.includes('fuel') || icon.includes('electric')) out.fuel ??= content;
    else if (icon.includes('location')) out.city ??= content;
  }
  return out;
}

function photoUrls(photos: unknown): string[] {
  if (!Array.isArray(photos)) return [];
  const out: string[] = [];
  for (const p of photos) {
    // Middle size ("fx"): good enough for Telegram and the Mini App, same as listing details.
    const u = str(dig(p, 'formats', 'middle')) ?? str(dig(p, 'src')) ?? str(dig(p, 'formats', 'large'));
    if (u && /^https:\/\//.test(u) && !out.includes(u)) out.push(u);
  }
  return out;
}

/** Alt text of the first photo: "Універсал Skoda Octavia 2016 в Хмельницькому". */
function photoAlt(photos: unknown): string | null {
  return Array.isArray(photos) ? str(dig(photos[0], 'alt')) : null;
}
