import { describe, expect, it } from 'vitest';
import * as KW from '../keywords';
import { compileWordList, literalToSource } from './dsl';
import { normalizeText } from './normalize';

describe('normalizeText', () => {
  it.each([
    ['ЁЛКА Ёж', 'елка еж'],
    ['вм’ятина вмʼятина вм`ятина', "вм'ятина вм'ятина вм'ятина"],
    ['авто-  бізнесменам', 'авто бізнесменам'],
    ['трейд–ин', 'трейд ин'],
    ['  много    пробелов\t\tи табов  ', 'много пробелов и табов'],
    ['строка 1\n\n\n  строка 2', 'строка 1\nстрока 2'],
    ['пpодам cpочно', 'продам срочно'], // latin p, c inside Cyrillic words
    ['CШA', 'сша'],
    ['BMW X5 USA', 'bmw x5 usa'], // pure latin words untouched
    ['мiнiмальнi', 'мінімальні'],
    ['ар­ест', 'арест'], // soft hyphen
  ])('%j → %j', (input, expected) => {
    expect(normalizeText(input)).toBe(expected);
  });
});

describe('keyword lists', () => {
  const lists = Object.entries(KW).filter((e): e is [string, readonly string[]] =>
    Array.isArray(e[1]),
  );

  it.each(lists)('%s is normalized (lower case, no ё) and compiles', (_name, words) => {
    expect(words.length).toBeGreaterThan(0);
    for (const w of words) {
      expect(w, w).toBe(w.toLowerCase());
      expect(w, w).not.toMatch(/ё|[’ʼ]/);
    }
    expect(() => compileWordList(words)).not.toThrow();
  });
});

describe('dsl', () => {
  it('`#` matches a number, optionally with a trailing plus', () => {
    const re = compileWordList(['в наличии # авто']);
    expect('в наличии 20 авто'.match(re)).toHaveLength(1);
    expect('в наличии 20+ авто'.match(re)).toHaveLength(1);
    expect('в наличии # авто'.match(re)).toBeNull();
  });
});

describe('literalToSource', () => {
  it('escapes metacharacters and keeps trailing wildcard', () => {
    expect(new RegExp(literalToSource('a.b')).test('axb')).toBe(false);
    expect(new RegExp(`^${literalToSource('газ*')}$`, 'u').test('газовый')).toBe(true);
  });
});
