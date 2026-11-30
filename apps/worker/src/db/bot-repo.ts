import type { Lang } from '@cars/shared/contracts';
import { DEFAULT_SETTINGS } from '@cars/shared/contracts';
import type { BotRepo, BotStatus, BotUser, FeedbackKind } from '../bot/repo';
import { DAY_MS } from './time';

interface UserRow {
  id: number;
  lang: Lang;
  base_costs_usd: number;
  min_profit_usd: number;
  quiet_from: number | null;
  quiet_to: number | null;
  paused: number;
  active: number;
}

function toBotUser(r: UserRow): BotUser {
  return {
    userId: r.id,
    lang: r.lang,
    baseCostsUsd: r.base_costs_usd,
    minProfitUsd: r.min_profit_usd,
    quietHours:
      r.quiet_from === null || r.quiet_to === null ? null : { from: r.quiet_from, to: r.quiet_to },
    paused: r.paused === 1,
    active: r.active === 1,
  };
}

/** BotRepo over D1 (all writes idempotent). */
export class D1BotRepo implements BotRepo {
  constructor(
    private readonly db: D1Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async ensureUser(userId: number, defaults: { lang: Lang }): Promise<BotUser> {
    const row = await this.db
      .prepare(
        `INSERT INTO users (id, lang, base_costs_usd, min_profit_usd, quiet_from, quiet_to)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET active = 1
         RETURNING *`,
      )
      .bind(
        userId,
        defaults.lang,
        DEFAULT_SETTINGS.baseCostsUsd,
        DEFAULT_SETTINGS.minProfitUsd,
        DEFAULT_SETTINGS.quietHours?.from ?? null,
        DEFAULT_SETTINGS.quietHours?.to ?? null,
      )
      .first<UserRow>();
    if (!row) throw new Error('ensureUser: no row returned');
    return toBotUser(row);
  }

  async getSettings(userId: number): Promise<BotUser | null> {
    const row = await this.db.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
    return row ? toBotUser(row) : null;
  }

  async setLang(userId: number, lang: Lang): Promise<void> {
    await this.db.prepare('UPDATE users SET lang = ? WHERE id = ?').bind(lang, userId).run();
  }

  async setPaused(userId: number, paused: boolean): Promise<void> {
    await this.db.prepare('UPDATE users SET paused = ? WHERE id = ?').bind(Number(paused), userId).run();
  }

  async addFavorite(userId: number, listingId: string): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO favorites (listing_id, user_id, status, updated_at)
         SELECT ?, ?, 'new', ? WHERE EXISTS (SELECT 1 FROM listings WHERE id = ?)
         ON CONFLICT(listing_id, user_id) DO NOTHING`,
      )
      .bind(listingId, userId, this.now().toISOString(), listingId)
      .run();
  }

  async addFeedback(userId: number, listingId: string, kind: FeedbackKind): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO feedback (listing_id, user_id, kind, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(listing_id, user_id, kind) DO NOTHING`,
      )
      .bind(listingId, userId, kind, this.now().toISOString())
      .run();
  }

  async blockSellerByListing(userId: number, listingId: string): Promise<{ blocked: boolean }> {
    const row = await this.db
      .prepare('SELECT seller_key FROM listings WHERE id = ?')
      .bind(listingId)
      .first<{ seller_key: string | null }>();
    if (!row?.seller_key) return { blocked: false };
    const ts = this.now().toISOString();
    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO sellers (seller_key, listings_60d, blocked, blocked_by, updated_at)
           VALUES (?, 0, 1, ?, ?)
           ON CONFLICT(seller_key) DO UPDATE SET blocked = 1, blocked_by = excluded.blocked_by,
             updated_at = excluded.updated_at`,
        )
        .bind(row.seller_key, userId, ts),
      // Keep the seller's other listings out of medians from now on.
      this.db
        .prepare(
          `UPDATE listings SET hidden = 1,
             hide_reasons = json_insert(hide_reasons, '$[#]', 'blocked_seller')
           WHERE seller_key = ? AND hidden = 0`,
        )
        .bind(row.seller_key),
    ]);
    return { blocked: true };
  }

  async getStatus(userId: number): Promise<BotStatus> {
    const since = new Date(this.now().getTime() - DAY_MS).toISOString();
    const [hb, listings, deals] = await this.db.batch<Record<string, unknown>>([
      this.db.prepare('SELECT MAX(last_seen_at) AS t FROM collector_heartbeat'),
      this.db.prepare('SELECT COUNT(*) AS n FROM listings WHERE first_seen_at >= ?').bind(since),
      this.db
        .prepare('SELECT COUNT(*) AS n FROM deals WHERE user_id = ? AND notified_at >= ?')
        .bind(userId, since),
    ]);
    return {
      lastHeartbeatAt: (hb?.results[0]?.t as string | null) ?? null,
      listings24h: Number(listings?.results[0]?.n ?? 0),
      deals24h: Number(deals?.results[0]?.n ?? 0),
    };
  }
}
