import type { Deal, UserSettings } from '@cars/shared/contracts';

export type SendOutcome = 'ok' | 'blocked' | 'error';

/** Outbound messaging, implemented on top of the bot module (T4). Mocked in tests. */
export interface Notifier {
  sendDeal(user: UserSettings, deal: Deal, now: Date): Promise<SendOutcome>;
  sendAlert(text: string): Promise<void>;
}
