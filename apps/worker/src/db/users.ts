import type { SearchParams, UserSettings } from '@cars/shared/contracts';
import { DEFAULT_SETTINGS, SearchParamsSchema } from '@cars/shared/contracts';

interface UserRow {
  id: number;
  lang: 'ru' | 'uk';
  base_costs_usd: number;
  min_profit_usd: number;
  quiet_from: number | null;
  quiet_to: number | null;
  paused: number;
  active: number;
}

export interface ActiveUser {
  settings: UserSettings;
  searches: SearchParams[];
}

function toSettings(r: UserRow): UserSettings {
  return {
    userId: r.id,
    lang: r.lang,
    baseCostsUsd: r.base_costs_usd,
    minProfitUsd: r.min_profit_usd,
    quietHours:
      r.quiet_from === null || r.quiet_to === null ? null : { from: r.quiet_from, to: r.quiet_to },
  };
}

export async function ensureUser(db: D1Database, userId: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO users (id, lang, base_costs_usd, min_profit_usd, quiet_from, quiet_to)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET active = 1`,
    )
    .bind(
      userId,
      DEFAULT_SETTINGS.lang,
      DEFAULT_SETTINGS.baseCostsUsd,
      DEFAULT_SETTINGS.minProfitUsd,
      DEFAULT_SETTINGS.quietHours?.from ?? null,
      DEFAULT_SETTINGS.quietHours?.to ?? null,
    )
    .run();
}

export async function getSettings(db: D1Database, userId: number): Promise<UserSettings | null> {
  const r = await db.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
  return r ? toSettings(r) : null;
}

/** Users that should receive notifications, with their enabled searches. */
export async function activeUsers(db: D1Database): Promise<ActiveUser[]> {
  const users = await db
    .prepare('SELECT * FROM users WHERE active = 1 AND paused = 0')
    .all<UserRow>();
  if (users.results.length === 0) return [];
  const searches = await db
    .prepare('SELECT user_id, params_json FROM searches WHERE enabled = 1')
    .all<{ user_id: number; params_json: string }>();
  const byUser = new Map<number, SearchParams[]>();
  for (const s of searches.results) {
    const parsed = SearchParamsSchema.safeParse(JSON.parse(s.params_json));
    if (!parsed.success) continue;
    const list = byUser.get(s.user_id) ?? [];
    list.push(parsed.data);
    byUser.set(s.user_id, list);
  }
  return users.results.map((u) => ({ settings: toSettings(u), searches: byUser.get(u.id) ?? [] }));
}

export async function setUserFlag(
  db: D1Database,
  userId: number,
  field: 'paused' | 'active',
  value: boolean,
): Promise<void> {
  // `field` is a closed union, never user input.
  await db.prepare(`UPDATE users SET ${field} = ? WHERE id = ?`).bind(Number(value), userId).run();
}

export async function setLang(db: D1Database, userId: number, lang: 'ru' | 'uk'): Promise<void> {
  await db.prepare('UPDATE users SET lang = ? WHERE id = ?').bind(lang, userId).run();
}
