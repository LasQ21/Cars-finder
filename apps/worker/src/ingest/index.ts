import type { Context } from 'hono';
import type { Env } from '../env';

/** POST /ingest from the home collector. Implemented in T6 (orchestrator). */
export async function handleIngest(c: Context<{ Bindings: Env }>): Promise<Response> {
  return c.json({ error: 'not implemented' }, 501);
}

/** Cron watchdog: alert DEV_USER_ID if the collector is silent. Implemented in T6. */
export async function runWatchdog(_env: Env, _now: Date): Promise<void> {}
