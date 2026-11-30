# План виконання: оркестратор + субагенти

Продуктові вимоги — `docs/PLAN.md`. Правила для всіх агентів — `CLAUDE.md`.
Архітектура — **варіант Б**: збирач оголошень працює вдома (Node.js), бот,
Mini App і БД — на Cloudflare.

## 0. Ролі

| Агент | Файл визначення | Відповідає за |
|---|---|---|
| **Оркестратор** (головна сесія) | — | Каркас, контракти, схема БД, Worker-інтеграція, мердж, рішення |
| `source-adapter` | `.claude/agents/source-adapter.md` | Збирач: парсери AUTO.RIA / OLX, цикл опитування, відправка в Worker |
| `domain-logic` | `.claude/agents/domain-logic.md` | Фільтри, ринкова ціна, дублі, зниження цін (`packages/core`) |
| `bot-dev` | `.claude/agents/bot-dev.md` | Telegram-бот: webhook, доступ, сповіщення, кнопки |
| `miniapp-dev` | `.claude/agents/miniapp-dev.md` | Mini App (React) |
| `qa-reviewer` | `.claude/agents/qa-reviewer.md` | Рев'ю, тести, безпека, ліміти CF, ввічливість збирача |

Кожен субагент запускається з `isolation: "worktree"` і промптом із розділу 5.
Оркестратор мерджить гілки по черзі після кожної хвилі.

## 1. Структура репозиторію

```
apps/
  collector/                    # Node 20, працює вдома            [source-adapter]
    src/
      main.ts                   # цикл: poll → parse → filter → send
      config.ts                 # .env: INGEST_URL, INGEST_TOKEN, інтервали
      http.ts                   # fetch з UA, таймаутом, backoff
      state.ts                  # останні побачені id (JSON-файл)
      sources/autoria/          # парсер сторінки пошуку + оголошення
      sources/olx/              # хвиля 4
      sender.ts                 # POST /ingest пачками, ретраї, буфер офлайн
    __fixtures__/               # збережені HTML (урізані)
    deploy/                     # pm2 / systemd / Termux інструкції
  worker/                       # Cloudflare Worker
    src/
      index.ts                  # Hono: /ingest, /tg, /api/*, scheduled() [оркестратор]
      env.ts                    #                                      [оркестратор]
      ingest/                   # прийом пачок → D1 → pricing → notify [оркестратор]
      bot/                      # grammY                               [bot-dev]
      api/                      # REST для Mini App                    [оркестратор, хвиля 3]
      db/                       # репозиторії D1                       [оркестратор]
    migrations/                 # D1 SQL                               [оркестратор]
    wrangler.toml
  miniapp/                      # React + Vite                         [miniapp-dev]
packages/
  shared/src/
    contracts/                  # типи + zod                           [оркестратор]
    i18n/bot.{ru,uk}.ts         # рядки бота                         [bot-dev]
    i18n/app.{ru,uk}.ts         # рядки Mini App                     [miniapp-dev]
  core/src/                     # чиста доменна логіка, Node + Worker  [domain-logic]
    filters/
    pricing/
    keywords/                   # стоп-слова рос/укр
    dedupe/                     # хвиля 4
```

## 2. Контракти (оркестратор, хвиля 0)

`packages/shared/src/contracts/listing.ts`
```ts
export type Source = 'autoria' | 'olx';

export interface Listing {
  id: string;                  // `${source}:${externalId}`
  source: Source;
  externalId: string;
  url: string;
  title: string;
  make: string; model: string; // нормалізовані, lower-case latin
  generation: string | null;
  year: number;
  mileageKkm: number | null;   // тисячі км
  priceUsd: number;
  fuel: string | null; engineL: number | null; gearbox: string | null;
  city: string | null; regionId: number | null;
  description: string;
  photos: string[];
  badges: string[];            // сирі бейджі сайту: «Торг», «Перевірений VIN»…
  sellerKey: string | null;    // sha256 від стабільного ID продавця / телефону
  isDealer: boolean | null;
  importedFrom: string | null; // країна пригону, якщо сайт віддає
  hasAccident: boolean | null;
  vin: string | null;
  plate: string | null;
  publishedAt: string | null;  // ISO
  fetchedAt: string;           // ISO
}
```

`contracts/verdict.ts`
```ts
export type HideReason =
  | 'us_import' | 'dealer' | 'reseller_seller' | 'reseller_words'
  | 'severe_problem' | 'blocked_seller';
export type FlagReason = 'possible_repair' | 'bargain_hint' | 'low_data';

export interface FilterVerdict {
  hide: boolean;
  hideReasons: HideReason[];
  flags: FlagReason[];
  matched: string[];           // що спрацювало (для дебагу)
}

export interface PriceEstimate {
  marketPriceUsd: number | null;
  sampleSize: number;
  method: 'own_median' | 'wide_median' | 'none';
  /** market − price − baseCosts; ремонт на момент сповіщення невідомий */
  profitBeforeRepairUsd: number | null;
}

export interface Deal { listing: Listing; verdict: FilterVerdict; price: PriceEstimate; }
```

`contracts/ingest.ts` — збирач → Worker
```ts
export interface IngestBatch {
  collectorId: string;         // 'home-1'
  sentAt: string;
  source: Source;
  /** Оголошення з першої сторінки (і нові, і вже бачені — для оновлення цін) */
  listings: Array<{ listing: Listing; textVerdict: FilterVerdict }>;
  stats: { pagesFetched: number; httpErrors: number; parsedCards: number };
}
// POST /ingest, Authorization: Bearer INGEST_TOKEN, тіло ≤ 1 МБ, zod-валідація.
// Порожній batch = пульс.
// Відповідь: { accepted: number, newIds: string[] }
```
Текстові фільтри (США / фрази перекупа / проблеми) рахує збирач
(`textVerdict`). Фільтри, яким потрібна БД (продавець з ≥ 3 авто, заблоковані
продавці), і ціну рахує Worker. Обидві частини — функції з `packages/core`.

`contracts/search.ts`
```ts
export interface SearchParams {
  id: string; ownerUserId: number; enabled: boolean; name: string;
  makes: { make: string; models: string[] }[]; // [] = будь-які
  yearFrom?: number; yearTo?: number;
  priceFrom?: number; priceTo?: number;
  mileageToKkm?: number;
  gearbox?: string[]; fuel?: string[];
  minProfitUsd: number;        // 800
}
```
Збирач тягне **один широкий потік** (Харківська обл., ≤ $12k, не з-за кордону,
розмитнені); персональні пошуки застосовує Worker перед сповіщенням.

`contracts/settings.ts`
```ts
export interface UserSettings {
  userId: number; lang: 'ru' | 'uk';
  baseCostsUsd: number;        // 150: оформлення, мийка, запас на торг
  minProfitUsd: number;        // 800
  quietHours: { from: number; to: number } | null; // 23 → 7, Europe/Kyiv
}
```
У тихі години — `disable_notification: true`, сповіщення не відкладаються.

`contracts/api.ts` — zod-схеми Mini App API (хвиля 3).

### Схема D1 (`migrations/0001_init.sql`)
- `users(id PK, lang, base_costs_usd, min_profit_usd, quiet_from, quiet_to, created_at)`
- `searches(id PK, user_id, name, params_json, enabled, updated_at)`
- `listings(id PK, source, external_id, make, model, year, mileage_kkm, price_usd,
  gearbox, fuel, region_id, seller_key, is_dealer, hidden, hide_reasons,
  data_json, first_seen_at, last_seen_at, price_prev_usd)`
  + індекси `(make, model, year)`, `(seller_key)`
- `sellers(seller_key PK, listings_60d, blocked, blocked_by, updated_at)`
- `deals(listing_id, user_id, profit_usd, flags_json, notified_at, PK(listing_id, user_id))`
- `favorites(listing_id, user_id, status, note, repair_estimate_usd, buy_price,
  repair_actual_usd, sell_price, updated_at, PK(listing_id, user_id))`
- `feedback(listing_id, user_id, kind, created_at)` — not_interested / reseller
- `collector_heartbeat(collector_id PK, last_seen_at, last_stats_json)`

## 3. Хвилі

```
Хвиля 0  оркестратор: T0 каркас + контракти + D1
   │
Хвиля 1  паралельно: T1 збирач AUTO.RIA · T2 фільтри · T3 ціна · T4 бот · T5 Mini App (моки)
   │
Хвиля 2  оркестратор: T6 /ingest + сповіщення + пульс + деплой   ║  T7 qa-reviewer
   │     🚩 людина: деплой, збирач удома, 1–2 дні на реальних даних, підкрутка
Хвиля 3  T8 API Mini App (оркестратор) · T9 Mini App на реальних даних
   │
Хвиля 4  T10 OLX · T11 дублі + зниження цін · T12 «Ринок» · T13 фінальне рев'ю
```

## 4. Задачі

### T0. Каркас (оркестратор)
- pnpm workspace, tsconfig strict (base + per-package), vitest, eslint/prettier,
  `.gitignore` (`.dev.vars`, `.env`, `node_modules`, `.wrangler`, `state/`).
- `packages/shared` (контракти розділу 2, i18n каркас), `packages/core`
  (порожні модулі з сигнатурами).
- `apps/worker`: Hono-заглушки `/ingest`, `/tg`, `/api/health`, `scheduled()`;
  `wrangler.toml` (D1 `DB`, cron `*/15 * * * *`); `migrations/0001_init.sql`.
- `apps/collector`: Node 20 + tsx, заглушка циклу, `.env.example`.
- `apps/miniapp`: Vite + React заглушка.
- GitHub Actions: install → typecheck → test.
- DoD: все збирається, тести зелені.

### T1. Збирач AUTO.RIA → `source-adapter`
- Файли: `apps/collector/**` (крім OLX).
- **Лише публічні сторінки**, які бачить звичайний відвідувач. Не
  використовувати внутрішні/непублічні ендпоінти та API без ключа.
- Сторінка пошуку `https://auto.ria.com/uk/search/?…`: легкові, Харківська обл.,
  ціна USD ≤ 12000, `abroad=0`, `customs_cleared=1`, сортування за датою
  додавання. Точні параметри (ID регіону, сортування) з'ясувати, відкривши
  пошук із потрібними фільтрами на сайті.
- Розбір: знайти `window.__PINIA__`, дістати
  `list.lists.items.items[].component.advertisementCard.data`, нормалізувати в
  `Listing` (`parseSearchPage(html): Listing[]` — чиста функція). Ціна з
  `price.USD`, пробіг з `basicInfo` («180 тис. км»), коробка/паливо/місто з
  `basicInfo`, бейджі з `labels` і `photoContainer`.
- Сторінка оголошення (лише для **нових** id, щоб знайти стабільний ID
  продавця / ознаку дилера / позначки пригону / ДТП / VIN): `parseListingPage`.
  Якщо ID продавця публічно недоступний — `sellerKey = null` і позначка в звіті.
- Цикл: інтервал 60–90 с з випадковим розкидом; першa сторінка; якщо всі 20
  карток нові — наступна сторінка (≤ 5, «наздоганяння» після простою); 1 запит
  одночасно; між запитами ≥ 3 с; на 403/429 — експоненційна пауза до 30 хв.
- Текстові фільтри — через `packages/core` (`textVerdict`), до готовності T2 —
  заглушка.
- `sender.ts`: пачки в `/ingest`, ретраї, офлайн-буфер на диску; пульс щохвилини.
- `deploy/`: інструкції pm2 (Windows/Linux), systemd, Termux + Termux:Boot.
- Тести на фікстурах `__fixtures__/autoria-search.html` (урізати до 3 карток) і
  `autoria-listing.html`: парсинг, пробіг «180 тис. км» → 180, порожня сторінка,
  змінена структура → помилка `ParseError` (а не тихі 0 карток).

### T2. Фільтри → `domain-logic`
- Файли: `packages/core/src/filters/**`, `packages/core/src/keywords/**`.
- `textVerdict(listing, customStopWords): FilterVerdict` — лише текст і поля.
- `sellerVerdict(listing, { sellerStats, blockedSellers }): FilterVerdict` —
  для Worker; `mergeVerdicts(a, b)`.
- Правила:
  - `us_import`: `importedFrom` = США; слова: сша, usa, америк, copart, iaai,
    manheim, аукцион/аукціон, «пригон из/з сша», тотал, страхов*. VIN —
    лише допоміжна ознака.
  - `dealer`: `isDealer`; `reseller_seller`: продавець має ≥ 3 різних авто за
    60 днів; `reseller_words`: обмен/обмін, кредит, рассрочка/розстрочка,
    автоплощадка/майданчик, «в наличии/в наявності ещё/ще». Бейдж «Доступний
    кредит» — **не** ознака перекупа сам по собі (AUTO.RIA ставить його широко).
  - `severe_problem`: не на ходу, на запчасти/запчастини, после/після ДТП
    (серйозн.), без документов/документів, арест/арешт, утиль, перевертыш.
  - flags: `possible_repair` — царапины/подряпини, требует вложений/вкладень,
    под покраску, мелкий/дрібний ремонт; `bargain_hint` — срочно/терміново,
    торг (у т.ч. бейдж «Торг»).
- Нормалізація тексту: lower-case, ё→е, ʼ/’/'; межі слів (тест: «торг» не
  ловиться в «торговый центр»; «не бита» ≠ «бита»).
- Тести: таблиця ≥ 40 кейсів рос + укр, включно з хибнопозитивними.

### T3. Ринкова ціна → `domain-logic`
- Файли: `packages/core/src/pricing/**`.
- `comparablesQuery(listing)` → `{ sql, params }` для D1: make/model, рік ±1,
  не hidden, `last_seen_at` ≤ 45 днів, без самого оголошення.
- `estimatePrice(listing, comparables, settings): PriceEstimate`: фільтр пробігу
  ±40 % (або null), та сама коробка якщо відома; медіана з відкиданням викидів
  (IQR); якщо < 5 схожих — `wideComparablesQuery` (рік ±2, без пробігу) →
  `method: 'wide_median'` + flag `low_data`; якщо < 3 — `none`.
- `profitBeforeRepairUsd = market − price − baseCosts`, ціле.
- Тести: медіана, викиди, мало даних, null-пробіг, округлення.

### T4. Бот → `bot-dev`
- Файли: `apps/worker/src/bot/**`, ключі i18n.
- grammY webhook для Workers, перевірка `X-Telegram-Bot-Api-Secret-Token`.
- Білий список `ALLOWED_USER_IDS`; `DEV_USER_ID` отримує службові тривоги.
- `/start` (реєстрація, кнопка Mini App), `/lang`, `/pause`, `/resume`, `/status`
  (останній пульс збирача, скільки оголошень за добу).
- `formatDeal(deal, lang)` — чиста: фото + підпис (марка, модель, рік, пробіг,
  ціна, «💰 ≈ +$900 до ремонту», «ринок ≈ $5 900 (34 схожих)», ⚠️ «можливий
  ремонт» / «мало даних», джерело), ≤ 1024 символи.
- Кнопки: Відкрити (url), ⭐ В обране, 👎 Не цікаво, 🚫 Перекуп;
  `callback_data` ≤ 64 байти (`fav:<id>`, `ni:<id>`, `rs:<id>`).
- `sendDeal(api, user, deal)`: тихі години → `disable_notification`; 429 →
  `retry_after`; 403 → позначити користувача неактивним.
- Персистентність через інтерфейс `BotRepo` (`bot/repo.ts`); у тестах мок.
- Тести: форматування ru/uk, довжина, callback-парсинг, білий список, тихі
  години на межах (22:59, 23:00, 06:59, 07:00 Europe/Kyiv).

### T5. Mini App каркас → `miniapp-dev`
- Файли: `apps/miniapp/**`, ключі i18n.
- Telegram SDK: тема з `themeParams`, BackButton, MainButton, haptics.
- Екрани на моках: Стрічка (сортування за заробітком/свіжістю), Деталі,
  Пошуки (список + форма: чіпи марок, повзунки років/ціни/пробігу, мін.
  заробіток), Обране (статуси дзвонив → дивився → купив / відмова; поля
  «ремонт (оцінка)», «купив за», «ремонт факт», «продав за» → «чистими»),
  Налаштування (базові витрати, мін. заробіток, тихі години, мова).
- API-клієнт на `contracts/api.ts` з mock-реалізацією, перемикання одним прапором.
- ru за замовчуванням / uk; від 360 px; стани завантаження / порожньо / помилка.

### T6. Worker: прийом і сповіщення (оркестратор)
- `POST /ingest`: Bearer `INGEST_TOKEN` (порівняння за сталий час), zod,
  ≤ 1 МБ; upsert `listings` (`price_prev_usd` при зміні ціни), оновлення
  `sellers.listings_60d`, `collector_heartbeat`.
- Для нових не прихованих: `sellerVerdict` → `estimatePrice` → для кожного
  користувача, чиї пошуки збігаються і `profitBeforeRepair ≥ minProfit` →
  `deals` (PK = дедуп) → `sendDeal`. Відправку виконувати через `ctx.waitUntil`.
- `scheduled()` (кожні 15 хв): пульс старший 20 хв → тривога `DEV_USER_ID`
  (не частіше 1 разу на годину); також тривога, якщо за 2 год 0 нових карток.
- Реалізація `BotRepo`; секрети; `docs/DEPLOY.md` (D1 create, migrations apply,
  secrets, setWebhook, Pages, встановлення збирача).
- Інтеграційний тест: фікстурна пачка → D1 (miniflare) → мок Telegram.

### T7. Рев'ю хвиль 1–2 → `qa-reviewer`

**🚩 Людина:** бот у @BotFather, Telegram ID обох, акаунт Cloudflare, пристрій
вдома → деплой, 1–2 дні реальних даних, підкрутка слів і порогів.

### T8. API Mini App (оркестратор)
- Перевірка `initData` (HMAC-SHA256 з BOT_TOKEN, `auth_date` ≤ 24 год) +
  білий список. CORS лише для домену Pages.
- `GET /api/deals`, `GET /api/listings/:id`, CRUD `/api/searches`,
  `GET/PUT /api/favorites`, `GET/PUT /api/settings`, `GET /api/market`.

### T9. Mini App на реальних даних → `miniapp-dev`
- Реальний клієнт, деплой на Pages, кнопка Mini App у боті.

### T10. Збирач OLX → `source-adapter`
- Спершу спайк з домашнього IP: чи віддаються публічні сторінки списку
  оголошень (Транспорт → Легкові, Харківська обл., сортування за датою) і чи
  є в них вбудовані дані. Лише публічні сторінки. Блок → звіт і стоп.
- Далі `sources/olx/**` за тим самим інтерфейсом, що й AUTO.RIA.

### T11. Дублі + зниження цін → `domain-logic`
- `dedupe(listing, candidates)`: VIN / номер авто / sellerKey + make/model/year /
  збіг фото.
- «Знизив ціну на $X»: `price_prev − price ≥ 200` і тепер проходить поріг.

### T12. Екран «Ринок» + статистика заробітку → `miniapp-dev`

### T13. Фінальне рев'ю → `qa-reviewer`

## 5. Шаблон промпту субагенту

```
Ти — <агент>. Задача <ID> з docs/AGENTS_PLAN.md.
1. Прочитай CLAUDE.md, docs/PLAN.md і секцію своєї задачі.
2. Працюй лише у файлах своєї задачі. Контракти не змінюй.
3. Доведи до DoD (typecheck + test зелені), закоміть у гілку свого worktree.
4. Фінальний звіт: зроблено / файли / непідтверджені припущення /
   запити на зміну контрактів / що далі.
```

Після хвилі оркестратор: мердж → `pnpm -r typecheck && pnpm -r test` →
рішення по запитах на зміну контрактів → наступна хвиля.

## 6. Відкриті питання
- ОС ноутбука (найімовірніше Windows) — уточнити для `deploy/`.
- Вирішено: «до ремонту» + ремонт вписує тато; перекуп ≥ 3 авто / 60 днів;
  тихі години 23:00–07:00 Europe/Kyiv без звуку; варіант Б; збирач — домашній ноутбук.
