/** Constant-time comparison of a `Bearer <token>` header against the expected token. */
export function bearerMatches(header: string | null | undefined, expected: string): boolean {
  if (!expected) return false;
  const prefix = 'Bearer ';
  if (!header || !header.startsWith(prefix)) return false;
  const enc = new TextEncoder();
  const a = enc.encode(header.slice(prefix.length));
  const b = enc.encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}
