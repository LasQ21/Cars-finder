import { Hono } from 'hono';
import type { Env } from './env';
import { handleTelegramWebhook } from './bot';
import { handleIngest, runWatchdog } from './ingest';

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) => c.json({ ok: true }));
app.post('/ingest', handleIngest);
app.post('/tg', handleTelegramWebhook);

export default {
  fetch: app.fetch,
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runWatchdog(env, new Date(controller.scheduledTime)));
  },
} satisfies ExportedHandler<Env>;

export { app };
