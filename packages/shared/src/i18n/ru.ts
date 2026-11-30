/** Russian is the default UI language. Keys are shared with uk.ts. */
export const ru = {
  'common.appName': 'Cars Finder',
  'bot.start.welcome': 'Привет! Буду присылать свежие выгодные авто по Харькову и области.',
  'bot.access.denied': 'Извините, это приватный бот.',
  'deal.profitBeforeRepair': '💰 ≈ +${amount} до ремонта',
  'deal.market': 'рынок ≈ ${amount} ({count} похожих)',
  'deal.flag.possible_repair': '⚠️ возможен ремонт',
  'deal.flag.low_data': '⚠️ мало данных',
  'deal.flag.bargain_hint': '🤝 торг',
} as const;

export type I18nKey = keyof typeof ru;
