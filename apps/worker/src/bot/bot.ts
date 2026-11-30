import type { Lang } from '@cars/shared/contracts';
import { t, type I18nKey } from '@cars/shared/i18n';
import { Bot, type Context } from 'grammy';
import type { BotFullInfo, InlineKeyboardMarkup } from 'grammy/types';
import { allowedUserIds, type Env } from '../env';
import { encodeLangCallback, parseCallbackData } from './callbacks';
import { markKeyboard } from './format';
import type { BotRepo, BotUser } from './repo';
import { describeError } from './send';
import { formatStatus } from './status';

export interface BotFlavor {
  /** Language of the current user (set by the user loader middleware). */
  lang: Lang;
  /** Stored user state (set by the user loader middleware). */
  user: BotUser;
}
export type BotContext = Context & BotFlavor;

export type BotEnv = Pick<Env, 'BOT_TOKEN' | 'ALLOWED_USER_IDS' | 'MINIAPP_URL'>;

export interface CreateBotOptions {
  /** Skips getMe on init when known (cached across requests or in tests). */
  botInfo?: BotFullInfo;
  now?: () => Date;
}

/** Telegram `language_code` -> our language. Default is ru. */
export function guessLang(languageCode: string | undefined): Lang {
  return languageCode?.toLowerCase().startsWith('uk') ? 'uk' : 'ru';
}

export function isAllowed(allowed: ReadonlySet<number>, userId: number | undefined): boolean {
  return userId !== undefined && allowed.has(userId);
}

function miniAppKeyboard(url: string, lang: Lang): InlineKeyboardMarkup | undefined {
  // web_app buttons require https; skip the button when misconfigured.
  if (!/^https:\/\//i.test(url)) return undefined;
  return { inline_keyboard: [[{ text: t(lang, 'bot.start.openApp'), web_app: { url } }]] };
}

function langKeyboard(): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: t('ru', 'bot.lang.ru'), callback_data: encodeLangCallback('ru') },
        { text: t('uk', 'bot.lang.uk'), callback_data: encodeLangCallback('uk') },
      ],
    ],
  };
}

function logError(where: string, err: unknown): void {
  // describeError never includes the bot token.
  console.error(`[bot] ${where}: ${describeError(err)}`);
}

/** Builds a bot instance with all handlers. Created per request in the Worker. */
export function createBot(
  env: BotEnv,
  repo: BotRepo,
  opts: CreateBotOptions = {},
): Bot<BotContext> {
  const bot = new Bot<BotContext>(
    env.BOT_TOKEN,
    opts.botInfo ? { botInfo: opts.botInfo } : undefined,
  );
  const allowed = allowedUserIds(env);
  const now = opts.now ?? (() => new Date());

  // Error boundary: swallow and log so Telegram does not redeliver the update forever.
  bot.use(async (ctx, next) => {
    try {
      await next();
    } catch (err) {
      logError(`update ${ctx.update.update_id} failed`, err);
    }
  });

  // Scope: only private messages and button presses from humans.
  bot.use(async (ctx, next) => {
    if (!ctx.message && !ctx.callbackQuery) return;
    if (ctx.chat && ctx.chat.type !== 'private') return;
    if (!ctx.from || ctx.from.is_bot) return;
    await next();
  });

  // Whitelist: strangers get a polite refusal and nothing else (no registration).
  bot.use(async (ctx, next) => {
    if (isAllowed(allowed, ctx.from?.id)) return next();
    const text = t(guessLang(ctx.from?.language_code), 'bot.access.denied');
    if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text });
    else await ctx.reply(text);
  });

  // User loader: /start (re)registers, everything else reuses stored settings.
  bot.use(async (ctx, next) => {
    const from = ctx.from!;
    const defaults = { lang: guessLang(from.language_code) };
    const isStart = /^\/start(@\w+)?(\s|$)/.test(ctx.message?.text ?? '');
    ctx.user = isStart
      ? await repo.ensureUser(from.id, defaults)
      : ((await repo.getSettings(from.id)) ?? (await repo.ensureUser(from.id, defaults)));
    ctx.lang = ctx.user.lang;
    await next();
  });

  const tr = (ctx: BotContext, key: I18nKey, vars?: Record<string, string | number>) =>
    t(ctx.lang, key, vars);

  bot.command('start', async (ctx) => {
    const keyboard = miniAppKeyboard(env.MINIAPP_URL, ctx.lang);
    await ctx.reply(
      `${tr(ctx, 'bot.start.welcome')}\n\n${tr(ctx, 'bot.help')}`,
      keyboard ? { reply_markup: keyboard } : {},
    );
  });

  bot.command('help', (ctx) => ctx.reply(tr(ctx, 'bot.help')));

  bot.command('lang', (ctx) =>
    ctx.reply(tr(ctx, 'bot.lang.choose'), { reply_markup: langKeyboard() }),
  );

  bot.command('pause', async (ctx) => {
    await repo.setPaused(ctx.from!.id, true);
    await ctx.reply(tr(ctx, 'bot.pause.done'));
  });

  bot.command('resume', async (ctx) => {
    await repo.setPaused(ctx.from!.id, false);
    await ctx.reply(tr(ctx, 'bot.resume.done'));
  });

  bot.command('status', async (ctx) => {
    const status = await repo.getStatus(ctx.from!.id);
    await ctx.reply(formatStatus(status, ctx.user, now()));
  });

  bot.on('callback_query:data', async (ctx) => {
    const data = ctx.callbackQuery.data;
    const userId = ctx.from.id;
    const payload = parseCallbackData(data);
    if (!payload) {
      await ctx.answerCallbackQuery({ text: tr(ctx, 'bot.cb.unknown') });
      return;
    }

    if (payload.kind === 'lang') {
      await repo.setLang(userId, payload.lang);
      ctx.lang = payload.lang;
      await ctx.answerCallbackQuery();
      await ctx
        .editMessageText(tr(ctx, 'bot.lang.set'))
        .catch((err) => logError('edit lang message', err));
      return;
    }

    let answer: I18nKey;
    try {
      switch (payload.action) {
        case 'fav':
          await repo.addFavorite(userId, payload.listingId);
          answer = 'bot.cb.fav';
          break;
        case 'ni':
          await repo.addFeedback(userId, payload.listingId, 'not_interested');
          answer = 'bot.cb.ni';
          break;
        case 'rs': {
          await repo.addFeedback(userId, payload.listingId, 'reseller');
          const { blocked } = await repo.blockSellerByListing(userId, payload.listingId);
          answer = blocked ? 'bot.cb.rs' : 'bot.cb.rsNoSeller';
          break;
        }
      }
    } catch (err) {
      logError(`callback ${payload.action}`, err);
      await ctx.answerCallbackQuery({ text: tr(ctx, 'bot.cb.error') });
      return;
    }

    await ctx.answerCallbackQuery({ text: tr(ctx, answer) });
    const markup = ctx.callbackQuery.message?.reply_markup;
    if (markup) {
      const next = markKeyboard(markup, data, ctx.lang);
      if (JSON.stringify(next) !== JSON.stringify(markup)) {
        await ctx
          .editMessageReplyMarkup({ reply_markup: next })
          .catch((err) => logError('edit keyboard', err));
      }
    }
  });

  // Anything else from an allowed user: show the command list.
  bot.on('message', (ctx) => ctx.reply(tr(ctx, 'bot.help')));

  return bot;
}
