import { estimatePrice, comparablesQuery, wideComparablesQuery, sellerVerdict, mergeVerdicts } from '@cars/core';
import type { ComparableRow } from '@cars/core';
import type { Deal, FilterVerdict, IngestBatch, Listing, PriceEstimate } from '@cars/shared/contracts';
import { blockedSellers, refreshSellerCounts, saveEvaluation, upsertListings } from '../db/listings';
import { activeUsers, setUserFlag } from '../db/users';
import { insertDeal } from '../db/deals';
import { recordHeartbeat } from '../db/heartbeat';
import { shouldNotify } from './match';
import type { Notifier } from './notifier';

export interface IngestOutcome {
  accepted: number;
  newIds: string[];
  /** Deferred notification work; the caller passes it to ctx.waitUntil. */
  notifications: Promise<void>;
}

async function queryRows(db: D1Database, q: { sql: string; params: unknown[] }): Promise<ComparableRow[]> {
  return (await db.prepare(q.sql).bind(...q.params).all<ComparableRow>()).results;
}

async function priceFor(db: D1Database, l: Listing, baseCostsUsd: number): Promise<PriceEstimate> {
  const close = await queryRows(db, comparablesQuery(l));
  let estimate = estimatePrice(l, close, null, { baseCostsUsd });
  if (estimate.method === 'none') {
    const wide = await queryRows(db, wideComparablesQuery(l));
    estimate = estimatePrice(l, close, wide, { baseCostsUsd });
  }
  return estimate;
}

function withLowDataFlag(v: FilterVerdict, p: PriceEstimate): FilterVerdict {
  if (p.method !== 'wide_median' || v.flags.includes('low_data')) return v;
  return { ...v, flags: [...v.flags, 'low_data'] };
}

/** Store a collector batch, evaluate new listings and queue notifications. */
export async function processBatch(
  db: D1Database,
  batch: IngestBatch,
  notifier: Notifier,
  now: Date,
): Promise<IngestOutcome> {
  await recordHeartbeat(db, batch.collectorId, batch.stats, now);
  const items = batch.listings.map((x) => ({ listing: x.listing, verdict: x.textVerdict }));
  const { newIds } = await upsertListings(db, items, now);
  // T11 adds price-drop notifications using the priceChanged map.

  const fresh = items.filter((i) => newIds.has(i.listing.id));
  if (fresh.length === 0) {
    return { accepted: items.length, newIds: [], notifications: Promise.resolve() };
  }

  const sellerKeys = fresh.flatMap((i) => (i.listing.sellerKey ? [i.listing.sellerKey] : []));
  const counts = await refreshSellerCounts(db, sellerKeys, now);
  const blocked = await blockedSellers(db, sellerKeys);
  const users = await activeUsers(db);

  const toSend: { userIdx: number; deal: Deal }[] = [];
  for (const { listing, verdict: textV } of fresh) {
    const sellerV = sellerVerdict(listing, {
      sellerListings60d: listing.sellerKey ? (counts.get(listing.sellerKey) ?? 0) : 0,
      blockedSellers: blocked,
    });
    let verdict = mergeVerdicts(textV, sellerV);
    if (verdict.hide) {
      await saveEvaluation(db, listing.id, verdict, null);
      continue;
    }
    // Stored estimate uses zero costs (= market − price); profit is recomputed
    // per user below because base costs are a per-user setting.
    const baseline = await priceFor(db, listing, 0);
    verdict = withLowDataFlag(verdict, baseline);
    await saveEvaluation(db, listing.id, verdict, baseline);

    for (const [userIdx, u] of users.entries()) {
      const market = baseline.marketPriceUsd;
      const price: PriceEstimate = {
        ...baseline,
        profitBeforeRepairUsd:
          market === null ? null : market - listing.priceUsd - u.settings.baseCostsUsd,
      };
      if (!shouldNotify(listing, price, u.settings, u.searches)) continue;
      const inserted = await insertDeal(db, listing.id, u.settings.userId, price.profitBeforeRepairUsd, verdict.flags, now);
      if (inserted) toSend.push({ userIdx, deal: { listing, verdict, price } });
    }
  }

  const notifications = (async () => {
    for (const { userIdx, deal } of toSend) {
      const user = users[userIdx]!.settings;
      const outcome = await notifier.sendDeal(user, deal, now);
      if (outcome === 'blocked') await setUserFlag(db, user.userId, 'active', false);
    }
  })();

  return { accepted: items.length, newIds: [...newIds], notifications };
}
