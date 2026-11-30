import { z } from 'zod';

export const SearchParamsSchema = z.object({
  id: z.string(),
  ownerUserId: z.number().int(),
  enabled: z.boolean(),
  name: z.string().max(64),
  /** Empty array = any make. Empty `models` = any model of that make. */
  makes: z.array(z.object({ make: z.string(), models: z.array(z.string()) })),
  yearFrom: z.number().int().optional(),
  yearTo: z.number().int().optional(),
  priceFrom: z.number().int().optional(),
  priceTo: z.number().int().optional(),
  mileageToKkm: z.number().int().optional(),
  gearbox: z.array(z.string()).optional(),
  fuel: z.array(z.string()).optional(),
  minProfitUsd: z.number().int().nonnegative(),
});
export type SearchParams = z.infer<typeof SearchParamsSchema>;
