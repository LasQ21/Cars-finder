/** Compiles keyword DSL patterns (see `keywords/index.ts`) into regex sources. */

const LETTERS = "[\\p{L}']*";
/** `#` in the DSL: a number, optionally with a trailing plus ("100+"). */
const NUMBER = '\\p{N}+\\+?';
/** Left/right word boundary that works for Cyrillic (JS `\b` is ASCII-only). */
export const WB_LEFT = "(?<![\\p{L}\\p{N}'])";
export const WB_RIGHT = "(?![\\p{L}\\p{N}'])";

const META = /[.+^${}[\]\\/]/;

/** One DSL pattern → regex source (no boundaries). */
export function dslToSource(pattern: string): string {
  const p = pattern.trim().replace(/\s+/g, ' ');
  let out = '';
  for (const ch of p) {
    if (ch === '*') out += LETTERS;
    else if (ch === '#') out += NUMBER;
    else if (ch === ' ') out += '\\s+';
    else if (ch === '(' || ch === ')' || ch === '|' || ch === '?') out += ch;
    else if (META.test(ch)) out += `\\${ch}`;
    else out += ch;
  }
  return out;
}

/** Alternation of DSL patterns, non-capturing, without boundaries. */
export function dslAlternation(patterns: readonly string[]): string {
  return `(?:${patterns.map(dslToSource).join('|')})`;
}

/** Global whole-word matcher for a list of DSL patterns. */
export function compileWordList(patterns: readonly string[]): RegExp {
  return new RegExp(`${WB_LEFT}${dslAlternation(patterns)}${WB_RIGHT}`, 'gu');
}

/** User-supplied literal word/phrase; only a trailing `*` is treated as a wildcard. */
export function literalToSource(word: string): string {
  const w = word.trim().replace(/\s+/g, ' ');
  const wildcard = w.endsWith('*');
  const body = (wildcard ? w.slice(0, -1) : w)
    .replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
    .replace(/ /g, '\\s+');
  return wildcard ? `${body}${LETTERS}` : body;
}
