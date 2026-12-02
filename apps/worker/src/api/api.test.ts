import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../env';
import { createTestDb } from '../../test/d1';
import { makeListing, OK_VERDICT } from '../../test/fixtures';
import { upsertListings, saveEvaluation } from '../db/listings';
import { insertDeal } from '../db/deals';
import { app } from '../index';
import { signInitData, verifyInitData } from './init-data';

const BOT_TOKEN = '123456:TEST';
const now = new Date('2026-11-30T12:00:00.000Z');
let db: D1Database;
let dispose: () => Promise<void>;
beforeEach(async () => ({ db, dispose } = await createTestDb()));
afterEach(async () => dispose());

async function initData(userId: number, authDate = Math.floor(Date.now() / 1000)) {
  const p = new URLSearchParams({
    auth_date: String(authDate),
    query_id: 'q1',
    user: JSON.stringify({ id: userId, first_name: 'Tato', language_code: 'ru' }),
  });
  p.set('hash', await signInitData(p, BOT_TOKEN));
  return p.toString();
}

function env(): Env {
  return {
    DB: db,
    MINIAPP_URL: 'https://cars-finder-miniapp.pages.dev',
    BOT_TOKEN,
    WEBHOOK_SECRET: 'w',
    INGEST_TOKEN: 'i',
    ALLOWED_USER_IDS: '111111111,222222222',
    DEV_USER_ID: '222222222',
  };
}

async function call(path: string, init: RequestInit & { user?: number } = {}) {
  const headers = new Headers(init.headers);
  if (init.user) headers.set('Authorization', `tma ${await initData(init.user)}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  return app.request(path, { ...init, headers }, env());
}

describe('initData', () => {
  it('verifies signature and age', async () => {
    const raw = await initData(42, Math.floor(now.getTime() / 1000) - 60);
    expect(await verifyInitData(raw, BOT_TOKEN, now)).toMatchObject({ userId: 42, languageCode: 'ru' });
    expect(await verifyInitData(raw, '999:OTHER', now)).toBeNull();
    expect(await verifyInitData(raw.replace('Tato', 'Hacker'), BOT_TOKEN, now)).toBeNull();
    const old = await initData(42, Math.floor(now.getTime() / 1000) - 25 * 3600);
    expect(await verifyInitData(old, BOT_TOKEN, now)).toBeNull();
  });
});

describe('Mini App API', () => {
  it('rejects missing/invalid auth and non-whitelisted users', async () => {
    expect((await call('/api/settings')).status).toBe(401);
    expect((await call('/api/settings', { user: 555 })).status).toBe(403);
    expect((await call('/api/health')).status).toBe(200);
  });

  it('serves settings and updates them', async () => {
    const r = await call('/api/settings', { user: 111111111 });
    expect(await r.json()).toMatchObject({ lang: 'ru', baseCostsUsd: 150, minProfitUsd: 800 });
    const u = await call('/api/settings', { user: 111111111, method: 'PUT', body: JSON.stringify({ baseCostsUsd: 200, quietHours: null }) });
    expect(await u.json()).toMatchObject({ baseCostsUsd: 200, quietHours: null });
  });

  it('lists deals with per-user profit and manages favorites', async () => {
    await call('/api/settings', { user: 111111111 }); // registers the user
    const l = makeListing({ priceUsd: 4800 });
    await upsertListings(db, [{ listing: l, verdict: OK_VERDICT }], now);
    await saveEvaluation(db, l.id, OK_VERDICT, { marketPriceUsd: 6000, sampleSize: 8, method: 'own_median', profitBeforeRepairUsd: 1200 });
    await insertDeal(db, l.id, 111111111, 1050, [], now);

    const deals = await (await call('/api/deals?sort=profit', { user: 111111111 })).json() as { items: { price: { profitBeforeRepairUsd: number }; favorite: boolean }[]; nextCursor: null };
    expect(deals.items).toHaveLength(1);
    expect(deals.items[0]).toMatchObject({ price: { profitBeforeRepairUsd: 1050, marketPriceUsd: 6000 }, favorite: false });

    const fav = await call(`/api/favorites/${encodeURIComponent(l.id)}`, { user: 111111111, method: 'PUT', body: JSON.stringify({ status: 'bought', buyPriceUsd: 4600 }) });
    expect(await fav.json()).toMatchObject({ status: 'bought', buyPriceUsd: 4600, deal: { favorite: true } });
    const one = await (await call(`/api/listings/${encodeURIComponent(l.id)}`, { user: 111111111 })).json();
    expect(one).toMatchObject({ favorite: true });
    expect((await call('/api/favorites/autoria%3Anope', { user: 111111111, method: 'PUT', body: '{}' })).status).toBe(404);

    expect((await call(`/api/favorites/${encodeURIComponent(l.id)}`, { user: 111111111, method: 'DELETE' })).status).toBe(204);
    expect(await (await call('/api/favorites', { user: 111111111 })).json()).toEqual([]);
  });

  it('CRUDs searches scoped to the owner', async () => {
    const input = { enabled: true, name: 'Accent', makes: [{ make: 'hyundai', models: ['accent'] }], yearFrom: 2006, minProfitUsd: 800 };
    const created = await (await call('/api/searches', { user: 111111111, method: 'POST', body: JSON.stringify(input) })).json() as { id: string };
    expect(created).toMatchObject({ ...input, ownerUserId: 111111111 });

    // Another whitelisted user cannot edit it.
    const foreign = await call(`/api/searches/${created.id}`, { user: 222222222, method: 'PUT', body: JSON.stringify(input) });
    expect(foreign.status).toBe(404);

    await call(`/api/searches/${created.id}`, { user: 111111111, method: 'PUT', body: JSON.stringify({ ...input, enabled: false }) });
    expect(await (await call('/api/searches', { user: 111111111 })).json()).toMatchObject([{ enabled: false }]);
    expect(await (await call('/api/searches', { user: 222222222 })).json()).toEqual([]);
    await call(`/api/searches/${created.id}`, { user: 111111111, method: 'DELETE' });
    expect(await (await call('/api/searches', { user: 111111111 })).json()).toEqual([]);

    expect((await call('/api/searches', { user: 111111111, method: 'POST', body: '{"name":1}' })).status).toBe(400);
  });

  it('answers CORS preflight for the Mini App origin only', async () => {
    const ok = await app.request('/api/deals', { method: 'OPTIONS', headers: { Origin: 'https://cars-finder-miniapp.pages.dev', 'Access-Control-Request-Method': 'GET' } }, env());
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://cars-finder-miniapp.pages.dev');
    const evil = await app.request('/api/deals', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } }, env());
    expect(evil.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('returns the make/model catalog from recent listings', async () => {
    await call('/api/settings', { user: 111111111 });
    const ls = [
      makeListing({ make: 'hyundai', model: 'accent' }),
      makeListing({ make: 'hyundai', model: 'accent' }),
      makeListing({ make: 'hyundai', model: 'getz' }),
      makeListing({ make: 'volkswagen', model: 'passat-b5' }),
    ];
    await upsertListings(db, ls.map((listing) => ({ listing, verdict: OK_VERDICT })), new Date());
    const res = await call('/api/catalog', { user: 111111111 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { make: 'hyundai', count: 3, models: [{ model: 'accent', count: 2 }, { model: 'getz', count: 1 }] },
      { make: 'volkswagen', count: 1, models: [{ model: 'passat-b5', count: 1 }] },
    ]);
  });

  it('returns market stats', async () => {
    await call('/api/settings', { user: 111111111 });
    const ls = [5000, 6000, 7000].map((p) => makeListing({ priceUsd: p }));
    await upsertListings(db, ls.map((listing) => ({ listing, verdict: OK_VERDICT })), new Date());
    const m = await (await call('/api/market?make=hyundai&model=accent&year=2008', { user: 111111111 })).json();
    expect(m).toMatchObject({ medianUsd: 6000, sampleSize: 3, activeListings: 3 });
  });
});
