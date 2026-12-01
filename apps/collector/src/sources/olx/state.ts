import { ParseError } from '../errors';

const MARKER = 'window.__PRERENDERED_STATE__';

/**
 * Extracts the server-rendered state embedded by OLX:
 *   `<script>window.__PRERENDERED_STATE__ = "<JSON encoded as a JS string>";</script>`
 * i.e. the page holds `JSON.stringify(JSON.stringify(state))`, so it is parsed twice.
 * A plain object literal (`= {...}`) is accepted too, in case OLX drops the
 * extra encoding. Scans by hand (no big regex) because the page is ~4 MB.
 */
export function extractOlxState(html: string): Record<string, unknown> {
  const at = html.indexOf(MARKER);
  if (at < 0) throw new ParseError('NO_STATE', `${MARKER} not found`);
  let i = at + MARKER.length;
  while (i < html.length && /\s/.test(html[i]!)) i++;
  if (html[i] !== '=') throw new ParseError('NO_STATE', `${MARKER} is not assigned`);
  i++;
  while (i < html.length && /\s/.test(html[i]!)) i++;

  let parsed: unknown;
  if (html[i] === '"') {
    const end = closingQuote(html, i);
    if (end < 0) throw new ParseError('BAD_STATE_JSON', 'unterminated state string');
    try {
      const inner: unknown = JSON.parse(html.slice(i, end + 1));
      parsed = typeof inner === 'string' ? JSON.parse(inner) : inner;
    } catch (e) {
      throw new ParseError('BAD_STATE_JSON', (e as Error).message);
    }
  } else if (html[i] === '{') {
    const end = closingBrace(html, i);
    if (end < 0) throw new ParseError('BAD_STATE_JSON', 'unterminated state object');
    try {
      parsed = JSON.parse(html.slice(i, end + 1));
    } catch (e) {
      throw new ParseError('BAD_STATE_JSON', (e as Error).message);
    }
  } else {
    throw new ParseError('BAD_STATE_JSON', 'state is neither a string nor an object literal');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new ParseError('BAD_STATE_JSON', 'state is not an object');
  return parsed as Record<string, unknown>;
}

/** Index of the `"` closing the JS string literal that opens at `start`, or -1. */
function closingQuote(s: string, start: number): number {
  for (let i = start + 1; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 92 /* \ */) i++;
    else if (c === 34 /* " */) return i;
    else if (c === 10 /* \n */) return -1; // JS string literals cannot span lines
  }
  return -1;
}

/** Index of the `}` closing the object literal that opens at `start` (string-aware), or -1. */
function closingBrace(s: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (inString) {
      if (c === 92 /* \ */) i++;
      else if (c === 34 /* " */) inString = false;
    } else if (c === 34) inString = true;
    else if (c === 123 /* { */ || c === 91 /* [ */) depth++;
    else if (c === 125 /* } */ || c === 93 /* ] */) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
