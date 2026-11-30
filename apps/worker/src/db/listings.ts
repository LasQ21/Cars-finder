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

/** Insert new listings and refresh price/last_seen of known ones. */
export async function upsertListings(
  db: D1Database,
  items: readonly { listing: Listing; verdict: FilterVerdict }[],
  now: Date,
): Promise<UpsertResult> {
  const result: UpsertResult = { newIds: new Set(), priceChanged: new Map() };
  if (items.length === 0) return result;

  const existing = new Map<string, number>();
  const ids = items.map((i) => i.listing.id);
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const rows = await db
      .prepare(`SELECT id, price_usd FROM listings WHERE id IN (${part.map(() => '?').join(',')})`)
      .bind(...part)
      .all<{ id: string; price_usd: number }>();
    for (const r of rows.results) existing.set(r.id, r.price_usd);
  }

  const ts = now.toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const { listing: l, verdict } of items) {
    const prev = existing.get(l.id);
    const data: StoredListingData = { listing: l, verdict, price: null };
    if (prev === undefined) {
      result.newIds.add(l.id);
      stmts.push(
        db
          .prepare(
            `INSERT INTO listings (id, source, external_id, make, model, year, mileage_kkm, price_usd,
               gearbox, fuel, region_id, seller_key, is_dealer, hidden, hide_reasons, data_json,
               first_seen_at, last_seen_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
             ON CONFLICT(id) DO NOTHING`,
          )
          .bind(
            l.id, l.source, l.externalId, l.make, l.model, l.year, l.mileageKkm, l.priceUsd,
            l.gearbox, l.fuel, l.regionId, l.sellerKey,
            l.isDealer === null ? null : Number(l.isDealer),
            Number(verdict.hide), JSON.stringify(verdict.hideReasons), JSON.stringify(data), ts, ts,
          ),
      );
    } else if (prev !== l.priceUsd) {
      result.priceChanged.set(l.id, prev);
      stmts.push(
        db
          .prepare(
            `UPDATE listings SET price_prev_usd = price_usd, price_usd = ?, last_seen_at = ?,
               data_json = json_set(data_json, '$.listing.priceUsd', ?)
             WHERE id = ?`,
          )
          .bind(l.priceUsd, ts, l.priceUsd, l.id),
      );
    } else {
      stmts.push(db.prepare('UPDATE listings SET last_seen_at = ? WHERE id = ?').bind(ts, l.id));
    }
  }
  if (stmts.length) await db.batch(stmts);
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

/** Recount distinct listings per seller in the reseller window; returns the fresh counts. */
export async function refreshSellerCounts(
  db: D1Database,
  sellerKeys: readonly string[],
  now: Date,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const keys = [...new Set(sellerKeys)];
  if (keys.length === 0) return counts;
  const since = isoDaysAgo(now, RESELLER_WINDOW_DAYS);
  const ts = now.toISOString();
  for (let i = 0; i < keys.length; i += CHUNK) {
    const part = keys.slice(i, i + CHUNK);
    const rows = await db
      .prepare(
        `SELECT seller_key, COUNT(*) AS n FROM listings
         WHERE seller_key IN (${part.map(() => '?').join(',')}) AND last_seen_at >= ?
         GROUP BY seller_key`,
      )
      .bind(...part, since)
      .all<{ seller_key: string; n: number }>();
    for (const r of rows.results) counts.set(r.seller_key, r.n);
  }
  await db.batch(
    keys.map((k) =>
      db
        .prepare(
          `INSERT INTO sellers (seller_key, listings_60d, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(seller_key) DO UPDATE SET listings_60d = excluded.listings_60d,
             updated_at = excluded.updated_at`,
        )
        .bind(k, counts.get(k) ?? 0, ts),
    ),
  );
  return counts;
}

export async function blockedSellers(db: D1Database, keys: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const uniq = [...new Set(keys)];
  for (let i = 0; i < uniq.length; i += CHUNK) {
    const part = uniq.slice(i, i + CHUNK);
    if (!part.length) continue;
    const rows = await db
      .prepare(
        `SELECT seller_key FROM sellers WHERE blocked = 1 AND seller_key IN (${part.map(() => '?').join(',')})`,
      )
      .bind(...part)
      .all<{ seller_key: string }>();
    for (const r of rows.results) out.add(r.seller_key);
  }
  return out;
}
