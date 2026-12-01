import type { FilterVerdict, Listing, PriceEstimate } from '@cars/shared/contracts';
import { RESELLER_WINDOW_DAYS } from '@cars/shared/contracts';
import { isoDaysAgo } from './time';

export interface StoredListingData {
  listing: Listing;
  verdict: FilterVerdict;
  price: PriceEstimate | null;
}

export interface UpsertResult {
  /** Listings seen for the first time. */
  newIds: Set<string>;
  /** id → previous price, for listings whose price changed. */
  priceChanged: Map<string, number>;
}

const CHUNK = 50; // SQLite bound-parameter headroom
const qs = (n: number) => Array.from({ length: n }, () => '?').join(',');

/** id → stored price for the given ids that already exist. */
export async function existingPrices(db: D1Database, ids: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const rows = await db
      .prepare(`SELECT id, price_usd FROM listings WHERE id IN (${qs(part.length)})`)
      .bind(...part)
      .all<{ id: string; price_usd: number }>();
    for (const r of rows.results) out.set(r.id, r.price_usd);
  }
  return out;
}

export function insertListingStmt(
  db: D1Database,
  l: Listing,
  verdict: FilterVerdict,
  price: PriceEstimate | null,
  now: Date,
): D1PreparedStatement {
  const ts = now.toISOString();
  const data: StoredListingData = { listing: l, verdict, price };
  return db
    .prepare(
      `INSERT INTO listings (id, source, external_id, make, model, year, mileage_kkm, price_usd,
         gearbox, fuel, body_type, engine_l, region_id, seller_key, is_dealer, vin, plate, hidden,
         hide_reasons, data_json, first_seen_at, last_seen_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO NOTHING`,
    )
    .bind(
      l.id, l.source, l.externalId, l.make, l.model, l.year, l.mileageKkm, l.priceUsd,
      l.gearbox, l.fuel, l.bodyType ?? null, l.engineL, l.regionId, l.sellerKey,
      l.isDealer === null ? null : Number(l.isDealer),
      l.vin, l.plate,
      Number(verdict.hide), JSON.stringify(verdict.hideReasons), JSON.stringify(data), ts, ts,
    );
}

/** Refresh a known listing: new price (keeping the previous one) or just last_seen_at. */
export function touchListingStmt(
  db: D1Database,
  l: Listing,
  prevPrice: number,
  now: Date,
): D1PreparedStatement {
  const ts = now.toISOString();
  if (prevPrice === l.priceUsd) {
    return db.prepare('UPDATE listings SET last_seen_at = ? WHERE id = ?').bind(ts, l.id);
  }
  return db
    .prepare(
      `UPDATE listings SET price_prev_usd = price_usd, price_usd = ?, last_seen_at = ?,
         data_json = json_set(data_json, '$.listing.priceUsd', ?)
       WHERE id = ?`,
    )
    .bind(l.priceUsd, ts, l.priceUsd, l.id);
}

/** Insert new listings and refresh price/last_seen of known ones (no evaluation). */
export async function upsertListings(
  db: D1Database,
  items: readonly { listing: Listing; verdict: FilterVerdict }[],
  now: Date,
): Promise<UpsertResult> {
  const result: UpsertResult = { newIds: new Set(), priceChanged: new Map() };
  if (items.length === 0) return result;
  const existing = await existingPrices(db, items.map((i) => i.listing.id));
  const stmts = items.map(({ listing, verdict }) => {
    const prev = existing.get(listing.id);
    if (prev === undefined) {
      result.newIds.add(listing.id);
      return insertListingStmt(db, listing, verdict, null, now);
    }
    if (prev !== listing.priceUsd) result.priceChanged.set(listing.id, prev);
    return touchListingStmt(db, listing, prev, now);
  });
  await db.batch(stmts);
  return result;
}

/** Persist the final verdict (after DB-based filters) and price estimate of a listing. */
export async function saveEvaluation(
  db: D1Database,
  id: string,
  verdict: FilterVerdict,
  price: PriceEstimate | null,
): Promise<void> {
  await db
    .prepare(
      `UPDATE listings SET hidden = ?, hide_reasons = ?,
         data_json = json_set(data_json, '$.verdict', json(?), '$.price', json(?))
       WHERE id = ?`,
    )
    .bind(Number(verdict.hide), JSON.stringify(verdict.hideReasons), JSON.stringify(verdict),
      JSON.stringify(price), id)
    .run();
}

export async function getListingData(db: D1Database, id: string): Promise<StoredListingData | null> {
  const row = await db
    .prepare('SELECT data_json FROM listings WHERE id = ?')
    .bind(id)
    .first<{ data_json: string }>();
  return row ? (JSON.parse(row.data_json) as StoredListingData) : null;
}

/** Stored listings per seller within the reseller window (read-only). */
export async function sellerCounts(
  db: D1Database,
  sellerKeys: readonly string[],
  now: Date,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const keys = [...new Set(sellerKeys)];
  const since = isoDaysAgo(now, RESELLER_WINDOW_DAYS);
  for (let i = 0; i < keys.length; i += CHUNK) {
    const part = keys.slice(i, i + CHUNK);
    const rows = await db
      .prepare(
        `SELECT seller_key, COUNT(*) AS n FROM listings
         WHERE seller_key IN (${qs(part.length)}) AND last_seen_at >= ?
         GROUP BY seller_key`,
      )
      .bind(...part, since)
      .all<{ seller_key: string; n: number }>();
    for (const r of rows.results) counts.set(r.seller_key, r.n);
  }
  return counts;
}

export function sellerCountStmt(db: D1Database, key: string, n: number, now: Date): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO sellers (seller_key, listings_60d, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(seller_key) DO UPDATE SET listings_60d = excluded.listings_60d,
         updated_at = excluded.updated_at`,
    )
    .bind(key, n, now.toISOString());
}

/** Recount listings per seller and store the counts (used by tests and maintenance). */
export async function refreshSellerCounts(
  db: D1Database,
  sellerKeys: readonly string[],
  now: Date,
): Promise<Map<string, number>> {
  const keys = [...new Set(sellerKeys)];
  if (keys.length === 0) return new Map();
  const counts = await sellerCounts(db, keys, now);
  await db.batch(keys.map((k) => sellerCountStmt(db, k, counts.get(k) ?? 0, now)));
  return counts;
}

export async function blockedSellers(db: D1Database, keys: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const uniq = [...new Set(keys)];
  for (let i = 0; i < uniq.length; i += CHUNK) {
    const part = uniq.slice(i, i + CHUNK);
    const rows = await db
      .prepare(`SELECT seller_key FROM sellers WHERE blocked = 1 AND seller_key IN (${qs(part.length)})`)
      .bind(...part)
      .all<{ seller_key: string }>();
    for (const r of rows.results) out.add(r.seller_key);
  }
  return out;
}

/**
 * Ids of other-source listings (seen within `days`) that are the same car by VIN or plate.
 * Used to avoid notifying twice when a seller posts on AUTO.RIA and OLX.
 */
export async function crossSiteDuplicate(
  db: D1Database,
  l: Listing,
  now: Date,
  days = 30,
): Promise<string | null> {
  if (!l.vin && !l.plate) return null;
  const since = isoDaysAgo(now, days);
  const row = await db
    .prepare(
      `SELECT id FROM listings
       WHERE source <> ? AND last_seen_at >= ?
         AND ((? IS NOT NULL AND vin = ?) OR (? IS NOT NULL AND plate = ?))
       LIMIT 1`,
    )
    .bind(l.source, since, l.vin, l.vin, l.plate, l.plate)
    .first<{ id: string }>();
  return row?.id ?? null;
}
