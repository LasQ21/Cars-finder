import type { Env } from '../env';
import type { Notifier } from './notifier';

/**
 * Telegram-backed notifier. Placeholder until the bot module (T4) is merged;
 * then it delegates to the bot's sendDeal/sendAlert.
 */
export function createNotifier(_env: Env): Notifier {
  return {
    async sendDeal() {
      return 'error';
    },
    async sendAlert(text) {
      console.warn('[alert]', text);
    },
  };
}
