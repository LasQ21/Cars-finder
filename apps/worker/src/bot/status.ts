import type { Lang } from '@cars/shared/contracts';
import { t } from '@cars/shared/i18n';
import type { BotStatus, BotUser } from './repo';

/** Heartbeat older than this is reported as "collector is silent" (matches T6 watchdog). */
export const HEARTBEAT_STALE_MIN = 20;

export function formatAgo(then: Date, now: Date, lang: Lang): string {
  const min = Math.max(0, Math.floor((now.getTime() - then.getTime()) / 60_000));
  if (min < 1) return t(lang, 'bot.status.ago.justNow');
  if (min < 60) return t(lang, 'bot.status.ago.minutes', { n: min });
  if (min < 24 * 60)
    return t(lang, 'bot.status.ago.hours', { h: Math.floor(min / 60), m: min % 60 });
  return t(lang, 'bot.status.ago.days', { n: Math.floor(min / (24 * 60)) });
}

/** Pure: plain-text reply for /status. */
export function formatStatus(status: BotStatus, user: BotUser, now: Date): string {
  const lang = user.lang;
  const lines = [t(lang, 'bot.status.title')];

  const hb = status.lastHeartbeatAt ? new Date(status.lastHeartbeatAt) : null;
  if (!hb || Number.isNaN(hb.getTime())) {
    lines.push(t(lang, 'bot.status.heartbeatNever'));
  } else {
    const ago = formatAgo(hb, now, lang);
    const stale = now.getTime() - hb.getTime() > HEARTBEAT_STALE_MIN * 60_000;
    lines.push(t(lang, stale ? 'bot.status.heartbeatStale' : 'bot.status.heartbeat', { ago }));
  }

  lines.push(t(lang, 'bot.status.listings24h', { count: status.listings24h }));
  lines.push(t(lang, 'bot.status.deals24h', { count: status.deals24h }));
  lines.push(t(lang, user.paused ? 'bot.status.paused' : 'bot.status.active'));
  lines.push(
    user.quietHours && user.quietHours.from !== user.quietHours.to
      ? t(lang, 'bot.status.quiet', {
          from: String(user.quietHours.from).padStart(2, '0'),
          to: String(user.quietHours.to).padStart(2, '0'),
        })
      : t(lang, 'bot.status.quietOff'),
  );
  return lines.join('\n');
}
