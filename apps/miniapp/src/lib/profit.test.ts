import { describe, expect, it } from 'vitest';
import { createMockDeals } from '../mocks/data';
import { favoriteProfit, type FavoriteMoney } from './profit';

const deal = createMockDeals(new Date('2026-11-30T12:00:00Z')).find(
  (d) => d.listing.externalId === '38912201',
)!; // Accent: price 4300, market 5350, base costs 150 -> +900 before repair

const empty: FavoriteMoney = {
  repairEstimateUsd: null,
  buyPriceUsd: null,
  repairActualUsd: null,
  sellPriceUsd: null,
};

describe('favoriteProfit', () => {
  it('has only "before repair" until repair is entered', () => {
    expect(favoriteProfit(deal, empty)).toEqual({
      beforeRepairUsd: 900,
      repairUsd: null,
      netUsd: null,
      realUsd: null,
    });
  });

  it('net = before repair − repair estimate', () => {
    expect(favoriteProfit(deal, { ...empty, repairEstimateUsd: 250 }).netUsd).toBe(650);
  });

  it('actual repair overrides the estimate', () => {
    const p = favoriteProfit(deal, { ...empty, repairEstimateUsd: 250, repairActualUsd: 400 });
    expect(p.repairUsd).toBe(400);
    expect(p.netUsd).toBe(500);
  });

  it('a lower purchase price raises the expected profit', () => {
    const p = favoriteProfit(deal, { ...empty, buyPriceUsd: 4000, repairEstimateUsd: 250 });
    expect(p.beforeRepairUsd).toBe(1200);
    expect(p.netUsd).toBe(950);
  });

  it('real profit after the sale = sold − bought − actual repair', () => {
    const p = favoriteProfit(deal, {
      repairEstimateUsd: 250,
      buyPriceUsd: 4000,
      repairActualUsd: 300,
      sellPriceUsd: 5400,
    });
    expect(p.realUsd).toBe(1100);
  });

  it('net can be negative and stays null without a market price', () => {
    expect(favoriteProfit(deal, { ...empty, repairEstimateUsd: 1500 }).netUsd).toBe(-600);
    const noMarket = { ...deal, price: { ...deal.price, profitBeforeRepairUsd: null } };
    expect(favoriteProfit(noMarket, { ...empty, repairEstimateUsd: 100 }).netUsd).toBeNull();
  });
});
