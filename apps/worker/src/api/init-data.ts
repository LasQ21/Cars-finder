/**
 * Telegram Mini App initData verification (HMAC-SHA256), per
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */

export const INIT_DATA_MAX_AGE_SEC = 24 * 3600;

export interface VerifiedInitData {
  userId: number;
  languageCode: string | null;
  authDate: number;
}

const enc = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
}

const toHex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

function timingSafeEqualHex(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Build the data-check-string: all fields except `hash`, sorted, `key=value` joined by \n. */
export function dataCheckString(params: URLSearchParams): string {
  return [...params.entries()]
    .filter(([k]) => k !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

export async function signInitData(params: URLSearchParams, botToken: string): Promise<string> {
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  return toHex(await hmac(secret, dataCheckString(params)));
}

/** Returns the verified user, or null when the signature/age/user is invalid. */
export async function verifyInitData(
  raw: string,
  botToken: string,
  now: Date = new Date(),
): Promise<VerifiedInitData | null> {
  if (!raw || !botToken) return null;
  const params = new URLSearchParams(raw);
  const hash = params.get('hash');
  if (!hash) return null;
  const expected = await signInitData(params, botToken);
  if (!timingSafeEqualHex(hash, expected)) return null;

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate)) return null;
  const age = now.getTime() / 1000 - authDate;
  if (age > INIT_DATA_MAX_AGE_SEC || age < -300) return null;

  try {
    const user = JSON.parse(params.get('user') ?? 'null') as { id?: unknown; language_code?: unknown } | null;
    if (!user || typeof user.id !== 'number') return null;
    return {
      userId: user.id,
      languageCode: typeof user.language_code === 'string' ? user.language_code : null,
      authDate,
    };
  } catch {
    return null;
  }
}
