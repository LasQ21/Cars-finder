import { z } from 'zod';
import { ListingSchema, SourceSchema } from './listing';
import { FilterVerdictSchema } from './verdict';

/**
 * Batch sent by the home collector to the Worker: POST /ingest,
 * `Authorization: Bearer <INGEST_TOKEN>`, body ≤ 1 MB.
 * An empty `listings` array is a heartbeat.
 */
export const IngestBatchSchema = z.object({
  collectorId: z.string().min(1).max(64),
  sentAt: z.string().datetime({ offset: true }),
  source: SourceSchema,
  /**
   * `backfill`: one-off bootstrap of the price base. The Worker only stores the
   * listings (for market medians): no pricing, no notifications, no heartbeat.
   */
  mode: z.enum(['live', 'backfill']).optional(),
  /**
   * New listings plus already-seen ones whose price changed. Fields the collector
   * could not fetch are null; the Worker never overwrites stored values with null.
   */
  listings: z
    .array(z.object({ listing: ListingSchema, textVerdict: FilterVerdictSchema }))
    .max(50),
  stats: z.object({
    pagesFetched: z.number().int().nonnegative(),
    httpErrors: z.number().int().nonnegative(),
    parsedCards: z.number().int().nonnegative(),
    /** Search pages that failed to parse (site markup changed). */
    parseErrors: z.number().int().nonnegative().optional(),
  }),
});
export type IngestBatch = z.infer<typeof IngestBatchSchema>;

export const IngestResponseSchema = z.object({
  accepted: z.number().int().nonnegative(),
  newIds: z.array(z.string()),
});
export type IngestResponse = z.infer<typeof IngestResponseSchema>;

export const INGEST_MAX_BYTES = 1_000_000;
