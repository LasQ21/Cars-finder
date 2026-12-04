import type { botRu } from './bot.ru';

/** Bot + deal notification strings (uk). Owned by bot-dev (T4). */
export const botUk: Record<keyof typeof botRu, string> = {
  // Access and onboarding
  'bot.start.welcome': 'Привіт! Надсилатиму свіжі вигідні авто по Харкову та області.',
  'bot.start.openApp': '📱 Відкрити Cars Finder',
  'bot.access.denied': 'Вибачте, це приватний бот.',
  'bot.help':
    'Команди:\n/start — почати\n/lang — мова\n/pause — призупинити сповіщення\n/resume — відновити сповіщення\n/status — стан',

  // /lang
  'bot.lang.choose': 'Оберіть мову:',
  'bot.lang.ru': 'Русский',
  'bot.lang.uk': 'Українська',
  'bot.lang.set': 'Готово, мова — українська.',

  // /pause, /resume
  'bot.pause.done': '⏸ Сповіщення призупинено. /resume — відновити.',
  'bot.resume.done': '▶️ Сповіщення знову увімкнено.',

  // /status
  'bot.status.title': '📊 Стан',
  'bot.status.heartbeat': '✅ Збирач на зв’язку: {ago}',
  'bot.status.heartbeatStale': '⚠️ Збирач мовчить, останній сигнал: {ago}',
  'bot.status.heartbeatNever': '⚠️ Збирач ще не виходив на зв’язок',
  'bot.status.ago.justNow': 'щойно',
  'bot.status.ago.minutes': '{n} хв тому',
  'bot.status.ago.hours': '{h} год {m} хв тому',
  'bot.status.ago.days': '{n} дн тому',
  'bot.status.listings24h': 'Оголошень за добу: {count}',
  'bot.status.deals24h': 'Знахідок для вас за добу: {count}',
  'bot.status.paused': '⏸ Сповіщення на паузі',
  'bot.status.active': '▶️ Сповіщення увімкнено',
  'bot.status.quiet': '🌙 Тихі години: {from}:00–{to}:00 (Київ), без звуку',
  'bot.status.quietOff': '🌙 Тихі години вимкнено',

  // Deal button callbacks
  'bot.cb.fav': 'Додано в обране ⭐',
  'bot.cb.ni': 'Позначено: не цікаво',
  'bot.cb.rs': 'Продавця позначено як перекупа, його оголошення більше не надходитимуть',
  'bot.cb.rsNoSeller': 'Позначено як перекуп (продавця визначити не вдалося)',
  'bot.cb.error': 'Не вийшло, спробуйте ще раз',
  'bot.cb.unknown': 'Ця кнопка застаріла',

  // Deal notification
  'deal.price': '💵 ${amount}',
  'deal.mileage': '{km} тис. км',
  'deal.mileageUnknown': 'пробіг не вказано',
  'deal.profitBeforeRepair': '💰 ≈ +${amount} до ремонту',
  'deal.lossBeforeRepair': '💰 ≈ −${amount} до ремонту',
  'deal.market': 'ринок ≈ ${amount} ({count} схожих)',
  'deal.marketUnknown': 'ринок: немає оцінки',
  'deal.flag.possible_repair': '⚠️ можливий ремонт',
  'deal.flag.too_cheap': '🚩 підозріло дешево — перевір, чи не бита',
  'deal.flag.low_data': '⚠️ оцінка приблизна (роки ±2) — звір «Схожі»',
  'deal.flag.bargain_hint': '🤝 торг',
  'deal.source.autoria': 'AUTO.RIA',
  'deal.source.olx': 'OLX',
  'deal.source.rst': 'RST',
  'deal.btn.open': '🔗 Відкрити',
  'deal.btn.similar': '📊 Схожі',
  'deal.fuel.petrol': 'Бензин',
  'deal.fuel.gas_petrol': 'Газ/бензин',
  'deal.fuel.gas': 'Газ',
  'deal.fuel.diesel': 'Дизель',
  'deal.fuel.hybrid': 'Гібрид',
  'deal.fuel.electric': 'Електро',
  'deal.gearbox.manual': 'механіка',
  'deal.gearbox.automatic': 'автомат',
  'deal.gearbox.robot': 'робот',
  'deal.gearbox.cvt': 'варіатор',
  'deal.body.sedan': 'седан',
  'deal.body.hatchback': 'хетчбек',
  'deal.body.wagon': 'універсал',
  'deal.body.liftback': 'ліфтбек',
  'deal.body.suv': 'позашляховик',
  'deal.body.minivan': 'мінівен',
  'deal.body.coupe': 'купе',
  'deal.body.convertible': 'кабріолет',
  'deal.body.pickup': 'пікап',
  'deal.body.van': 'фургон',
  'deal.btn.fav': '⭐ В обране',
  'deal.btn.favDone': '⭐ В обраному ✓',
  'deal.btn.ni': '👎 Не цікаво',
  'deal.btn.niDone': '👎 Не цікаво ✓',
  'deal.btn.rs': '🚫 Перекуп',
  'deal.btn.rsDone': '🚫 Перекуп ✓',
};
