import { z } from 'zod';

/** `rst` = RST.ua (third marketplace; its collector parser is opt-in, see apps/collector). */
export const SourceSchema = z.enum(['autoria', 'olx', 'rst']);
export type Source = z.infer<typeof SourceSchema>;

/** A marketplace listing normalized to one shape regardless of source. */
export const ListingSchema = z.object({
  /** `${source}:${externalId}` */
  id: z.string().min(3),
  source: SourceSchema,
  externalId: z.string().min(1),
  url: z.string().url(),
  title: z.string(),
  /** Normalized, lower-case latin, e.g. "hyundai" / "accent". */
  make: z.string(),
  model: z.string(),
  generation: z.string().nullable(),
  year: z.number().int().min(1950).max(2100),
  /** Thousands of km, as AUTO.RIA shows it ("180 тис. км" -> 180). */
  mileageKkm: z.number().int().nonnegative().nullable(),
  /** Whole US dollars. */
  priceUsd: z.number().int().positive(),
  fuel: z.string().nullable(),
  engineL: z.number().positive().nullable(),
  gearbox: z.string().nullable(),
  /** Normalized body type (see BODY_TYPES); optional for older collectors. */
  bodyType: z.string().nullable().optional(),
  city: z.string().nullable(),
  regionId: z.number().int().nullable(),
  description: z.string(),
  photos: z.array(z.string().url()),
  /** Raw site badges: "Торг", "Перевірений VIN", ... */
  badges: z.array(z.string()),
  /** sha256 of a stable seller id or phone; never the raw value. */
  sellerKey: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  isDealer: z.boolean().nullable(),
  /** Country the car was imported from, if the site exposes it. */
  importedFrom: z.string().nullable(),
  hasAccident: z.boolean().nullable(),
  vin: z.string().nullable(),
  plate: z.string().nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  fetchedAt: z.string().datetime({ offset: true }),
});
export type Listing = z.infer<typeof ListingSchema>;

/**
 * Normalized values for `Listing.gearbox` / `Listing.fuel` that collectors must emit
 * when they recognise the site's wording (otherwise keep the raw string).
 * Search filters and the Mini App use the same values.
 */
export const GEARBOXES = ['manual', 'automatic', 'robot', 'cvt'] as const;
export type Gearbox = (typeof GEARBOXES)[number];
export const FUELS = ['petrol', 'gas_petrol', 'gas', 'diesel', 'hybrid', 'electric'] as const;
export type Fuel = (typeof FUELS)[number];

export const BODY_TYPES = [
  'sedan',
  'hatchback',
  'wagon',
  'liftback',
  'suv',
  'minivan',
  'coupe',
  'convertible',
  'pickup',
  'van',
] as const;
export type BodyType = (typeof BODY_TYPES)[number];
