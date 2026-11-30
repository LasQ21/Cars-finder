import { Hono } from 'hono';
import type { Env } from './env';
import { createTelegramWebhookHandler } from './bot';
import { D1BotRepo } from './db/bot-repo';
import { handleIngest, runWatchdog } from './ingest';
import { handleAdminSetup } from './admin';
import { createApi } from './api/routes';

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) => c.json({ ok: true }));
app.post('/ingest', handleIngest);
app.post('/tg', createTelegramWebhookHandler({ repo: (env) => new D1BotRepo(env.DB) }));
app.post('/admin/setup', handleAdminSetup);
app.route('/api', createApi());

export default {
  fetch: app.fetch,
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runWatchdog(env, new Date(controller.scheduledTime)));
  },
} satisfies ExportedHandler<Env>;

export { app };
