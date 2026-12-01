# Розгортання Cars Finder

Потрібно: Node.js 20+, pnpm (`corepack enable`), акаунт Telegram, безкоштовний
акаунт Cloudflare, пристрій удома для збирача.

## 1. Telegram-бот

1. Напиши [@BotFather](https://t.me/BotFather) → `/newbot` → назва й username.
   Збережи **токен** (нікому не надсилай, у чат з Claude теж).
2. Дізнайся свій Telegram ID і ID тата: напишіть [@userinfobot](https://t.me/userinfobot).

## 2. Cloudflare одною командою (рекомендовано)

```bash
pnpm install
pnpm setup:cloudflare -- --users 111111111,222222222 --dev 222222222
```

Скрипт (`scripts/setup-cloudflare.mjs`, можна запускати повторно):
вхід у Cloudflare через браузер → створює D1 і вписує її id → схема БД →
деплой Worker → Mini App на Cloudflare Pages → секрети (`WEBHOOK_SECRET`, `INGEST_TOKEN` генеруються один раз і
лежать у `.cars-finder.local.json`, він у .gitignore) → пише
`apps/collector/.env` → якщо `BOT_TOKEN` вже є — підключає webhook.

`BOT_TOKEN` можна передати змінною середовища (не аргументом, щоб не лишився
в історії): `read -rs BOT_TOKEN && export BOT_TOKEN` (вставити токен, Enter),
потім команду вище. Або додай його в панелі Cloudflare
(Workers & Pages → cars-finder → Settings → Variables and Secrets → Add →
тип **Secret**, ім'я `BOT_TOKEN`) і запусти скрипт ще раз.

## 2а. Cloudflare вручну

```bash
pnpm install
cd apps/worker
pnpm wrangler login                       # відкриє браузер
pnpm wrangler d1 create cars-finder       # скопіюй database_id
```

Встав `database_id` у `apps/worker/wrangler.toml`, потім:

```bash
pnpm db:migrate:remote

# Секрети (кожна команда попросить значення):
pnpm wrangler secret put BOT_TOKEN          # токен від BotFather
pnpm wrangler secret put WEBHOOK_SECRET     # будь-який довгий випадковий рядок
pnpm wrangler secret put INGEST_TOKEN       # ще один довгий випадковий рядок (для збирача)
pnpm wrangler secret put ALLOWED_USER_IDS   # 111111111,222222222
pnpm wrangler secret put DEV_USER_ID        # твій ID — сюди йдуть тривоги

pnpm deploy                                 # виведе https://cars-finder.<subdomain>.workers.dev
```

Випадковий рядок: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

Підключи webhook, команди й кнопку меню (токен бота не потрібен — Worker бере
його із секретів; авторизація тим самим `INGEST_TOKEN`):

```bash
curl -X POST "https://cars-finder.<subdomain>.workers.dev/admin/setup" \
  -H "Authorization: Bearer <INGEST_TOKEN>"
```

Перевірка: `https://cars-finder.<subdomain>.workers.dev/api/health` → `{"ok":true}`;
у боті `/start`.

## 3. Mini App (Cloudflare Pages)

```bash
cd apps/miniapp
VITE_API_URL=https://cars-finder.<subdomain>.workers.dev pnpm build
pnpm wrangler pages deploy dist --project-name cars-finder-miniapp
```

Адресу Pages (`https://cars-finder-miniapp.pages.dev`) впиши в
`MINIAPP_URL` у `wrangler.toml` і зроби `pnpm deploy` у `apps/worker`.
У @BotFather: `/mybots` → бот → *Bot Settings* → *Menu Button* → та сама адреса.

## 4. Збирач удома

Інструкція для Windows / Linux / Android — `apps/collector/deploy/README.md`.
Коротко: скопіювати `apps/collector/.env.example` → `.env`, вписати
`INGEST_URL=https://cars-finder.<subdomain>.workers.dev/ingest` та той самий
`INGEST_TOKEN`, запустити з автозапуском.

Перевірка: у боті `/status` показує час останнього пульсу збирача. Якщо
збирач мовчить > 20 хв, бот напише на `DEV_USER_ID`.

## Оновлення

Скрипт вписує `database_id` і `MINIAPP_URL` у `apps/worker/wrangler.toml` —
закоміть цю зміну один раз після першого запуску (це не секрети), тоді
`git pull` не конфліктуватиме.

```bash
git pull && pnpm install
cd apps/worker && pnpm db:migrate:remote && pnpm deploy
# Mini App — знову build + pages deploy; збирач — перезапустити.
```
