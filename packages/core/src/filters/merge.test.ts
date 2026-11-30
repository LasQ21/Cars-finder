import { describe, expect, it } from 'vitest';
import { mergeVerdicts } from './index';

describe('mergeVerdicts', () => {
  it('hides if any side hides and de-duplicates', () => {
    const v = mergeVerdicts(
      { hide: true, hideReasons: ['us_import'], flags: ['bargain_hint'], matched: ['copart'] },
      { hide: false, hideReasons: [], flags: ['bargain_hint'], matched: [] },
    );
    expect(v).toEqual({
      hide: true,
      hideReasons: ['us_import'],
      flags: ['bargain_hint'],
      matched: ['copart'],
    });
  });
});
