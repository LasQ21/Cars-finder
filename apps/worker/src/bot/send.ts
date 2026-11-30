import type { Deal, Lang, UserSettings } from '@cars/shared/contracts';
import type { Api } from 'grammy';
import { formatDeal } from './format';
import { isQuietHour } from './quiet';

/** Only the API methods we use, so tests can pass a plain object. */
export type SendApi = Pick<Api, 'sendPhoto' | 'sendMessage'>;

export interface DealRecipient {
  id: number;
  lang: Lang;
  quietHours: UserSettings['quietHours'];
}

export type SendResult =
  | { status: 'sent'; messageId: number; silent: boolean }
  /** Telegram 403: the user blocked the bot or was deactivated -> mark inactive. */
  | { status: 'blocked' }
  | { status: 'failed'; error: string; errorCode?: number; retryAfterSec?: number };

export interface SendOptions {
  /** Injected in tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Longer retry_after values are not waited for (Worker waitUntil budget). */
  maxRetryAfterSec?: number;
}

const TEXT_MAX = 4096;
const DEFAULT_MAX_RETRY_AFTER_SEC = 20;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface ApiErrorLike {
  error_code: number;
  description?: string;
  parameters?: { retry_after?: number };
}

function asApiError(err: unknown): ApiErrorLike | null {
  if (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as ApiErrorLike).error_code === 'number'
  ) {
    return err as ApiErrorLike;
  }
  return null;
}

/** Error text safe for logs: GrammyError/HttpError messages never contain the token. */
export function describeError(err: unknown): string {
  const api = asApiError(err);
  if (api) return `${api.error_code}: ${api.description ?? 'unknown'}`;
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return 'unknown error';
}

type Attempt = { ok: true; messageId: number } | { ok: false; result: SendResult };

/** Calls `fn`; on 429 waits retry_after and retries exactly once. */
async function withRetry(
  fn: () => Promise<{ message_id: number }>,
  opts: SendOptions,
): Promise<Attempt> {
  const sleep = opts.sleep ?? defaultSleep;
  const maxWait = opts.maxRetryAfterSec ?? DEFAULT_MAX_RETRY_AFTER_SEC;
  for (let attempt = 0; ; attempt++) {
    try {
      const msg = await fn();
      return { ok: true, messageId: msg.message_id };
    } catch (err) {
      const api = asApiError(err);
      const retryAfter = api?.parameters?.retry_after;
      if (
        api?.error_code === 429 &&
        attempt === 0 &&
        retryAfter !== undefined &&
        retryAfter <= maxWait
      ) {
        await sleep(Math.max(0, retryAfter) * 1000);
        continue;
      }
      if (api?.error_code === 403) return { ok: false, result: { status: 'blocked' } };
      const failed: SendResult = { status: 'failed', error: describeError(err) };
      if (api) failed.errorCode = api.error_code;
      if (api?.error_code === 429 && retryAfter !== undefined) failed.retryAfterSec = retryAfter;
      return { ok: false, result: failed };
    }
  }
}

/**
 * Sends one deal notification. Never throws.
 * - quiet hours (Europe/Kyiv) -> disable_notification, never delayed;
 * - 429 -> wait retry_after, retry once;
 * - 403 -> { status: 'blocked' } so the caller marks the user inactive;
 * - a photo Telegram cannot fetch (400) -> falls back to a text message.
 */
export async function sendDeal(
  api: SendApi,
  user: DealRecipient,
  deal: Deal,
  now: Date,
  opts: SendOptions = {},
): Promise<SendResult> {
  const { photoUrl, caption, replyMarkup } = formatDeal(deal, user.lang);
  const silent = isQuietHour(now, user.quietHours);
  const common = {
    parse_mode: 'HTML' as const,
    reply_markup: replyMarkup,
    disable_notification: silent,
  };

  const sendText = () =>
    api.sendMessage(user.id, caption, { ...common, link_preview_options: { is_disabled: true } });

  let attempt: Attempt;
  if (photoUrl) {
    attempt = await withRetry(() => api.sendPhoto(user.id, photoUrl, { ...common, caption }), opts);
    if (!attempt.ok && attempt.result.status === 'failed' && attempt.result.errorCode === 400) {
      attempt = await withRetry(sendText, opts);
    }
  } else {
    attempt = await withRetry(sendText, opts);
  }
  return attempt.ok ? { status: 'sent', messageId: attempt.messageId, silent } : attempt.result;
}

/** Service alert to the developer (plain text, with sound). Never throws. */
export async function sendAlert(
  api: Pick<Api, 'sendMessage'>,
  devUserId: string | number,
  text: string,
  opts: SendOptions = {},
): Promise<SendResult> {
  const chatId = Number(String(devUserId).trim());
  if (!Number.isInteger(chatId) || chatId <= 0) {
    return { status: 'failed', error: 'DEV_USER_ID is not configured' };
  }
  const body = text.length > TEXT_MAX ? text.slice(0, TEXT_MAX - 1) + '…' : text;
  const attempt = await withRetry(() => api.sendMessage(chatId, body), opts);
  return attempt.ok
    ? { status: 'sent', messageId: attempt.messageId, silent: false }
    : attempt.result;
}
