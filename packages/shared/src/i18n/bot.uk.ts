import type { botRu } from './bot.ru';

/** Bot + deal notification strings (uk). Owned by bot-dev (T4). */
export const botUk: Record<keyof typeof botRu, string> = {
  'bot.start.welcome': 'Привіт! Надсилатиму свіжі вигідні авто по Харкову та області.',
  'bot.access.denied': 'Вибачте, це приватний бот.',
  'deal.profitBeforeRepair': '💰 ≈ +${amount} до ремонту',
  'deal.market': 'ринок ≈ ${amount} ({count} схожих)',
  'deal.flag.possible_repair': '⚠️ можливий ремонт',
  'deal.flag.low_data': '⚠️ мало даних',
  'deal.flag.bargain_hint': '🤝 торг',
};
