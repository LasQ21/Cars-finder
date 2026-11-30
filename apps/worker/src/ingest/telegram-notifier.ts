import { Api } from 'grammy';
import { sendAlert, sendDeal } from '../bot';
import type { Env } from '../env';
import type { Notifier } from './notifier';

/** Notifier backed by the Telegram Bot API (bot module, T4). */
export function createNotifier(env: Env): Notifier {
  const api = new Api(env.BOT_TOKEN);
  return {
    async sendDeal(user, deal, now) {
      const res = await sendDeal(
        api,
        { id: user.userId, lang: user.lang, quietHours: user.quietHours },
        deal,
        now,
      );
      if (res.status === 'failed') console.error(`[notify] user ${user.userId}: ${res.error}`);
      return res.status === 'sent' ? 'ok' : res.status === 'blocked' ? 'blocked' : 'error';
    },
    async sendAlert(text) {
      const res = await sendAlert(api, env.DEV_USER_ID, text);
      if (res.status !== 'sent') console.error('[alert] not delivered');
    },
  };
}
