/**
 * Text normalization shared by all text filters. Pure, runs in Node and Workers.
 *
 * - NFC, lower case, ё → е;
 * - apostrophes ʼ ’ ‘ ` ´ → ';
 * - hyphens/dashes → space ("авто- бізнесменам" → "авто бізнесменам");
 * - latin look-alikes inside Cyrillic words → Cyrillic ("пpодам" with latin p);
 * - zero-width chars removed, whitespace runs collapsed (newlines kept as one "\n").
 */

const ZERO_WIDTH = /[​-‍⁠﻿­]/g;
const APOSTROPHES = /[ʼ’‘`´ʹ′]/g;
const DASHES = /[‐-―−⸺⸻-]/g;
const SPACES = /[^\S\n]+/g;
const NEWLINES = /\s*\n\s*/g;
const WORD = /[\p{L}']+/gu;
const HAS_CYRILLIC = /[Ѐ-ӿ]/;
const HAS_LATIN = /[a-z]/;
const LATIN_LOOKALIKE = /[aoeicpxykmthb]/g;

const LATIN_TO_CYRILLIC: Readonly<Record<string, string>> = {
  a: 'а',
  o: 'о',
  e: 'е',
  i: 'і',
  c: 'с',
  p: 'р',
  x: 'х',
  y: 'у',
  k: 'к',
  m: 'м',
  t: 'т',
  h: 'н',
  b: 'в',
};

function fixMixedScript(word: string): string {
  if (!HAS_LATIN.test(word) || !HAS_CYRILLIC.test(word)) return word;
  return word.replace(LATIN_LOOKALIKE, (ch) => LATIN_TO_CYRILLIC[ch] ?? ch);
}

export function normalizeText(input: string): string {
  return input
    .normalize('NFC')
    .replace(ZERO_WIDTH, '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(APOSTROPHES, "'")
    .replace(DASHES, ' ')
    .replace(WORD, fixMixedScript)
    .replace(SPACES, ' ')
    .replace(NEWLINES, '\n')
    .trim();
}
