# План виконання: оркестратор + субагенти

Продуктові вимоги — `docs/PLAN.md`. Правила для всіх агентів — `CLAUDE.md`.

## 0. Ролі

| Агент | Файл визначення | Відповідає за |
|---|---|---|
| **Оркестратор** (головна сесія) | — | Каркас, контракти, схема БД, інтеграція, мердж, рішення |
| `source-adapter` | `.claude/agents/source-adapter.md` | Збір і нормалізація оголошень (AUTO.RIA, потім OLX) |
| `domain-logic` | `.claude/agents/domain-logic.md` | Фільтри (США/перекупи/проблемні) і ціноутворення |
| `bot-dev` | `.claude/agents/bot-dev.md` | Telegram-бот: webhook, доступ, сповіщення, кнопки |
| `miniapp-dev` | `.claude/agents/miniapp-dev.md` | Mini App (React) |
| `qa-reviewer` | `.claude/agents/qa-reviewer.md` | Рев'ю, тести, перевірка лімітів CF, безпека |

Кожен субагент запускається з `isolation: "worktree"` і отримує в промпті:
ID задачі з цього файлу + «прочитай CLAUDE.md і свою секцію в
docs/AGENTS_PLAN.md». Оркестратор мерджить гілки по черзі після хвилі.

## 1. Структура репозиторію (цільова)

```
apps/
  worker/
    src/
      index.ts            # Hono app: /tg, /api/*, scheduled()   [оркестратор]
      env.ts              # тип Env (bindings, secrets)          [оркестратор]
      sources/autoria/    # адаптер AUTO.RIA                     [source-adapter]
      sources/olx/        # адаптер OLX (хвиля 4)                [source-adapter]
      domain/filters/     # фільтри                              [domain-logic]
      domain/pricing/     # ринкова ціна, заробіток              [domain-logic]
      bot/                # grammY: команди, кнопки, формат      [bot-dev]
      api/                # REST для Mini App                    [оркестратор → хвиля 3]
      pipeline/           # cron: collect→filter→score→notify    [оркестратор]
      db/                 # репозиторії над D1                   [оркестратор]
    migrations/           # D1 SQL                               [оркестратор]
    wrangler.toml
  miniapp/                #                                      [miniapp-dev]
packages/
  shared/src/
    contracts/            # типи + zod                           [оркестратор]
    i18n/ru.ts, uk.ts     # рядки UI (додавати ключі можна всім) 
    keywords/             # стоп-слова фільтрів                  [domain-logic]
```

## 2. Контракти (створює оркестратор у хвилі 0)

`packages/shared/src/contracts/listing.ts`
```ts
export type Source = 'autoria' | 'olx';

export interface Listing {
  id: string;                 // `${source}:${externalId}`
  source: Source;
  externalId: string;
  url: string;
  title: string;
  make: string; model: string; // нормалізовані, lower-case latin
  year: number;
  mileageKkm: number | null;   // тисячі км
  priceUsd: number;
  fuel: string | null; gearbox: string | null;
  city: string | null; regionId: number | null;
  description: string;
  photos: string[];
  sellerPhoneHash: string | null; // sha256, телефон у відкритому вигляді не зберігаємо
  sellerName: string | null;
  isDealer: boolean | null;       // позначка майданчика від сайту
  importedFrom: string | null;    // країна пригону, якщо сайт віддає
  hasAccident: boolean | null;
  vin: string | null;
  publishedAt: string;            // ISO
  fetchedAt: string;
}

export interface SourceAdapter {
  source: Source;
  /** Нові ID з моменту cursor. Дешево: 1–2 fetch. */
  listNew(params: SearchParams, cursor: string | null):
    Promise<{ ids: string[]; nextCursor: string | null }>;
  /** Деталі одного оголошення → Listing. 1 fetch. */
  fetchListing(externalId: string): Promise<Listing>;
}
```

`contracts/search.ts`
```ts
export interface SearchParams {
  id: string; ownerUserId: number; enabled: boolean; name: string;
  makes: { make: string; models: string[] }[]; // [] = будь-які
  yearFrom?: number; yearTo?: number;
  priceFrom?: number; priceTo?: number;
  mileageToKkm?: number;
  gearbox?: string[]; fuel?: string[];
  regionIds: number[];          // Харківська обл. за замовчуванням
  minProfitUsd: number;         // за замовчуванням 800
}
```

`contracts/verdict.ts`
```ts
export type FilterReason =
  | 'us_import' | 'dealer' | 'reseller_phone' | 'reseller_words'
  | 'severe_problem' | 'blocked_phone';
export type FlagReason = 'minor_problem' | 'bargain_hint' | 'low_data';

export interface FilterVerdict {
  hide: boolean;
  hideReasons: FilterReason[];
  flags: FlagReason[];
  matched: string[];            // які слова/правила спрацювали (для дебагу)
}

export interface PriceEstimate {
  marketPriceUsd: number | null;
  sampleSize: number;
  method: 'own_median' | 'autoria_average' | 'none';
  /** market − price − baseCosts; repair is unknown at notification time */
  profitBeforeRepairUsd: number | null;
}

export interface Deal {
  listing: Listing; verdict: FilterVerdict; price: PriceEstimate;
}
```

`contracts/settings.ts`
```ts
export interface UserSettings {
  userId: number; lang: 'ru' | 'uk';
  baseCostsUsd: number;         // оформлення, мийка, торг; за замовчуванням 150
  minProfitUsd: number;         // 800
  quietHours: { from: number; to: number } | null; // 23 → 7 за Europe/Kyiv;
                                // у тихі години — disable_notification, не відкладати
}
```

`contracts/api.ts` — zod-схеми запитів/відповідей Mini App API (хвиля 3).

### Схема D1 (`migrations/0001_init.sql`)
- `users(id PK, lang, base_costs_usd, min_profit_usd, quiet_from, quiet_to, created_at)`
- `searches(id PK, user_id, name, params_json, enabled, cursor, updated_at)`
- `listings(id PK, source, external_id, make, model, year, mileage_kkm, price_usd,
  fuel, gearbox, region_id, seller_phone_hash, is_dealer, imported_from,
  data_json, first_seen_at, last_seen_at, price_prev_usd)`
  + індекс `(make, model, year)`
- `sellers(phone_hash PK, listings_count, blocked, blocked_by, updated_at)`
- `deals(listing_id, user_id, profit_usd, flags_json, notified_at, PK(listing_id,user_id))`
- `favorites(listing_id, user_id, status, note, repair_estimate_usd, buy_price,
  repair_actual_usd, sell_price, updated_at)` — «чистими» = до_ремонту − ремонт
- `feedback(listing_id, user_id, kind, created_at)` — not_interested / reseller
- `queue(listing_id PK, source, external_id, enqueued_at, attempts)` — порції для cron

## 3. Хвилі та задачі

```
Хвиля 0 (оркестратор, послідовно)
   └─► Хвиля 1 (паралельно: T1 T2 T3 T4 T5)
          └─► Хвиля 2 (оркестратор: T6) + qa-reviewer (T7)
                 └─► Хвиля 3 (паралельно: T8 оркестратор, T9 miniapp-dev)
                        └─► Хвиля 4 (T10 T11 T12) + T13 рев'ю
```

### Хвиля 0 — каркас (оркестратор)
**T0. Скелет і контракти**
- pnpm workspace, tsconfig (strict), vitest, eslint/prettier, `.gitignore`
  (`.dev.vars`, `node_modules`, `.wrangler`).
- `apps/worker`: Hono + `scheduled()` заглушка, `wrangler.toml` з D1 binding
  `DB`, cron `*/2 * * * *`.
- `apps/miniapp`: Vite + React заглушка.
- `packages/shared`: усі контракти з розділу 2, i18n каркас (`ru`, `uk`).
- `migrations/0001_init.sql`.
- GitHub Actions: typecheck + test.
- DoD: усе збирається, тести (порожні) зелені, гілка запушена.

### Хвиля 1 — паралельно (5 субагентів)

**T1. AUTO.RIA адаптер** → `source-adapter`
- Файли: `apps/worker/src/sources/autoria/**`.
- ⚠️ API безкоштовно = 100 запитів/міс, тому джерело — **публічна сторінка
  пошуку** (`/uk/search/?...`, вбудований JSON `window.__PINIA__` →
  `list.lists.items.items[].component.advertisementCard.data`). Див.
  `docs/PLAN.md`, розділ 8. Не використовувати непублічні/внутрішні ендпоінти.
  Розбір: вирізати лише потрібний фрагмент JSON, не парсити всі 1,4 МБ.
- (Історично) `SourceAdapter` для AUTO.RIA API (developers.ria.com):
  пошук (сортування за датою, легкові, регіон Харківська обл., ціна в USD),
  деталі оголошення, середня ціна (`averagePrice(make, model, year)`).
  ID регіону/марок/моделей — з довідникових ендпоінтів API, не хардкодити
  навмання; зібрати довідник марок/моделей у `autoria/dictionary.ts`.
- Нормалізація сирої відповіді → `Listing` (`normalize.ts`, чиста функція):
  телефон → sha256, ознаки дилера / пригону / ДТП — якщо API їх віддає.
- Ключа API ще немає → працює на фікстурах `__fixtures__/*.json`, зібраних з
  публічної документації; позначити в звіті, які поля непідтверджені.
- Тести: нормалізація на фікстурах, побудова URL запитів, обробка помилок
  (429, 5xx, неповні дані).
- Бюджет: `listNew` ≤ 2 fetch, `fetchListing` = 1 fetch.

**T2. Фільтри** → `domain-logic`
- Файли: `apps/worker/src/domain/filters/**`, `packages/shared/src/keywords/**`.
- `filterListing(listing, ctx): FilterVerdict`, де `ctx` = { sellerStats,
  blockedPhones, customStopWords }.
- Правила:
  - `us_import`: `importedFrom` = США, або слова: сша, usa, америк, copart,
    iaai, manheim, аукцион/аукціон, пригон з/из сша, тотал, страхов.
    VIN-евристика лише як допоміжна ознака (не всі пригнані мають US-VIN).
  - `dealer`: `isDealer`; `reseller_phone`: телефон має ≥ 3 різних авто за 60
    днів; `reseller_words`: обмен/обмін, кредит, рассрочка/розстрочка,
    автоплощадка/майданчик, «в наличии/в наявності ещё».
  - `severe_problem`: не на ходу, на запчасти(ни), после/після ДТП (сильн.),
    без документов/документів, арест, утиль, перевертыш.
  - `minor_problem` (flag): царапины/подряпини, требует вложений/вкладень,
    под покраску; `bargain_hint` (flag): срочно/терміново, торг.
- Нормалізація тексту: lower-case, ё→е, укр/рос варіанти, межі слів (щоб «торг»
  не ловився в «торговий центр» — тест на це).
- Тести: таблиця ≥ 40 кейсів (рос + укр), включно з хибнопозитивними.

**T3. Ціноутворення** → `domain-logic` (другий екземпляр або після T2)
- Файли: `apps/worker/src/domain/pricing/**`.
- `findComparables(listing, pool)`: та сама make/model, рік ±1, пробіг ±40%
  (або обидва null), та сама коробка якщо відома; виключити hidden-оголошення
  (us_import, dealer, reseller_*) і сам listing.
- `estimatePrice(listing, comparables, fallbackAvg, settings): PriceEstimate`:
  медіана з відкиданням викидів (IQR); якщо sampleSize < 5 → fallback на
  медіану ширшої вибірки (рік ±2, без пробігу) з flag `low_data`;
  profitBeforeRepair = market − price − baseCosts.
- SQL-запит вибірки кандидатів для D1 (повертає рядок SQL + params; виконує
  оркестратор).
- Тести: медіана, викиди, мало даних, null-пробіг, округлення.

**T4. Бот** → `bot-dev`
- Файли: `apps/worker/src/bot/**`, ключі в `packages/shared/src/i18n/*`.
- grammY у режимі webhook для Workers (`webhookCallback(bot, 'hono')` або
  `'cloudflare-mod'`), перевірка `X-Telegram-Bot-Api-Secret-Token`.
- Middleware білого списку з `ALLOWED_USER_IDS`; чужим — ввічлива відмова.
- `/start` (реєстрація в `users`, кнопка Mini App), `/lang`, `/pause`, `/resume`.
- `formatDeal(deal, lang)`: фото + підпис (марка, модель, рік, пробіг, ціна,
  «💰 ≈ +$900 до ремонту», «ринок ≈ $5 900 (34 схожих)», ⚠️-позначки, джерело) — чиста
  функція, ліміт підпису 1024 символи.
- Inline-кнопки: Відкрити (url), ⭐ В обране, 👎 Не цікаво, 🚫 Перекуп.
  callback_data ≤ 64 байти: `fav:<id>`, `ni:<id>`, `rs:<id>`.
- Обробники callback пишуть через інтерфейс `BotRepo` (оголосити в
  `bot/repo.ts`, реалізує оркестратор у T6) — у тестах мок.
- `sendDeal(api, userId, deal)` з обробкою 429 (retry_after) і 403 (бот
  заблокований).
- Тести: форматування ru/uk, довжина, callback-парсинг, білий список.

**T5. Mini App каркас** → `miniapp-dev`
- Файли: `apps/miniapp/**`.
- Telegram SDK init, тема з `themeParams`, BackButton, MainButton, haptics.
- Екрани з мок-даними (`src/mocks/`): Стрічка (картки, сортування за
  заробітком/свіжістю), Деталі, Пошуки (список + форма), Обране (статуси),
  Налаштування (базові витрати, мін. заробіток, тихі години, мова);
  в Обраному — поля «ремонт (оцінка)», «купив за», «ремонт факт», «продав за».
- API-клієнт за інтерфейсом із `contracts/api.ts` з mock-реалізацією,
  перемикання на реальну — однією змінною.
- i18n ru (дефолт) / uk; мобільна верстка 360px+.
- Тести: рендер екранів, форма пошуку (валідація zod).

### Хвиля 2 — інтеграція (оркестратор) + рев'ю
**T6. Пайплайн і зберігання** → оркестратор
- `db/`: репозиторії над D1 (listings upsert з `price_prev_usd`, sellers
  лічильник, deals, feedback, queue), реалізація `BotRepo`.
- `pipeline/collect.ts`: для кожного увімкненого пошуку `listNew` → нові ID у
  `queue`. `pipeline/process.ts`: взяти ≤ N із черги (N підібрати під 50 fetch і
  10 мс CPU, стартово 15) → `fetchListing` → upsert → filter → price → якщо
  `!hide && profitBeforeRepair ≥ minProfit` → `deals` + `sendDeal` (у тихі
  години — `disable_notification: true`; дедуп за `deals` PK).
- `scheduled()`: collect і process в одному тіку, захист від повторного запуску.
- Секрети, `wrangler.toml`, інструкція деплою `docs/DEPLOY.md`
  (D1 create, migrations apply, secrets, setWebhook).
- Інтеграційний тест пайплайну з фікстурами T1 і моком Telegram API.

**T7. Рев'ю хвилі 1–2** → `qa-reviewer`
- Коректність, безпека (секрети, перевірка webhook secret, білий список,
  SQL-ін'єкції), оцінка CPU/fetch бюджету тіку, покриття тестами.
- Звіт: список проблем з пріоритетом. Виправляє оркестратор або автор задачі.

**🚩 Людина:** API-ключ AUTO.RIA, токен бота, Telegram ID, акаунт Cloudflare →
перший деплой, прогін на реальних даних 1–2 дні, підкрутка порогів і слів.

### Хвиля 3 — Mini App на реальних даних
**T8. API для Mini App** → оркестратор
- `api/`: middleware перевірки `initData` (HMAC-SHA256 з BOT_TOKEN,
  `auth_date` ≤ 24 год) + білий список.
- Ендпоінти: `GET /api/deals`, `GET /api/listings/:id`, `GET/POST/PUT/DELETE
  /api/searches`, `GET/PUT /api/favorites`, `GET/PUT /api/settings`,
  `GET /api/market?make&model&year`. Схеми — `contracts/api.ts`.
- CORS лише для домену Pages.

**T9. Підключення Mini App** → `miniapp-dev`
- Реальний API-клієнт, стани завантаження/помилок/порожні, деплой на Pages,
  кнопка Mini App у боті (URL у конфігу).

### Хвиля 4 — розширення
**T10. OLX адаптер** → `source-adapter`
- Спершу спайк: чи віддає OLX дані з Cloudflare Worker (JSON-ендпоінти, які
  використовує сам сайт, без HTML-парсингу). Якщо блок — звіт і стоп.
- Потім `sources/olx/**` за тим самим `SourceAdapter`.

**T11. Дедуплікація між сайтами + зниження цін** → `domain-logic`
- `dedupe(listing, candidates)`: VIN; або phoneHash + make/model/year;
  або схожість фото (perceptual hash — лише якщо вкладемось у CPU).
- Сповіщення «знизив ціну на $X», якщо `price_prev_usd − price ≥ 200` і
  оголошення тепер проходить поріг.

**T12. Екран «Ринок» + статистика заробітку** → `miniapp-dev`

**T13. Фінальне рев'ю** → `qa-reviewer`

## 4. Як оркестратор запускає хвилю (шаблон промпту субагенту)

```
Ти — <агент>. Задача <ID> з docs/AGENTS_PLAN.md.
1. Прочитай CLAUDE.md і секцію своєї задачі.
2. Працюй лише у файлах своєї задачі. Контракти не змінюй.
3. Доведи до DoD (typecheck + test зелені), закоміть у свою гілку worktree.
4. Фінальний звіт: зроблено / файли / непідтверджені припущення /
   запити на зміну контрактів / що далі.
```

Після хвилі оркестратор: мерджить гілки → `pnpm -r typecheck && pnpm -r test`
→ вирішує запити на зміну контрактів → наступна хвиля.

## 5. Відкриті питання (вирішує людина)
- **Де працює збирач: варіант А чи Б** (див. `docs/PLAN.md`, розділ 8). Від
  цього залежать T1/T10: адаптер у Worker чи окремий `apps/collector` (Node).
- ~~Чистими чи брудними~~ → рахуємо «до ремонту», ремонт вписує тато (вирішено).
- ~~Поріг перекупа~~ → ≥ 3 авто з одного номера за 60 днів (вирішено).
- ~~Тихі години~~ → 23:00–07:00 Europe/Kyiv, без звуку (вирішено).
