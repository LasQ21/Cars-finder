# Cars Finder — інструкції для агентів

Telegram-бот + Mini App для перекупа (Харків): знаходить свіжі вигідні авто на
AUTO.RIA / OLX. Продуктовий план: `docs/PLAN.md`. План виконання агентами:
`docs/AGENTS_PLAN.md` — **прочитай свою задачу там перед початком роботи.**

## Стек
- pnpm workspaces, TypeScript strict, Node 20+.
- `apps/worker` — Cloudflare Worker: Hono (HTTP), grammY (бот), cron, D1.
- `apps/miniapp` — React + Vite + `@telegram-apps/sdk-react`, Cloudflare Pages.
- `packages/shared` — типи, zod-схеми, i18n-рядки, ключові слова фільтрів.
- Тести: vitest; для Worker — `@cloudflare/vitest-pool-workers`.

## Команди
```
pnpm install
pnpm -r typecheck
pnpm -r test
pnpm --filter worker dev        # wrangler dev
pnpm --filter miniapp dev
```

## Жорсткі правила
1. **Контракти** (`packages/shared/src/contracts/*`, `apps/worker/migrations/*`)
   змінює лише оркестратор. Субагенту потрібна зміна — опиши її у фінальному
   звіті, не правь сам.
2. **Пиши лише у файли, які належать твоїй задачі** (див. AGENTS_PLAN.md).
3. **Жодних секретів у коді/комітах.** Секрети — через `wrangler secret`, локально
   `.dev.vars` (в .gitignore). Імена: `BOT_TOKEN`, `AUTORIA_API_KEY`,
   `WEBHOOK_SECRET`, `ALLOWED_USER_IDS`.
4. **Тести без мережі.** Зовнішні API — лише через фікстури в `__fixtures__/`.
5. **Ліміти Cloudflare Free:** 10 мс CPU на виклик, 50 зовнішніх fetch на виклик,
   5 cron-тригерів на акаунт. Ніякого важкого парсингу HTML у гарячому шляху;
   роботу ділимо на порції, стан — у D1.
6. **Доменна логіка — чисті функції** (фільтри, ціноутворення, нормалізація) без
   I/O, щоб їх тестувати без Worker-рантайму.
7. **Тексти UI — лише через i18n-ключі** (`packages/shared/src/i18n`), мова за
   замовчуванням `ru`, друга — `uk`.
8. Гроші — цілі долари (`number`, USD), пробіг — тисячі км, як у AUTO.RIA.
9. Коментарі в коді англійською; документація — українською.

## Definition of Done (для будь-якої задачі)
- `pnpm -r typecheck` і `pnpm -r test` зелені.
- Нова логіка покрита тестами.
- Фінальний звіт: що зроблено, змінені файли, відкриті питання, запити на зміни
  контрактів.
