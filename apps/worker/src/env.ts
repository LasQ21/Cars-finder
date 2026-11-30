export interface Env {
  DB: D1Database;
  MINIAPP_URL: string;
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  INGEST_TOKEN: string;
  /** Comma-separated Telegram user ids. */
  ALLOWED_USER_IDS: string;
  /** Receives service alerts (collector down, parse errors). */
  DEV_USER_ID: string;
}

export function allowedUserIds(env: Pick<Env, 'ALLOWED_USER_IDS'>): Set<number> {
  return new Set(
    env.ALLOWED_USER_IDS.split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0),
  );
}
