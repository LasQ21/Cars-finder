import { z } from 'zod';
import type { Listing } from './listing';

export const HideReasonSchema = z.enum([
  'us_import',
  'dealer',
  'reseller_seller',
  'reseller_words',
  'severe_problem',
  'blocked_seller',
  /** A user-defined stop word matched. */
  'custom_stop_word',
  /** Price below half of the market: almost always wrecked, for parts, or a scam. */
  'suspicious_price',
]);
export type HideReason = z.infer<typeof HideReasonSchema>;

export const FlagReasonSchema = z.enum(['possible_repair', 'bargain_hint', 'low_data', 'too_cheap']);
export type FlagReason = z.infer<typeof FlagReasonSchema>;

export const FilterVerdictSchema = z.object({
  hide: z.boolean(),
  hideReasons: z.array(HideReasonSchema),
  flags: z.array(FlagReasonSchema),
  /** Which words/rules fired, for debugging. */
  matched: z.array(z.string()),
});
export type FilterVerdict = z.infer<typeof FilterVerdictSchema>;

export const EMPTY_VERDICT: FilterVerdict = Object.freeze({
  hide: false,
  hideReasons: [],
  flags: [],
  matched: [],
}) as FilterVerdict;

export interface PriceEstimate {
  marketPriceUsd: number | null;
  sampleSize: number;
  method: 'own_median' | 'wide_median' | 'none';
  /** market − price − baseCosts; repair cost is unknown at notification time. */
  profitBeforeRepairUsd: number | null;
}

export interface Deal {
  listing: Listing;
  verdict: FilterVerdict;
  price: PriceEstimate;
}
