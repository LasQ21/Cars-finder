/** Bot + deal notification strings (ru). Owned by bot-dev (T4). */
export const botRu = {
  // Access and onboarding
  'bot.start.welcome': 'Привет! Буду присылать свежие выгодные авто по Харькову и области.',
  'bot.start.openApp': '📱 Открыть Cars Finder',
  'bot.access.denied': 'Извините, это приватный бот.',
  'bot.help':
    'Команды:\n/start — начать\n/lang — язык\n/pause — приостановить уведомления\n/resume — возобновить уведомления\n/status — состояние',

  // /lang
  'bot.lang.choose': 'Выберите язык:',
  'bot.lang.ru': 'Русский',
  'bot.lang.uk': 'Українська',
  'bot.lang.set': 'Готово, язык — русский.',

  // /pause, /resume
  'bot.pause.done': '⏸ Уведомления приостановлены. /resume — возобновить.',
  'bot.resume.done': '▶️ Уведомления снова включены.',

  // /status
  'bot.status.title': '📊 Состояние',
  'bot.status.heartbeat': '✅ Сборщик на связи: {ago}',
  'bot.status.heartbeatStale': '⚠️ Сборщик молчит, последний сигнал: {ago}',
  'bot.status.heartbeatNever': '⚠️ Сборщик ещё не выходил на связь',
  'bot.status.ago.justNow': 'только что',
  'bot.status.ago.minutes': '{n} мин назад',
  'bot.status.ago.hours': '{h} ч {m} мин назад',
  'bot.status.ago.days': '{n} дн назад',
  'bot.status.listings24h': 'Объявлений за сутки: {count}',
  'bot.status.deals24h': 'Находок для вас за сутки: {count}',
  'bot.status.paused': '⏸ Уведомления на паузе',
  'bot.status.active': '▶️ Уведомления включены',
  'bot.status.quiet': '🌙 Тихие часы: {from}:00–{to}:00 (Киев), без звука',
  'bot.status.quietOff': '🌙 Тихие часы выключены',

  // Deal button callbacks
  'bot.cb.fav': 'Добавлено в избранное ⭐',
  'bot.cb.ni': 'Отмечено: не интересно',
  'bot.cb.rs': 'Продавец помечен как перекуп, его объявления больше не придут',
  'bot.cb.rsNoSeller': 'Отмечено как перекуп (продавца определить не удалось)',
  'bot.cb.error': 'Не получилось, попробуйте ещё раз',
  'bot.cb.unknown': 'Эта кнопка устарела',

  // Deal notification
  'deal.price': '💵 ${amount}',
  'deal.mileage': '{km} тыс. км',
  'deal.mileageUnknown': 'пробег не указан',
  'deal.profitBeforeRepair': '💰 ≈ +${amount} до ремонта',
  'deal.lossBeforeRepair': '💰 ≈ −${amount} до ремонта',
  'deal.market': 'рынок ≈ ${amount} ({count} похожих)',
  'deal.marketUnknown': 'рынок: нет оценки',
  'deal.flag.possible_repair': '⚠️ возможен ремонт',
  'deal.flag.low_data': '⚠️ мало данных',
  'deal.flag.bargain_hint': '🤝 торг',
  'deal.source.autoria': 'AUTO.RIA',
  'deal.source.olx': 'OLX',
  'deal.btn.open': '🔗 Открыть',
  'deal.btn.fav': '⭐ В избранное',
  'deal.btn.favDone': '⭐ В избранном ✓',
  'deal.btn.ni': '👎 Не интересно',
  'deal.btn.niDone': '👎 Не интересно ✓',
  'deal.btn.rs': '🚫 Перекуп',
  'deal.btn.rsDone': '🚫 Перекуп ✓',
} as const;
