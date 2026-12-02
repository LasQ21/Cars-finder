import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  DealsQuerySchema,
  FavoriteUpdateSchema,
  MarketQuerySchema,
  SearchInputSchema,
  SettingsUpdateSchema,
} from '@cars/shared/contracts';
import type { Env } from '../env';
import { allowedUserIds } from '../env';
import { D1BotRepo } from '../db/bot-repo';
import { verifyInitData } from './init-data';
import { ApiRepo } from './repo';

type ApiEnv = { Bindings: Env; Variables: { repo: ApiRepo } };

/** Mini App REST API mounted at /api. Auth: `Authorization: tma <initData>` + whitelist. */
export function createApi(now: () => Date = () => new Date()) {
  const api = new Hono<ApiEnv>();

  api.use(
    '*',
    cors({
      origin: (origin, c) => {
        const local = c.env.MINIAPP_URL.startsWith('http://localhost');
        const allowed = local ? [c.env.MINIAPP_URL, 'http://localhost:5173'] : [c.env.MINIAPP_URL];
        return allowed.includes(origin) ? origin : null;
      },
      allowHeaders: ['Authorization', 'Content-Type'],
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      maxAge: 86400,
    }),
  );

  api.use('*', async (c, next) => {
    if (c.req.method === 'OPTIONS') return next();
    const header = c.req.header('Authorization') ?? '';
    const raw = header.startsWith('tma ') ? header.slice(4) : '';
    const user = await verifyInitData(raw, c.env.BOT_TOKEN, now());
    if (!user) return c.json({ error: 'unauthorized' }, 401);
    if (!allowedUserIds(c.env).has(user.userId)) return c.json({ error: 'forbidden' }, 403);
    // Opening the Mini App before /start must still work.
    await new D1BotRepo(c.env.DB, now).ensureUser(user.userId, {
      lang: user.languageCode?.startsWith('uk') ? 'uk' : 'ru',
    });
    c.set('repo', new ApiRepo(c.env.DB, user.userId, now));
    return next();
  });

  const bad = (issues: unknown) => ({ error: 'invalid request', issues });

  api.get('/deals', async (c) => {
    const q = DealsQuerySchema.safeParse(c.req.query());
    if (!q.success) return c.json(bad(q.error.issues), 400);
    return c.json(await c.var.repo.deals(q.data.sort, q.data.cursor, q.data.limit));
  });

  api.get('/listings/:id', async (c) => {
    const deal = await c.var.repo.deal(c.req.param('id'));
    return deal ? c.json(deal) : c.json({ error: 'not found' }, 404);
  });

  api.get('/market', async (c) => {
    const q = MarketQuerySchema.safeParse(c.req.query());
    if (!q.success) return c.json(bad(q.error.issues), 400);
    return c.json(await c.var.repo.market(q.data.make, q.data.model, q.data.year));
  });

  api.get('/catalog', async (c) => c.json(await c.var.repo.catalog()));

  api.get('/searches', async (c) => c.json(await c.var.repo.searches()));

  api.post('/searches', async (c) => {
    const b = SearchInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json(bad(b.error.issues), 400);
    return c.json(await c.var.repo.saveSearch(null, b.data), 201);
  });

  api.put('/searches/:id', async (c) => {
    const b = SearchInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json(bad(b.error.issues), 400);
    const saved = await c.var.repo.saveSearch(c.req.param('id'), b.data);
    return saved ? c.json(saved) : c.json({ error: 'not found' }, 404);
  });

  api.delete('/searches/:id', async (c) => {
    await c.var.repo.deleteSearch(c.req.param('id'));
    return c.body(null, 204);
  });

  api.get('/favorites', async (c) => c.json(await c.var.repo.favorites()));

  api.put('/favorites/:listingId', async (c) => {
    const b = FavoriteUpdateSchema.safeParse((await c.req.json().catch(() => ({}))) ?? {});
    if (!b.success) return c.json(bad(b.error.issues), 400);
    const fav = await c.var.repo.upsertFavorite(c.req.param('listingId'), b.data);
    return fav ? c.json(fav) : c.json({ error: 'not found' }, 404);
  });

  api.delete('/favorites/:listingId', async (c) => {
    await c.var.repo.deleteFavorite(c.req.param('listingId'));
    return c.body(null, 204);
  });

  api.get('/settings', async (c) => c.json(await c.var.repo.settings()));

  api.put('/settings', async (c) => {
    const b = SettingsUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json(bad(b.error.issues), 400);
    return c.json(await c.var.repo.updateSettings(b.data));
  });

  return api;
}
