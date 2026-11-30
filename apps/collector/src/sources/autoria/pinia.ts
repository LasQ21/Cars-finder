import { ParseError } from './errors';

const MARKER = /window\.__PINIA__\s*=\s*/;

/**
 * Extracts the server-rendered Pinia state embedded by AUTO.RIA:
 * `<script> ... window.__PINIA__ = {...};</script>`. The value is plain JSON.
 * String-based (no DOM parser): cheap enough for a 1.5 MB page.
 */
export function extractPinia(html: string): Record<string, unknown> {
  const m = MARKER.exec(html);
  if (!m) throw new ParseError('NO_STATE', 'window.__PINIA__ not found');
  const start = m.index + m[0].length;
  const end = html.indexOf('</script>', start);
  if (end < 0) throw new ParseError('NO_STATE', 'unterminated __PINIA__ script');
  const body = html.slice(start, end).trim().replace(/;\s*$/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (e) {
    throw new ParseError('BAD_STATE_JSON', (e as Error).message);
  }
  if (!isObject(parsed)) throw new ParseError('BAD_STATE_JSON', 'state is not an object');
  return parsed;
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Safe nested access: `dig(o, 'a', 'b', 0)`. */
export function dig(v: unknown, ...path: (string | number)[]): unknown {
  let cur: unknown = v;
  for (const key of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[key];
  }
  return cur;
}

export function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** Text contents of `elements[]` of type "Text" in a SDUI template node. */
export function elementTexts(node: unknown): string[] {
  const els = dig(node, 'elements');
  if (!Array.isArray(els)) return [];
  const out: string[] = [];
  for (const el of els) {
    const c = dig(el, 'content');
    if (dig(el, 'type') === 'Text' && typeof c === 'string' && c.trim()) out.push(c.trim());
  }
  return out;
}
