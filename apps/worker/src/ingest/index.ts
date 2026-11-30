import type { Context } from 'hono';
import { INGEST_MAX_BYTES, IngestBatchSchema } from '@cars/shared/contracts';
import type { Env } from '../env';
import { allHeartbeats, markAlerted, newListingsSince } from '../db/heartbeat';
import { bearerMatches } from './auth';
import { createNotifier } from './telegram-notifier';
import { processBatch } from './pipeline';
import { isQuietHour } from '../bot/quiet';
import type { Notifier } from './notifier';

/** POST /ingest from the home collector. */
export async function handleIngest(c: Context<{ Bindings: Env }>): Promise<Response> {
  if (!bearerMatches(c.req.header('Authorization'), c.env.INGEST_TOKEN)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const declared = Number(c.req.header('Content-Length') ?? '0');
  if (declared > INGEST_MAX_BYTES) return c.json({ error: 'too large' }, 413);
  const body = await c.req.text();
  if (new TextEncoder().encode(body).byteLength > INGEST_MAX_BYTES) {
    return c.json({ error: 'too large' }, 413);
  }

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }
  const parsed = IngestBatchSchema.safeParse(json);
  if (!parsed.success) {
    return c.json({ error: 'invalid batch', issues: parsed.error.issues.slice(0, 5) }, 400);
  }

  const outcome = await processBatch(c.env.DB, parsed.data, createNotifier(c.env), new Date());
  c.executionCtx.waitUntil(outcome.notifications);
  return c.json({ accepted: outcome.accepted, newIds: outcome.newIds });
}

export const SILENCE_ALERT_MIN = 20;
export const ALERT_REPEAT_MIN = 60;
export const NO_NEW_LISTINGS_ALERT_H = 2;

/** Cron watchdog: alert the developer if a collector is silent or nothing new arrives. */
export async function runWatchdog(env: Env, now: Date, notifier: Notifier = createNotifier(env)): Promise<void> {
  const minutesSince = (iso: string | null) =>
    iso === null ? Infinity : (now.getTime() - Date.parse(iso)) / 60_000;

  for (const hb of await allHeartbeats(env.DB)) {
    if (minutesSince(hb.last_alert_at) < ALERT_REPEAT_MIN) continue;
    const silent = minutesSince(hb.last_seen_at);
    let problem: string | null = null;
    if (silent > SILENCE_ALERT_MIN) {
      problem = `⚠️ Сборщик ${hb.collector_id} молчит ${Math.round(silent)} мин.`;
    } else if (minutesSince(hb.last_parse_error_at) < ALERT_REPEAT_MIN) {
      problem = '⚠️ Сборщик не может разобрать страницу AUTO.RIA — сайт изменил вёрстку, нужен фикс парсера.';
    } else if (!isQuietHour(now, { from: 23, to: 7 })) {
      // Few listings appear at night, so the "nothing new" check is daytime only.
      const since = new Date(now.getTime() - NO_NEW_LISTINGS_ALERT_H * 3_600_000).toISOString();
      if ((await newListingsSince(env.DB, since)) === 0) {
        problem = `⚠️ За ${NO_NEW_LISTINGS_ALERT_H} ч ни одного нового объявления — возможно, сайт изменил вёрстку.`;
      }
    }
    if (problem) {
      await notifier.sendAlert(problem);
      await markAlerted(env.DB, hb.collector_id, now);
    }
  }
}
