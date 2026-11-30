import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { Env } from '../env';
import {
  createTelegramWebhookHandler,
  handleTelegramWebhook,
  safeEqual,
  SECRET_HEADER,
} from './index';
import { makeRepo, makeUser } from './__fixtures__/deal';
import { BOT_INFO, recordApi, textUpdate, type ApiCall } from './__fixtures__/telegram';

const env = {
  DB: {} as D1Database,
  MINIAPP_URL: 'https://cars-finder-miniapp.pages.dev',
  BOT_TOKEN: '123:test-token',
  WEBHOOK_SECRET: 'webhook-secret',
  INGEST_TOKEN: 'ingest',
  ALLOWED_USER_IDS: '111',
  DEV_USER_ID: '111',
} satisfies Env;

function setup(withRepo = true) {
  const repo = makeRepo([makeUser(111)]);
  let calls: ApiCall[] = [];
  const app = new Hono<{ Bindings: Env }>();
  app.post(
    '/tg',
    createTelegramWebhookHandler({
      repo: () => (withRepo ? repo : null),
      botInfo: BOT_INFO,
      configureBot: (bot) => {
        calls = recordApi(bot);
      },
    }),
  );
  const post = (headers: Record<string, string>, body: unknown = textUpdate(111, '/status')) =>
    app.request(
      '/tg',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      },
      env,
    );
  return { repo, post, calls: () => calls };
}

describe('POST /tg', () => {
  it('rejects a missing secret header with 401', async () => {
    const { post, repo } = setup();
    const res = await post({});
    expect(res.status).toBe(401);
    expect(repo.getSettings).not.toHaveBeenCalled();
  });

  it('rejects a wrong secret with 401', async () => {
    const { post } = setup();
    expect((await post({ [SECRET_HEADER]: 'webhook-secreT' })).status).toBe(401);
    expect((await post({ [SECRET_HEADER]: 'webhook-secret-longer' })).status).toBe(401);
  });

  it('handles an update with the right secret', async () => {
    const { post, repo, calls } = setup();
    const res = await post({ [SECRET_HEADER]: 'webhook-secret' });
    expect(res.status).toBe(200);
    expect(repo.getStatus).toHaveBeenCalledWith(111);
    expect(calls().map((c) => c.method)).toEqual(['sendMessage']);
  });

  it('returns 503 until the repo is wired', async () => {
    const { post } = setup(false);
    expect((await post({ [SECRET_HEADER]: 'webhook-secret' })).status).toBe(503);
  });

  it('default handler is mounted-safe without a repo factory', async () => {
    const app = new Hono<{ Bindings: Env }>();
    app.post('/tg', handleTelegramWebhook);
    const res = await app.request(
      '/tg',
      { method: 'POST', headers: { [SECRET_HEADER]: 'nope' }, body: '{}' },
      env,
    );
    expect(res.status).toBe(401);
  });
});

describe('safeEqual', () => {
  it('compares strings', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('ab', 'abc')).toBe(false);
    expect(safeEqual('', 'a')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
  });
});
