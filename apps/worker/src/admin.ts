import type { Context } from 'hono';
import { Api } from 'grammy';
import type { Env } from './env';
import { bearerMatches } from './ingest/auth';
import { describeError } from './bot/send';

/**
 * POST /admin/setup — registers the Telegram webhook (with secret token) and bot
 * commands, using the BOT_TOKEN stored in Worker secrets. Auth: Bearer INGEST_TOKEN.
 */
export async function handleAdminSetup(c: Context<{ Bindings: Env }>): Promise<Response> {
  if (!bearerMatches(c.req.header('Authorization'), c.env.INGEST_TOKEN)) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const api = new Api(c.env.BOT_TOKEN);
  const url = new URL('/tg', c.req.url).toString();
  try {
    await api.setWebhook(url, {
      secret_token: c.env.WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true,
    });
    const commands = {
      ru: [
        { command: 'start', description: 'Начать' },
        { command: 'status', description: 'Состояние сборщика' },
        { command: 'pause', description: 'Пауза уведомлений' },
        { command: 'resume', description: 'Включить уведомления' },
        { command: 'lang', description: 'Язык / Мова' },
      ],
      uk: [
        { command: 'start', description: 'Почати' },
        { command: 'status', description: 'Стан збирача' },
        { command: 'pause', description: 'Пауза сповіщень' },
        { command: 'resume', description: 'Увімкнути сповіщення' },
        { command: 'lang', description: 'Мова / Язык' },
      ],
    };
    await api.setMyCommands(commands.ru);
    await api.setMyCommands(commands.uk, { language_code: 'uk' });
    if (c.env.MINIAPP_URL.startsWith('https://')) {
      await api.setChatMenuButton({
        menu_button: { type: 'web_app', text: 'Cars Finder', web_app: { url: c.env.MINIAPP_URL } },
      });
    }
    const info = await api.getWebhookInfo();
    return c.json({ ok: true, webhook: info.url, pending: info.pending_update_count });
  } catch (err) {
    return c.json({ ok: false, error: describeError(err) }, 502);
  }
}
