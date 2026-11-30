# Cars Finder — інструкції для агентів

Telegram-бот + Mini App для перекупа (Харків): знаходить свіжі вигідні авто на
AUTO.RIA / OLX. Продуктовий план: `docs/PLAN.md`. План виконання агентами:
`docs/AGENTS_PLAN.md` — **прочитай свою задачу там перед початком роботи.**

## Стек
- pnpm workspaces, TypeScript strict, Node 20+.
- `apps/collector` — Node 20 збирач, працює **вдома** (український IP): читає
  публічні сторінки AUTO.RIA / OLX, шле пачки у Worker (`POST /ingest`).
- `apps/worker` — Cloudflare Worker: Hono (HTTP), grammY (бот), cron-пульс, D1.
- `apps/miniapp` — React + Vite + `@telegram-apps/sdk-react`, Cloudflare Pages.
- `packages/shared` — контракти (типи + zod), i18n-рядки.
- `packages/core` — чиста доменна логіка (фільтри, ціна, дублі), Node + Worker.
- Тести: vitest; для Worker — `@cloudflare/vitest-pool-workers`.

## Команди
```
pnpm install
pnpm -r typecheck
pnpm -r test
pnpm --filter worker dev        # wrangler dev
pnpm --filter miniapp dev
pnpm --filter collector dev     # збирач локально (.env)
```

## Жорсткі правила
1. **Контракти** (`packages/shared/src/contracts/*`, `apps/worker/migrations/*`)
   змінює лише оркестратор. Субагенту потрібна зміна — опиши її у фінальному
   звіті, не правь сам.
2. **Пиши лише у файли, які належать твоїй задачі** (див. AGENTS_PLAN.md).
3. **Жодних секретів у коді/комітах.** Секрети — через `wrangler secret`, локально
   `.dev.vars` / `.env` (в .gitignore). Імена: `BOT_TOKEN`, `WEBHOOK_SECRET`,
   `INGEST_TOKEN`, `ALLOWED_USER_IDS`, `DEV_USER_ID`; збирач: `INGEST_URL`,
   `INGEST_TOKEN`.
4. **Тести без мережі.** Зовнішні API — лише через фікстури в `__fixtures__/`.
5. **Ліміти Cloudflare Free:** 10 мс CPU на виклик (очікування D1/fetch не
   рахується), 50 зовнішніх fetch, 5 cron-тригерів. Жодного парсингу HTML у
   Worker — це робить збирач.
6. **Збирач — ввічливий і лише публічні сторінки.** Без внутрішніх/непублічних
   ендпоінтів, без обходу захисту, 1 запит за раз, ≥ 3 с між запитами,
   backoff на 403/429. Телефони/ID продавців — лише як sha256.
7. **Доменна логіка — чисті функції** (фільтри, ціноутворення, нормалізація) без
   I/O, щоб їх тестувати без Worker-рантайму.
8. **Тексти UI — лише через i18n-ключі** (`packages/shared/src/i18n`), мова за
   замовчуванням `ru`, друга — `uk`.
9. Гроші — цілі долари (`number`, USD), пробіг — тисячі км, як у AUTO.RIA.
10. Коментарі в коді англійською; документація — українською.

## Definition of Done (для будь-якої задачі)
- `pnpm -r typecheck` і `pnpm -r test` зелені.
- Нова логіка покрита тестами.
- Фінальний звіт: що зроблено, змінені файли, відкриті питання, запити на зміни
  контрактів.
