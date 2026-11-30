/**
 * Context checks around a keyword match: negations ("не бита", "арестов нет"),
 * anti-reseller clauses ("перекупам не беспокоить") and severe-only exclusions.
 * All regexes are compiled once at module load.
 */
import {
  ANTI_RESELLER_MARKERS,
  ENUM_NEGATION_WORDS,
  NEGATION_FILLERS,
  NEGATION_WORDS,
  POST_NEGATION_VERBS,
  POST_NEGATION_WORDS,
  SEVERE_CHECK_WORDS,
  SEVERE_EXCLUDE_AFTER,
  SEVERE_EXCLUDE_BEFORE,
} from '../keywords';
import { WB_LEFT, WB_RIGHT, dslAlternation } from './dsl';

/** Which extra context rules apply to a keyword category. */
export type MatchContext = 'default' | 'severe' | 'reseller';

const WORD = "[\\p{L}']+";
const FILL = dslAlternation(NEGATION_FILLERS);

/** "не бита", "без ДТП", "не была в ДТП", "без ДТП, царапин и " — anchored at the end of the preceding text. */
const PRE_NEGATION = new RegExp(
  `${WB_LEFT}${dslAlternation(NEGATION_WORDS)}\\s+(?:${FILL}\\s+){0,3}$` +
    `|${WB_LEFT}${dslAlternation(ENUM_NEGATION_WORDS)}\\s+(?:${WORD}(?:\\s*,\\s*|\\s+(?:и|і|та|й)\\s+)){1,3}$`,
  'u',
);

/** "арестов нет", "арештів, заборон немає", "ДТП не было", "обмен не интересует". */
const POST_NEGATION = new RegExp(
  `^[\\s,:]*(?:${WORD}[\\s,:]+){0,2}(?:${dslAlternation(POST_NEGATION_WORDS)}|не\\s+${dslAlternation(POST_NEGATION_VERBS)})${WB_RIGHT}`,
  'u',
);

const SEVERE_CHECK = new RegExp(
  `${WB_LEFT}${dslAlternation(SEVERE_CHECK_WORDS)}\\s+(?:${FILL}\\s+){0,3}$`,
  'u',
);
const SEVERE_BEFORE = new RegExp(`${WB_LEFT}${dslAlternation(SEVERE_EXCLUDE_BEFORE)}\\s+$`, 'u');
const SEVERE_AFTER = new RegExp(`^\\s+${dslAlternation(SEVERE_EXCLUDE_AFTER)}${WB_RIGHT}`, 'u');
const ANTI_RESELLER = new RegExp(
  `${WB_LEFT}${dslAlternation(ANTI_RESELLER_MARKERS)}${WB_RIGHT}`,
  'u',
);

/** Characters that end a clause; negations never reach across them. */
const CLAUSE_END = new Set(['.', '!', '?', ';', '\n']);
/** Max characters inspected on each side of a match. */
const WINDOW = 100;

function clauseStart(text: string, from: number): number {
  const min = Math.max(0, from - WINDOW);
  for (let i = from - 1; i >= min; i--) if (CLAUSE_END.has(text[i]!)) return i + 1;
  return min;
}

function clauseEnd(text: string, from: number): number {
  const max = Math.min(text.length, from + WINDOW);
  for (let i = from; i < max; i++) if (CLAUSE_END.has(text[i]!)) return i;
  return max;
}

function fullClause(text: string, start: number, end: number): string {
  let s = start;
  while (s > 0 && !CLAUSE_END.has(text[s - 1]!)) s--;
  let e = end;
  while (e < text.length && !CLAUSE_END.has(text[e]!)) e++;
  return text.slice(s, e);
}

/** Characters that end a segment (a clause part between commas, brackets, ...). */
const SEGMENT_END = new Set([...CLAUSE_END, ',', ':', '(', ')', '"', '«', '»']);

function segmentStart(text: string, from: number): number {
  const min = Math.max(0, from - WINDOW);
  for (let i = from - 1; i >= min; i--) if (SEGMENT_END.has(text[i]!)) return i + 1;
  return min;
}

function segmentEnd(text: string, from: number): number {
  const max = Math.min(text.length, from + WINDOW);
  for (let i = from; i < max; i++) if (SEGMENT_END.has(text[i]!)) return i;
  return max;
}

/**
 * Per-keyword-group exceptions for ambiguous words ("масло Тотал",
 * "двигатель из Америки", "есть ещё машина в семье"). Non-global regexes.
 */
export interface Exceptions {
  /** Word earlier in the same segment. */
  before?: RegExp;
  /** Word anywhere in the same segment (before or after the match). */
  segment?: RegExp;
  /** Word anywhere in the same sentence. */
  sentence?: RegExp;
}

/** Compiles exception word lists (keyword DSL) once. */
export function compileExceptions(lists: {
  before?: readonly string[];
  segment?: readonly string[];
  sentence?: readonly string[];
}): Exceptions {
  const re = (words: readonly string[] | undefined) =>
    words && words.length > 0
      ? new RegExp(`${WB_LEFT}${dslAlternation(words)}${WB_RIGHT}`, 'u')
      : undefined;
  const out: Exceptions = {};
  const before = re(lists.before);
  const segment = re(lists.segment);
  const sentence = re(lists.sentence);
  if (before) out.before = before;
  if (segment) out.segment = segment;
  if (sentence) out.sentence = sentence;
  return out;
}

/** True if an exception word is found around the match at [start, end). */
export function isExcepted(text: string, start: number, end: number, ex: Exceptions): boolean {
  if (ex.before || ex.segment) {
    const before = text.slice(segmentStart(text, start), start);
    if (ex.before?.test(before)) return true;
    if (ex.segment) {
      if (ex.segment.test(before)) return true;
      if (ex.segment.test(text.slice(end, segmentEnd(text, end)))) return true;
    }
  }
  if (ex.sentence) {
    const sentence = text.slice(clauseStart(text, start), clauseEnd(text, end));
    if (ex.sentence.test(sentence)) return true;
  }
  return false;
}

/** True if the match at [start, end) must be ignored because of its context. */
export function isSuppressed(text: string, start: number, end: number, ctx: MatchContext): boolean {
  const before = text.slice(clauseStart(text, start), start);
  const after = text.slice(end, clauseEnd(text, end));
  if (PRE_NEGATION.test(before) || POST_NEGATION.test(after)) return true;
  if (ctx === 'severe') {
    return SEVERE_CHECK.test(before) || SEVERE_BEFORE.test(before) || SEVERE_AFTER.test(after);
  }
  if (ctx === 'reseller') return ANTI_RESELLER.test(fullClause(text, start, end));
  return false;
}
