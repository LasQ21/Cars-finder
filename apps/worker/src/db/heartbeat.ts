export interface HeartbeatRow {
  collector_id: string;
  last_seen_at: string;
  last_stats_json: string;
  last_alert_at: string | null;
  last_parse_error_at: string | null;
}

export async function recordHeartbeat(
  db: D1Database,
  collectorId: string,
  stats: { parseErrors?: number | undefined } & Record<string, unknown>,
  now: Date,
): Promise<void> {
  const parseErrorAt = (stats.parseErrors ?? 0) > 0 ? now.toISOString() : null;
  await db
    .prepare(
      `INSERT INTO collector_heartbeat (collector_id, last_seen_at, last_stats_json, last_parse_error_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(collector_id) DO UPDATE SET last_seen_at = excluded.last_seen_at,
         last_stats_json = excluded.last_stats_json,
         last_parse_error_at = COALESCE(excluded.last_parse_error_at, last_parse_error_at)`,
    )
    .bind(collectorId, now.toISOString(), JSON.stringify(stats), parseErrorAt)
    .run();
}

export async function allHeartbeats(db: D1Database): Promise<HeartbeatRow[]> {
  return (await db.prepare('SELECT * FROM collector_heartbeat').all<HeartbeatRow>()).results;
}

export async function markAlerted(db: D1Database, collectorId: string, now: Date): Promise<void> {
  await db
    .prepare('UPDATE collector_heartbeat SET last_alert_at = ? WHERE collector_id = ?')
    .bind(now.toISOString(), collectorId)
    .run();
}

export async function newListingsSince(db: D1Database, sinceIso: string): Promise<number> {
  const r = await db
    .prepare('SELECT COUNT(*) AS n FROM listings WHERE first_seen_at >= ?')
    .bind(sinceIso)
    .first<{ n: number }>();
  return r?.n ?? 0;
}
