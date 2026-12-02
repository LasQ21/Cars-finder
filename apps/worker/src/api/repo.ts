import type {
  CatalogResponse,
  DealDto,
  FavoriteDto,
  FavoriteStatus,
  FavoriteUpdate,
  MarketResponse,
  SearchInput,
  SearchParams,
  SettingsUpdate,
  UserSettings,
} from '@cars/shared/contracts';
import { SearchParamsSchema } from '@cars/shared/contracts';
import type { StoredListingData } from '../db/listings';
import { DAY_MS } from '../db/time';

const CATALOG_DAYS = 90;

export interface CatalogRow {
  make: string;
  model: string;
  n: number;
}

/** Groups (make, model, count) rows; makes and models sorted by count, then name. */
export function buildCatalog(rows: readonly CatalogRow[]): CatalogResponse {
  const byMake = new Map<string, { count: number; models: { model: string; count: number }[] }>();
  for (const r of rows) {
    if (!r.make || !r.model) continue;
    const m = byMake.get(r.make) ?? { count: 0, models: [] };
    m.count += r.n;
    m.models.push({ model: r.model, count: r.n });
    byMake.set(r.make, m);
  }
  const byCount = <T extends { count: number }>(key: (x: T) => string) => (a: T, b: T) =>
    b.count - a.count || (key(a) < key(b) ? -1 : 1);
  return [...byMake.entries()]
    .map(([make, m]) => ({ make, count: m.count, models: m.models.sort(byCount((x) => x.model)) }))
    .sort(byCount((x) => x.make));
}

interface DealRow {
  data_json: string;
  notified_at: string | null;
  profit_usd: number | null;
  favorite: number;
}

function toDealDto(r: DealRow, baseCostsUsd: number): DealDto {
  const data = JSON.parse(r.data_json) as StoredListingData;
  const market = data.price?.marketPriceUsd ?? null;
  const profit =
    r.profit_usd ?? (market === null ? null : market - data.listing.priceUsd - baseCostsUsd);
  return {
    listing: data.listing,
    verdict: data.verdict,
    price: {
      marketPriceUsd: market,
      sampleSize: data.price?.sampleSize ?? 0,
      method: data.price?.method ?? 'none',
      profitBeforeRepairUsd: profit,
    },
    notifiedAt: r.notified_at ?? '',
    favorite: r.favorite === 1,
  };
}

const DEAL_SELECT = `
  SELECT l.data_json, d.notified_at, d.profit_usd,
         EXISTS (SELECT 1 FROM favorites f WHERE f.listing_id = l.id AND f.user_id = ?) AS favorite
  FROM listings l`;

function encodeCursor(offset: number): string {
  return btoa(String(offset));
}
function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const n = Number(atob(cursor));
    return Number.isInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Data access for the Mini App API, always scoped to one user. */
export class ApiRepo {
  constructor(
    private readonly db: D1Database,
    private readonly userId: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async settings(): Promise<UserSettings> {
    const r = await this.db.prepare('SELECT * FROM users WHERE id = ?').bind(this.userId).first<{
      id: number; lang: 'ru' | 'uk'; base_costs_usd: number; min_profit_usd: number;
      quiet_from: number | null; quiet_to: number | null;
    }>();
    if (!r) throw new Error('user not registered');
    return {
      userId: r.id,
      lang: r.lang,
      baseCostsUsd: r.base_costs_usd,
      minProfitUsd: r.min_profit_usd,
      quietHours: r.quiet_from === null || r.quiet_to === null ? null : { from: r.quiet_from, to: r.quiet_to },
    };
  }

  async updateSettings(u: SettingsUpdate): Promise<UserSettings> {
    const cur = await this.settings();
    const next = { ...cur, ...u };
    await this.db
      .prepare(
        'UPDATE users SET lang = ?, base_costs_usd = ?, min_profit_usd = ?, quiet_from = ?, quiet_to = ? WHERE id = ?',
      )
      .bind(next.lang, next.baseCostsUsd, next.minProfitUsd, next.quietHours?.from ?? null,
        next.quietHours?.to ?? null, this.userId)
      .run();
    return next;
  }

  async deals(sort: 'profit' | 'fresh', cursor: string | undefined, limit: number) {
    const offset = decodeCursor(cursor);
    const order = sort === 'profit' ? 'd.profit_usd DESC, d.notified_at DESC' : 'd.notified_at DESC';
    const { baseCostsUsd } = await this.settings();
    const rows = await this.db
      .prepare(`${DEAL_SELECT} JOIN deals d ON d.listing_id = l.id
                WHERE d.user_id = ? AND l.hidden = 0
                  AND NOT EXISTS (SELECT 1 FROM feedback fb WHERE fb.listing_id = l.id
                                  AND fb.user_id = d.user_id AND fb.kind = 'not_interested')
                ORDER BY ${order} LIMIT ? OFFSET ?`)
      .bind(this.userId, this.userId, limit + 1, offset)
      .all<DealRow>();
    const items = rows.results.slice(0, limit).map((r) => toDealDto(r, baseCostsUsd));
    return {
      items,
      nextCursor: rows.results.length > limit ? encodeCursor(offset + limit) : null,
    };
  }

  async deal(listingId: string): Promise<DealDto | null> {
    const { baseCostsUsd } = await this.settings();
    const r = await this.db
      .prepare(`${DEAL_SELECT} LEFT JOIN deals d ON d.listing_id = l.id AND d.user_id = ? WHERE l.id = ?`)
      .bind(this.userId, this.userId, listingId)
      .first<DealRow>();
    return r ? toDealDto(r, baseCostsUsd) : null;
  }

  async market(make: string, model: string, year: number): Promise<MarketResponse> {
    const now = this.now();
    const since = new Date(now.getTime() - 56 * DAY_MS).toISOString();
    const rows = await this.db
      .prepare(
        `SELECT price_usd AS p, first_seen_at AS f, last_seen_at AS s FROM listings
         WHERE make = ? AND model = ? AND year = ? AND hidden = 0 AND last_seen_at >= ?
         ORDER BY last_seen_at DESC LIMIT 1000`,
      )
      .bind(make, model, year, since)
      .all<{ p: number; f: string; s: string }>();
    const median = (xs: number[]) => {
      if (!xs.length) return null;
      const a = [...xs].sort((x, y) => x - y);
      const m = a.length >> 1;
      return Math.round(a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2);
    };
    const recent = new Date(now.getTime() - 45 * DAY_MS).toISOString();
    // The collector re-sends only price changes, so last_seen_at is not a liveness
    // signal; "active" = first seen within the last 14 days.
    const active = new Date(now.getTime() - 14 * DAY_MS).toISOString();
    const recentPrices = rows.results.filter((r) => r.s >= recent).map((r) => r.p);
    const byWeek = new Map<string, number[]>();
    for (const r of rows.results) {
      const d = new Date(r.f);
      const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
      const key = monday.toISOString().slice(0, 10);
      byWeek.set(key, [...(byWeek.get(key) ?? []), r.p]);
    }
    return {
      medianUsd: median(recentPrices),
      sampleSize: recentPrices.length,
      activeListings: rows.results.filter((r) => r.f >= active).length,
      history: [...byWeek.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([week, ps]) => ({ week, medianUsd: median(ps)! })),
    };
  }

  /** Makes/models listed during the last 90 days (any source, hidden ones too). */
  async catalog(): Promise<CatalogResponse> {
    const since = new Date(this.now().getTime() - CATALOG_DAYS * DAY_MS).toISOString();
    const rows = await this.db
      .prepare(
        `SELECT make, model, COUNT(*) AS n FROM listings
         WHERE last_seen_at >= ? GROUP BY make, model`,
      )
      .bind(since)
      .all<CatalogRow>();
    return buildCatalog(rows.results);
  }

  async searches(): Promise<SearchParams[]> {
    const rows = await this.db
      .prepare('SELECT params_json FROM searches WHERE user_id = ? ORDER BY updated_at')
      .bind(this.userId)
      .all<{ params_json: string }>();
    return rows.results.flatMap((r) => {
      const p = SearchParamsSchema.safeParse(JSON.parse(r.params_json));
      return p.success ? [p.data] : [];
    });
  }

  async saveSearch(id: string | null, input: SearchInput): Promise<SearchParams | null> {
    if (id !== null) {
      const own = await this.db.prepare('SELECT 1 FROM searches WHERE id = ? AND user_id = ?').bind(id, this.userId).first();
      if (!own) return null;
    }
    const search: SearchParams = { ...input, id: id ?? crypto.randomUUID(), ownerUserId: this.userId };
    await this.db
      .prepare(
        `INSERT INTO searches (id, user_id, name, params_json, enabled, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, params_json = excluded.params_json,
           enabled = excluded.enabled, updated_at = excluded.updated_at`,
      )
      .bind(search.id, this.userId, search.name, JSON.stringify(search), Number(search.enabled), this.now().toISOString())
      .run();
    return search;
  }

  async deleteSearch(id: string): Promise<void> {
    await this.db.prepare('DELETE FROM searches WHERE id = ? AND user_id = ?').bind(id, this.userId).run();
  }

  async favorites(): Promise<FavoriteDto[]> {
    const { baseCostsUsd } = await this.settings();
    const rows = await this.db
      .prepare(
        `SELECT l.data_json, d.notified_at, d.profit_usd, 1 AS favorite, f.*
         FROM favorites f JOIN listings l ON l.id = f.listing_id
         LEFT JOIN deals d ON d.listing_id = f.listing_id AND d.user_id = f.user_id
         WHERE f.user_id = ? ORDER BY f.updated_at DESC`,
      )
      .bind(this.userId)
      .all<DealRow & FavoriteRow>();
    return rows.results.map((r) => toFavoriteDto(r, baseCostsUsd));
  }

  async favorite(listingId: string): Promise<FavoriteDto | null> {
    return (await this.favorites()).find((f) => f.deal.listing.id === listingId) ?? null;
  }

  async upsertFavorite(listingId: string, u: FavoriteUpdate): Promise<FavoriteDto | null> {
    const exists = await this.db.prepare('SELECT 1 FROM listings WHERE id = ?').bind(listingId).first();
    if (!exists) return null;
    const ts = this.now().toISOString();
    await this.db
      .prepare(
        `INSERT INTO favorites (listing_id, user_id, status, updated_at) VALUES (?, ?, 'new', ?)
         ON CONFLICT(listing_id, user_id) DO NOTHING`,
      )
      .bind(listingId, this.userId, ts)
      .run();
    const cols: [keyof FavoriteUpdate, string][] = [
      ['status', 'status'], ['note', 'note'], ['repairEstimateUsd', 'repair_estimate_usd'],
      ['buyPriceUsd', 'buy_price'], ['repairActualUsd', 'repair_actual_usd'], ['sellPriceUsd', 'sell_price'],
    ];
    const set = cols.filter(([k]) => u[k] !== undefined);
    if (set.length) {
      await this.db
        .prepare(`UPDATE favorites SET ${set.map(([, c]) => `${c} = ?`).join(', ')}, updated_at = ?
                  WHERE listing_id = ? AND user_id = ?`)
        .bind(...set.map(([k]) => u[k] ?? null), ts, listingId, this.userId)
        .run();
    }
    return this.favorite(listingId);
  }

  async deleteFavorite(listingId: string): Promise<void> {
    await this.db.prepare('DELETE FROM favorites WHERE listing_id = ? AND user_id = ?').bind(listingId, this.userId).run();
  }
}

interface FavoriteRow {
  status: FavoriteStatus;
  note: string;
  repair_estimate_usd: number | null;
  buy_price: number | null;
  repair_actual_usd: number | null;
  sell_price: number | null;
  updated_at: string;
}

function toFavoriteDto(r: DealRow & FavoriteRow, baseCostsUsd: number): FavoriteDto {
  return {
    deal: toDealDto(r, baseCostsUsd),
    status: r.status,
    note: r.note,
    repairEstimateUsd: r.repair_estimate_usd,
    buyPriceUsd: r.buy_price,
    repairActualUsd: r.repair_actual_usd,
    sellPriceUsd: r.sell_price,
    updatedAt: r.updated_at,
  };
}
