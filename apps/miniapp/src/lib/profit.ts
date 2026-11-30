import { netProfitUsd, type FavoriteDto } from '@cars/shared/contracts';

export type FavoriteMoney = Pick<
  FavoriteDto,
  'repairEstimateUsd' | 'buyPriceUsd' | 'repairActualUsd' | 'sellPriceUsd'
>;

export interface FavoriteProfit {
  /** Profit before repair; recomputed with the real purchase price once it is known. */
  beforeRepairUsd: number | null;
  /** Repair amount used for "net": actual if known, else the estimate. */
  repairUsd: number | null;
  /** "чистыми": before repair minus repair; null until a repair amount is entered. */
  netUsd: number | null;
  /** Real result after the sale: sold − bought − actual repair. */
  realUsd: number | null;
}

/**
 * Money summary for a favorite.
 * - The deal's profit-before-repair assumes the asking price; if the car was bought
 *   for less/more, the difference is added/subtracted.
 * - "Net" uses netProfitUsd from contracts with the best known repair amount.
 */
export function favoriteProfit(
  deal: Pick<FavoriteDto['deal'], 'listing' | 'price'>,
  money: FavoriteMoney,
): FavoriteProfit {
  const base = deal.price.profitBeforeRepairUsd;
  const beforeRepairUsd =
    base !== null && money.buyPriceUsd !== null
      ? base + (deal.listing.priceUsd - money.buyPriceUsd)
      : base;
  const repairUsd = money.repairActualUsd ?? money.repairEstimateUsd;
  const netUsd = repairUsd === null ? null : netProfitUsd(beforeRepairUsd, repairUsd);
  const realUsd =
    money.sellPriceUsd !== null && money.buyPriceUsd !== null
      ? money.sellPriceUsd - money.buyPriceUsd - (money.repairActualUsd ?? 0)
      : null;
  return { beforeRepairUsd, repairUsd, netUsd, realUsd };
}
