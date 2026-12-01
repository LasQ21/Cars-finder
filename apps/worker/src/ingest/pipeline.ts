import {
  estimatePrice,
  isLowData,
  mergeVerdicts,
  priceSanity,
  sellerVerdict,
  wideComparablesQuery,
} from '@cars/core';
import type { ComparableRow } from '@cars/core';
import type { Deal, FilterVerdict, IngestBatch, Listing, PriceEstimate } from '@cars/shared/contracts';
import {
  blockedSellers,
  crossSiteDuplicate,
  existingPrices,
  insertListingStmt,
  sellerCountStmt,
  sellerCounts,
  touchListingStmt,
} from '../db/listings';
import { activeUsers, setUserFlag } from '../db/users';
import { insertDealStmt } from '../db/deals';
import { recordHeartbeat } from '../db/heartbeat';
import { shouldNotify } from './match';
import type { Notifier } from './notifier';

/**
 * Max new listings priced per request. Each costs one D1 query; together with the
 * fixed reads this keeps a request well under the Workers Free subrequest limit.
 * Extra new listings are stored but not priced or notified (collector batches are ≤ 10).
 */
export const MAX_EVALUATED_PER_BATCH = 15;

export interface IngestOutcome {
  accepted: number;
  newIds: string[];
  /** Deferred notification work; the caller passes it to ctx.waitUntil. */
  notifications: Promise<void>;
}

/**
 * One query for the wide sample (year ±2); `estimatePrice` narrows it to the close
 * sample itself (year ±1, mileage, gearbox), so it doubles as the close set.
 */
async function priceFor(db: D1Database, l: Listing): Promise<PriceEstimate> {
  const q = wideComparablesQuery(l);
  const rows = (await db.prepare(q.sql).bind(...q.params).all<ComparableRow>()).results;
  return estimatePrice(l, rows, rows, { baseCostsUsd: 0 });
}

function withLowDataFlag(v: FilterVerdict, p: PriceEstimate): FilterVerdict {
  if (!isLowData(p) || v.flags.includes('low_data')) return v;
  return { ...v, flags: [...v.flags, 'low_data'] };
}

/**
 * Store a collector batch, evaluate new listings and queue notifications.
 *
 * All reads happen first; every write (new + refreshed listings, seller counts,
 * deals) goes into ONE `db.batch`, which D1 runs as a transaction. If anything
 * fails, nothing is written and the collector's retry sees the listings as new
 * again — no listing is ever stored without its evaluation.
 */
export async function processBatch(
  db: D1Database,
  batch: IngestBatch,
  notifier: Notifier,
  now: Date,
): Promise<IngestOutcome> {
  if (batch.mode === 'backfill') return storeBackfill(db, batch, now);
  await recordHeartbeat(db, batch.collectorId, batch.stats, now);
  const items = batch.listings;
  if (items.length === 0) {
    return { accepted: 0, newIds: [], notifications: Promise.resolve() };
  }

  const existing = await existingPrices(db, items.map((i) => i.listing.id));
  const seenInBatch = new Set<string>();
  const fresh = items.filter((i) => {
    if (existing.has(i.listing.id) || seenInBatch.has(i.listing.id)) return false;
    seenInBatch.add(i.listing.id);
    return true;
  });

  const stmts: D1PreparedStatement[] = [];
  for (const { listing } of items) {
    const prev = existing.get(listing.id);
    if (prev !== undefined) stmts.push(touchListingStmt(db, listing, prev, now));
  }

  // Seller context: stored listings in the window + this batch's new ones.
  const sellerKeys = fresh.flatMap((i) => (i.listing.sellerKey ? [i.listing.sellerKey] : []));
  const counts = sellerKeys.length ? await sellerCounts(db, sellerKeys, now) : new Map<string, number>();
  for (const k of sellerKeys) counts.set(k, (counts.get(k) ?? 0) + 1);
  const blocked = sellerKeys.length ? await blockedSellers(db, sellerKeys) : new Set<string>();
  for (const k of new Set(sellerKeys)) stmts.push(sellerCountStmt(db, k, counts.get(k)!, now));

  const users = fresh.length ? await activeUsers(db) : [];
  const dealStmtIdx: { stmt: number; userIdx: number; deal: Deal }[] = [];
  let evaluated = 0;

  for (const { listing, textVerdict } of fresh) {
    let verdict = mergeVerdicts(
      textVerdict,
      sellerVerdict(listing, {
        sellerListings60d: listing.sellerKey ? (counts.get(listing.sellerKey) ?? 0) : 0,
        blockedSellers: blocked,
      }),
    );
    if (verdict.hide || evaluated >= MAX_EVALUATED_PER_BATCH) {
      if (!verdict.hide) console.warn(`[ingest] evaluation cap reached, ${listing.id} stored unpriced`);
      stmts.push(insertListingStmt(db, listing, verdict, null, now));
      continue;
    }
    evaluated++;
    // Stored estimate uses zero costs (= market − price); per-user costs below.
    const baseline = await priceFor(db, listing);
    verdict = withLowDataFlag(verdict, baseline);
    const sanity = priceSanity(listing.priceUsd, baseline.marketPriceUsd);
    if (sanity === 'suspicious') {
      // Hidden: not notified and kept out of market medians.
      verdict = mergeVerdicts(verdict, { hide: true, hideReasons: ['suspicious_price'], flags: [], matched: ['price<50% of market'] });
      stmts.push(insertListingStmt(db, listing, verdict, baseline, now));
      continue;
    }
    if (sanity === 'too_cheap') verdict = { ...verdict, flags: [...verdict.flags, 'too_cheap'] };
    stmts.push(insertListingStmt(db, listing, verdict, baseline, now));

    const duplicateOf = await crossSiteDuplicate(db, listing, now);
    if (duplicateOf) {
      console.log(`[ingest] ${listing.id} is the same car as ${duplicateOf}; not notifying again`);
      continue;
    }

    for (const [userIdx, u] of users.entries()) {
      const market = baseline.marketPriceUsd;
      const price: PriceEstimate = {
        ...baseline,
        profitBeforeRepairUsd: market === null ? null : market - listing.priceUsd - u.settings.baseCostsUsd,
      };
      if (!shouldNotify(listing, price, u.settings, u.searches)) continue;
      dealStmtIdx.push({ stmt: stmts.length, userIdx, deal: { listing, verdict, price } });
      stmts.push(insertDealStmt(db, listing.id, u.settings.userId, price.profitBeforeRepairUsd, verdict.flags, now));
    }
  }

  const results = stmts.length ? await db.batch(stmts) : [];
  const toSend = dealStmtIdx.filter((d) => (results[d.stmt]?.meta.changes ?? 0) > 0);

  const notifications = (async () => {
    for (const { userIdx, deal } of toSend) {
      const user = users[userIdx]!.settings;
      const outcome = await notifier.sendDeal(user, deal, now);
      if (outcome === 'blocked') await setUserFlag(db, user.userId, 'active', false);
      if (outcome === 'error') console.error(`[notify] not delivered: ${deal.listing.id} → ${user.userId}`);
    }
  })();

  return { accepted: items.length, newIds: fresh.map((i) => i.listing.id), notifications };
}

/** Bootstrap mode: store unseen listings as market comparables, nothing else. */
async function storeBackfill(db: D1Database, batch: IngestBatch, now: Date): Promise<IngestOutcome> {
  const existing = await existingPrices(db, batch.listings.map((i) => i.listing.id));
  const seen = new Set<string>();
  const stmts: D1PreparedStatement[] = [];
  for (const { listing, textVerdict } of batch.listings) {
    if (seen.has(listing.id)) continue;
    if (existing.has(listing.id)) {
      // Fill fields added after the row was stored (body type, migration 0003).
      if (listing.bodyType) {
        stmts.push(
          db
            .prepare('UPDATE listings SET body_type = ? WHERE id = ? AND body_type IS NULL')
            .bind(listing.bodyType, listing.id),
        );
      }
      continue;
    }
    seen.add(listing.id);
    const verdict = mergeVerdicts(
      textVerdict,
      sellerVerdict(listing, { sellerListings60d: 0, blockedSellers: new Set() }),
    );
    stmts.push(insertListingStmt(db, listing, verdict, null, now));
  }
  if (stmts.length) await db.batch(stmts);
  return { accepted: batch.listings.length, newIds: [...seen], notifications: Promise.resolve() };
}
