import type { Context } from 'hono';
import { webhookCallback, type Bot } from 'grammy';
import type { BotFullInfo } from 'grammy/types';
import type { Env } from '../env';
import { createBot, type BotContext } from './bot';
import type { BotRepo } from './repo';
import { describeError } from './send';

export { createBot, guessLang, isAllowed, type BotContext, type BotEnv } from './bot';
export type { BotRepo, BotStatus, BotUser, FeedbackKind } from './repo';
export {
  formatDeal,
  buildDealKeyboard,
  markKeyboard,
  escapeHtml,
  type FormattedDeal,
} from './format';
export { parseCallbackData, encodeDealCallback, CALLBACK_DATA_MAX_BYTES } from './callbacks';
export { isQuietHour, kyivHour } from './quiet';
export { sendDeal, sendAlert, type SendApi, type SendResult, type DealRecipient } from './send';

export const SECRET_HEADER = 'X-Telegram-Bot-Api-Secret-Token';

export type BotRepoFactory = (env: Env) => BotRepo;

export interface WebhookHandlerOptions {
  /** Returns the repo for this request; null -> 503 (not wired yet). */
  repo: (env: Env) => BotRepo | null;
  /** Known bot info (tests); otherwise fetched once via getMe and cached per isolate. */
  botInfo?: BotFullInfo;
  /** Test hook, e.g. to install an API transformer instead of the network. */
  configureBot?: (bot: Bot<BotContext>) => void;
  now?: () => Date;
}

/** Constant-time string comparison (does not leak where strings differ). */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  const len = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

let cachedBotInfo: BotFullInfo | undefined;

export function createTelegramWebhookHandler(options: WebhookHandlerOptions) {
  return async function telegramWebhook(c: Context<{ Bindings: Env }>): Promise<Response> {
    const env = c.env;
    const secret = env.WEBHOOK_SECRET;
    if (!secret || !env.BOT_TOKEN) {
      console.error('[bot] WEBHOOK_SECRET or BOT_TOKEN is not configured');
      return c.text('not configured', 500);
    }
    const header = c.req.header(SECRET_HEADER);
    if (header === undefined || !safeEqual(header, secret)) {
      return c.text('unauthorized', 401);
    }

    const repo = options.repo(env);
    if (!repo) {
      console.error('[bot] BotRepo is not configured');
      return c.text('bot repo not configured', 503);
    }

    try {
      const botInfo = options.botInfo ?? cachedBotInfo;
      const bot = createBot(env, repo, {
        ...(botInfo ? { botInfo } : {}),
        ...(options.now ? { now: options.now } : {}),
      });
      options.configureBot?.(bot);
      const handle = webhookCallback(bot, 'hono', {
        secretToken: secret,
        onTimeout: 'return',
        timeoutMilliseconds: 25_000,
      });
      const res = await handle(c);
      if (!options.botInfo && bot.isInited()) cachedBotInfo = bot.botInfo;
      return res;
    } catch (err) {
      // Telegram will redeliver on 5xx (e.g. getMe or body parsing failed).
      console.error(`[bot] webhook failed: ${describeError(err)}`);
      return c.text('error', 500);
    }
  };
}

let repoFactory: BotRepoFactory | null = null;

/** Wires persistence for `handleTelegramWebhook` (called once by the orchestrator, T6). */
export function setBotRepoFactory(factory: BotRepoFactory | null): void {
  repoFactory = factory;
}

/** Telegram webhook handler mounted at POST /tg. */
export const handleTelegramWebhook = createTelegramWebhookHandler({
  repo: (env) => (repoFactory ? repoFactory(env) : null),
});
