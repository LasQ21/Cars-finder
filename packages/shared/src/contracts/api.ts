import { z } from 'zod';
import { ListingSchema } from './listing';
import { FilterVerdictSchema } from './verdict';

/** Mini App API. Auth: `Authorization: tma <initData>`. Finalized in wave 3 (T8). */

export const PriceEstimateSchema = z.object({
  marketPriceUsd: z.number().int().nullable(),
  sampleSize: z.number().int().nonnegative(),
  method: z.enum(['own_median', 'wide_median', 'none']),
  profitBeforeRepairUsd: z.number().int().nullable(),
});

export const DealDtoSchema = z.object({
  listing: ListingSchema,
  verdict: FilterVerdictSchema,
  price: PriceEstimateSchema,
  notifiedAt: z.string(),
  favorite: z.boolean(),
});
export type DealDto = z.infer<typeof DealDtoSchema>;

export const DealsQuerySchema = z.object({
  sort: z.enum(['profit', 'fresh']).default('fresh'),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type DealsQuery = z.infer<typeof DealsQuerySchema>;

export const DealsResponseSchema = z.object({
  items: z.array(DealDtoSchema),
  nextCursor: z.string().nullable(),
});
export type DealsResponse = z.infer<typeof DealsResponseSchema>;

export const FavoriteStatusSchema = z.enum(['new', 'called', 'viewed', 'bought', 'rejected', 'sold']);
export type FavoriteStatus = z.infer<typeof FavoriteStatusSchema>;

export const FavoriteDtoSchema = z.object({
  deal: DealDtoSchema,
  status: FavoriteStatusSchema,
  note: z.string().max(2000),
  repairEstimateUsd: z.number().int().nonnegative().nullable(),
  buyPriceUsd: z.number().int().nonnegative().nullable(),
  repairActualUsd: z.number().int().nonnegative().nullable(),
  sellPriceUsd: z.number().int().nonnegative().nullable(),
  updatedAt: z.string(),
});
export type FavoriteDto = z.infer<typeof FavoriteDtoSchema>;

export const FavoriteUpdateSchema = FavoriteDtoSchema.pick({
  status: true,
  note: true,
  repairEstimateUsd: true,
  buyPriceUsd: true,
  repairActualUsd: true,
  sellPriceUsd: true,
}).partial();
export type FavoriteUpdate = z.infer<typeof FavoriteUpdateSchema>;

export const MarketQuerySchema = z.object({
  make: z.string(),
  model: z.string(),
  year: z.coerce.number().int(),
});
export const MarketResponseSchema = z.object({
  medianUsd: z.number().int().nullable(),
  sampleSize: z.number().int(),
  activeListings: z.number().int(),
  history: z.array(z.object({ week: z.string(), medianUsd: z.number().int() })),
});
export type MarketResponse = z.infer<typeof MarketResponseSchema>;

/** Net profit shown in favorites once repair is known. */
export function netProfitUsd(profitBeforeRepairUsd: number | null, repairUsd: number | null): number | null {
  if (profitBeforeRepairUsd === null) return null;
  return profitBeforeRepairUsd - (repairUsd ?? 0);
}

export type MarketQuery = z.infer<typeof MarketQuerySchema>;

/** GET /api/favorites */
export const FavoritesResponseSchema = z.array(FavoriteDtoSchema);
export type FavoritesResponse = z.infer<typeof FavoritesResponseSchema>;

/**
 * GET /api/catalog: makes/models seen in the listings base recently, most listed
 * first. Keys are the same slugs as Listing.make / Listing.model.
 */
export const CatalogResponseSchema = z.array(
  z.object({
    make: z.string(),
    count: z.number().int().nonnegative(),
    models: z.array(z.object({ model: z.string(), count: z.number().int().nonnegative() })),
  }),
);
export type CatalogResponse = z.infer<typeof CatalogResponseSchema>;
