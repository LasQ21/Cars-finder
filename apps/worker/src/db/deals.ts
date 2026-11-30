export function insertDealStmt(
  db: D1Database,
  listingId: string,
  userId: number,
  profitUsd: number | null,
  flags: readonly string[],
  now: Date,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO deals (listing_id, user_id, profit_usd, flags_json, notified_at)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT(listing_id, user_id) DO NOTHING`,
    )
    .bind(listingId, userId, profitUsd, JSON.stringify(flags), now.toISOString());
}

/** Record a deal for a user. Returns false if it was already recorded (dedup). */
export async function insertDeal(
  db: D1Database,
  listingId: string,
  userId: number,
  profitUsd: number | null,
  flags: readonly string[],
  now: Date,
): Promise<boolean> {
  const res = await insertDealStmt(db, listingId, userId, profitUsd, flags, now).run();
  return (res.meta.changes ?? 0) > 0;
}
