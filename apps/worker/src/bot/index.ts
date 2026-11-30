import type { Context } from 'hono';
import type { Env } from '../env';

/** Telegram webhook handler. Implemented in T4 (bot-dev). */
export async function handleTelegramWebhook(c: Context<{ Bindings: Env }>): Promise<Response> {
  return c.text('not implemented', 501);
}
