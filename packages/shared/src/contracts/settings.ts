import { z } from 'zod';

export const LangSchema = z.enum(['ru', 'uk']);
export type Lang = z.infer<typeof LangSchema>;

export const UserSettingsSchema = z.object({
  userId: z.number().int(),
  lang: LangSchema,
  /** Registration, wash/polish, haggling reserve. */
  baseCostsUsd: z.number().int().nonnegative(),
  minProfitUsd: z.number().int().nonnegative(),
  /** Hours in Europe/Kyiv; during quiet hours messages are sent silently, never delayed. */
  quietHours: z
    .object({ from: z.number().int().min(0).max(23), to: z.number().int().min(0).max(23) })
    .nullable(),
});
export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const DEFAULT_SETTINGS: Omit<UserSettings, 'userId'> = {
  lang: 'ru',
  baseCostsUsd: 150,
  minProfitUsd: 800,
  quietHours: { from: 23, to: 7 },
};

export const TIMEZONE = 'Europe/Kyiv';
export const RESELLER_MIN_LISTINGS = 3;
export const RESELLER_WINDOW_DAYS = 60;

/** Body of PUT /api/settings. */
export const SettingsUpdateSchema = UserSettingsSchema.omit({ userId: true }).partial();
export type SettingsUpdate = z.infer<typeof SettingsUpdateSchema>;
