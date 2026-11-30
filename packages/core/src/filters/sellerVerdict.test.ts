import { RESELLER_MIN_LISTINGS } from '@cars/shared/contracts';
import { describe, expect, it } from 'vitest';
import { mergeVerdicts, sellerVerdict, textVerdict } from './index';
import { SELLER_A, SELLER_B, makeListing } from './__fixtures__/listing';

const none = new Set<string>();

describe('sellerVerdict', () => {
  // prettier-ignore
  const cases: [name: string, overrides: Parameters<typeof makeListing>[0], listings: number, blocked: ReadonlySet<string>, reasons: string[]][] = [
    ['private seller, 1 car', {}, 1, none, []],
    ['private seller, 2 cars (below threshold)', {}, RESELLER_MIN_LISTINGS - 1, none, []],
    ['3 cars in 60 days → reseller_seller', {}, RESELLER_MIN_LISTINGS, none, ['reseller_seller']],
    ['many cars → reseller_seller', {}, 12, none, ['reseller_seller']],
    ['dealer flag', { isDealer: true }, 1, none, ['dealer']],
    ['dealer unknown (null) is not hidden', { isDealer: null }, 1, none, []],
    ['blocked seller', {}, 1, new Set([SELLER_A]), ['blocked_seller']],
    ['other seller blocked', {}, 1, new Set([SELLER_B]), []],
    ['blocked + reseller + dealer', { isDealer: true }, 5, new Set([SELLER_A]), ['dealer', 'blocked_seller', 'reseller_seller']],
    ['no sellerKey: count and block list ignored', { sellerKey: null }, 9, new Set([SELLER_A]), []],
  ];

  it.each(cases)('%s', (_name, overrides, sellerListings60d, blockedSellers, reasons) => {
    const v = sellerVerdict(makeListing(overrides), { sellerListings60d, blockedSellers });
    expect([...v.hideReasons].sort()).toEqual([...reasons].sort());
    expect(v.hide).toBe(reasons.length > 0);
    expect(v.flags).toEqual([]);
  });

  it('records the listing count in matched', () => {
    const v = sellerVerdict(makeListing(), { sellerListings60d: 4, blockedSellers: none });
    expect(v.matched).toEqual(['reseller_seller:listings60d=4']);
  });

  it('merges with textVerdict without duplicating dealer', () => {
    const l = makeListing({ isDealer: true, description: 'Торг' });
    const v = mergeVerdicts(
      textVerdict(l),
      sellerVerdict(l, { sellerListings60d: 1, blockedSellers: none }),
    );
    expect(v.hideReasons).toEqual(['dealer']);
    expect(v.flags).toEqual(['bargain_hint']);
    expect(v.matched).toEqual(['dealer:field:isDealer', 'bargain_hint:торг']);
  });
});
