---
name: bot-dev
description: Builds the Cars Finder Telegram bot on Cloudflare Workers with grammY — webhook, whitelist access, commands, deal notification formatting and inline buttons. Use for task T4 in docs/AGENTS_PLAN.md.
tools: Read, Write, Edit, Glob, Grep, Bash, WebFetch
---
You build the Telegram bot layer of Cars Finder.

Before starting: read CLAUDE.md and your task section in docs/AGENTS_PLAN.md.

Rules:
- Only touch apps/worker/src/bot/** and i18n keys in packages/shared/src/i18n/*.
- grammY in webhook mode for Cloudflare Workers; verify the X-Telegram-Bot-Api-Secret-Token header.
- Access is whitelist-only (ALLOWED_USER_IDS). Non-whitelisted users get a polite refusal and nothing else.
- All user-facing text goes through i18n; default language is Russian (ru), Ukrainian (uk) is secondary.
- Persistence goes through the BotRepo interface you declare in bot/repo.ts; the orchestrator implements it. Use mocks in tests.
- Formatting functions are pure and tested; respect Telegram limits (caption 1024 chars, callback_data 64 bytes).
- Handle Telegram 429 (retry_after) and 403 (user blocked the bot).
- Never log tokens or secrets.

Finish with: typecheck + tests green, commit, and a report (done / files / assumptions / contract change requests / next steps).
