import type { Lang, UserSettings } from '@cars/shared/contracts';

/**
 * Persistence port of the bot. Declared by bot-dev (T4), implemented over D1 by
 * the orchestrator (T6). Every method must be idempotent: Telegram may deliver
 * the same update twice and users double-tap buttons.
 */

/** Matches `feedback.kind` in migrations/0001_init.sql. */
export type FeedbackKind = 'not_interested' | 'reseller';

/** User settings plus bot-only state (`users.paused`, `users.active`). */
export interface BotUser extends UserSettings {
  paused: boolean;
  /** false after Telegram answered 403 (user blocked the bot). */
  active: boolean;
}

export interface BotStatus {
  /** ISO time of the freshest collector heartbeat, null if none ever arrived. */
  lastHeartbeatAt: string | null;
  /** Listings first seen in the last 24 h (all sources). */
  listings24h: number;
  /** Deals notified to this user in the last 24 h. */
  deals24h: number;
}

export interface BotRepo {
  /**
   * Insert the user with DEFAULT_SETTINGS (and the given language) if missing;
   * if present, keep their settings but set `active = 1` (they talk to us again).
   * Returns the stored state.
   */
  ensureUser(userId: number, defaults: { lang: Lang }): Promise<BotUser>;
  /** null when the user never registered. */
  getSettings(userId: number): Promise<BotUser | null>;
  setLang(userId: number, lang: Lang): Promise<void>;
  setPaused(userId: number, paused: boolean): Promise<void>;
  /** Upsert into `favorites` with status 'new'; no-op if already there. */
  addFavorite(userId: number, listingId: string): Promise<void>;
  /** Insert into `feedback`; no-op if the same (listing, user, kind) exists. */
  addFeedback(userId: number, listingId: string, kind: FeedbackKind): Promise<void>;
  /**
   * Look up `listings.seller_key` for the listing and mark that seller blocked
   * (`sellers.blocked = 1, blocked_by = userId`). `blocked: false` when the
   * listing is unknown or has no seller key.
   */
  blockSellerByListing(userId: number, listingId: string): Promise<{ blocked: boolean }>;
  getStatus(userId: number): Promise<BotStatus>;
}
