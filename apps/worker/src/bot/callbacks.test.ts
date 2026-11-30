import { describe, expect, it } from 'vitest';
import { byteLength, encodeDealCallback, encodeLangCallback, parseCallbackData } from './callbacks';

describe('callback data', () => {
  it('encodes deal actions within 64 bytes', () => {
    expect(encodeDealCallback('fav', 'autoria:40155329')).toBe('fav:autoria:40155329');
    expect(byteLength('fav:autoria:40155329')).toBe(20);
    expect(encodeDealCallback('rs', `olx:${'1'.repeat(57)}`)).toHaveLength(64);
    expect(encodeDealCallback('rs', `olx:${'1'.repeat(58)}`)).toBeNull();
  });

  it('parses deal callbacks', () => {
    expect(parseCallbackData('fav:autoria:40155329')).toEqual({
      kind: 'deal',
      action: 'fav',
      listingId: 'autoria:40155329',
    });
    expect(parseCallbackData('ni:olx:IDabc-12_x')).toEqual({
      kind: 'deal',
      action: 'ni',
      listingId: 'olx:IDabc-12_x',
    });
    expect(parseCallbackData('rs:autoria:1')).toEqual({
      kind: 'deal',
      action: 'rs',
      listingId: 'autoria:1',
    });
  });

  it('parses lang callbacks', () => {
    expect(parseCallbackData(encodeLangCallback('uk'))).toEqual({ kind: 'lang', lang: 'uk' });
    expect(parseCallbackData('lang:ru')).toEqual({ kind: 'lang', lang: 'ru' });
    expect(parseCallbackData('lang:en')).toBeNull();
  });

  it('rejects garbage', () => {
    for (const bad of [
      undefined,
      '',
      'fav',
      'fav:',
      ':autoria:1',
      'del:autoria:1',
      'fav:autoria',
      'fav:autoria:',
      'fav:autoria:1 2',
      'fav:AUTORIA:1',
      `fav:autoria:${'1'.repeat(60)}`,
    ]) {
      expect(parseCallbackData(bad)).toBeNull();
    }
  });
});
