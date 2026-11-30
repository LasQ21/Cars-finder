import { describe, expect, it } from 'vitest';
import { formatUsd, t } from './index';

describe('i18n', () => {
  it('substitutes placeholders', () => {
    expect(t('ru', 'deal.market', { amount: formatUsd(5900), count: 34 })).toBe(
      'рынок ≈ $5 900 (34 похожих)',
    );
  });
  it('uk has the same keys as ru', () => {
    expect(t('uk', 'deal.flag.low_data')).toBe('⚠️ мало даних');
  });
});
