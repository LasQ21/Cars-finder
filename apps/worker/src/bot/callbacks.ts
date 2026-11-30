import type { Lang } from '@cars/shared/contracts';

/** Telegram limit for `callback_data`, in bytes (UTF-8). */
export const CALLBACK_DATA_MAX_BYTES = 64;

export type DealAction = 'fav' | 'ni' | 'rs';
export const DEAL_ACTIONS: readonly DealAction[] = ['fav', 'ni', 'rs'];

export type CallbackPayload =
  { kind: 'deal'; action: DealAction; listingId: string } | { kind: 'lang'; lang: Lang };

/** `${source}:${externalId}`, e.g. "autoria:40155329". */
const LISTING_ID_RE = /^[a-z]+:[A-Za-z0-9_-]+$/;
const encoder = new TextEncoder();

export function byteLength(s: string): number {
  return encoder.encode(s).length;
}

/** Returns null if the result would not fit into Telegram's 64-byte limit. */
export function encodeDealCallback(action: DealAction, listingId: string): string | null {
  const data = `${action}:${listingId}`;
  return byteLength(data) <= CALLBACK_DATA_MAX_BYTES ? data : null;
}

export function encodeLangCallback(lang: Lang): string {
  return `lang:${lang}`;
}

/** Parses callback_data produced by this bot; anything else yields null. */
export function parseCallbackData(data: string | undefined): CallbackPayload | null {
  if (!data || byteLength(data) > CALLBACK_DATA_MAX_BYTES) return null;
  const sep = data.indexOf(':');
  if (sep <= 0) return null;
  const prefix = data.slice(0, sep);
  const rest = data.slice(sep + 1);
  if (prefix === 'lang') {
    return rest === 'ru' || rest === 'uk' ? { kind: 'lang', lang: rest } : null;
  }
  if ((DEAL_ACTIONS as readonly string[]).includes(prefix) && LISTING_ID_RE.test(rest)) {
    return { kind: 'deal', action: prefix as DealAction, listingId: rest };
  }
  return null;
}
