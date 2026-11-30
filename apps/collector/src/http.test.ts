import { describe, expect, it } from 'vitest';
import {
  BLOCK_BACKOFF_MAX_MS,
  BlockedError,
  HttpError,
  NetworkError,
  PoliteFetcher,
  blockBackoffMs,
  parseRetryAfter,
} from './http';

/** Fake clock where sleep() just advances time. */
function clock(start = Date.parse('2026-11-30T23:00:00Z')) {
  let t = start;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
    sleeps,
  };
}

function fakeFetch(responses: Array<Response | Error>) {
  const calls: Array<{ url: string; init: RequestInit | undefined; at: number }> = [];
  let i = 0;
  let nowFn = () => 0;
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init, at: nowFn() });
    const r = responses[Math.min(i++, responses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as unknown as typeof fetch;
  return { impl, calls, setNow: (f: () => number) => (nowFn = f) };
}

describe('blockBackoffMs', () => {
  it('doubles from 1 minute and caps at 30 minutes', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(blockBackoffMs)).toEqual([
      60_000, 120_000, 240_000, 480_000, 960_000, 1_800_000, 1_800_000, 1_800_000,
    ]);
  });
});

describe('parseRetryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    expect(parseRetryAfter('120', 0)).toBe(120_000);
    expect(parseRetryAfter('Mon, 30 Nov 2026 23:10:00 GMT', Date.parse('2026-11-30T23:00:00Z'))).toBe(600_000);
    expect(parseRetryAfter(null, 0)).toBeNull();
    expect(parseRetryAfter('soon', 0)).toBeNull();
  });
});

describe('PoliteFetcher', () => {
  it('sends browser-like headers and returns the body', async () => {
    const c = clock();
    const f = fakeFetch([new Response('<html>ok</html>', { status: 200 })]);
    const pf = new PoliteFetcher({ fetchImpl: f.impl, now: c.now, sleep: c.sleep, userAgent: 'UA/1' });
    expect(await pf.getText('https://auto.ria.com/uk/search/?page=0')).toBe('<html>ok</html>');
    const headers = f.calls[0]!.init!.headers as Record<string, string>;
    expect(headers['User-Agent']).toBe('UA/1');
    expect(headers['Accept-Language']).toMatch(/^uk/);
    expect(f.calls[0]!.init!.signal).toBeInstanceOf(AbortSignal);
  });

  it('keeps ≥ 3 s between requests and runs them one at a time', async () => {
    const c = clock();
    const f = fakeFetch([new Response('a'), new Response('b'), new Response('c')]);
    f.setNow(c.now);
    const pf = new PoliteFetcher({ fetchImpl: f.impl, now: c.now, sleep: c.sleep, minGapMs: 1000 });
    await Promise.all([pf.getText('u1'), pf.getText('u2'), pf.getText('u3')]);
    const at = f.calls.map((x) => x.at);
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(3000); // minGapMs is clamped to ≥ 3 s
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(3000);
  });

  it('on 429 pauses exponentially and refuses requests until then', async () => {
    const c = clock();
    const f = fakeFetch([
      new Response('', { status: 429 }),
      new Response('', { status: 403 }),
      new Response('ok', { status: 200 }),
      new Response('', { status: 429 }),
    ]);
    const pf = new PoliteFetcher({ fetchImpl: f.impl, now: c.now, sleep: c.sleep });

    const e1 = await pf.getText('u').catch((e) => e);
    expect(e1).toBeInstanceOf(BlockedError);
    expect(pf.blockedUntil - c.now()).toBe(60_000);

    // Within the window: refused locally, no request made.
    const local = await pf.getText('u').catch((e) => e);
    expect(local).toBeInstanceOf(BlockedError);
    expect(f.calls).toHaveLength(1);

    c.advance(60_000);
    await pf.getText('u').catch(() => undefined); // 403
    expect(pf.blockedUntil - c.now()).toBe(120_000);

    c.advance(120_000);
    expect(await pf.getText('u')).toBe('ok'); // success resets the streak
    await pf.getText('u').catch(() => undefined); // 429 again
    expect(pf.blockedUntil - c.now()).toBe(60_000);
  });

  it('honours a long Retry-After but never beyond 30 minutes', async () => {
    const c = clock();
    const f = fakeFetch([new Response('', { status: 429, headers: { 'Retry-After': '7200' } })]);
    const pf = new PoliteFetcher({ fetchImpl: f.impl, now: c.now, sleep: c.sleep });
    await pf.getText('u').catch(() => undefined);
    expect(pf.blockedUntil - c.now()).toBe(BLOCK_BACKOFF_MAX_MS);
  });

  it('maps 404 / 5xx / network failures to typed errors', async () => {
    const c = clock();
    const f = fakeFetch([
      new Response('', { status: 404 }),
      new Response('', { status: 503 }),
      new TypeError('fetch failed'),
    ]);
    const pf = new PoliteFetcher({ fetchImpl: f.impl, now: c.now, sleep: c.sleep });
    const e404 = (await pf.getText('u').catch((e) => e)) as HttpError;
    expect(e404).toBeInstanceOf(HttpError);
    expect(e404.gone).toBe(true);
    const e503 = (await pf.getText('u').catch((e) => e)) as HttpError;
    expect(e503.retryable).toBe(true);
    expect(e503).not.toBeInstanceOf(BlockedError);
    const net = await pf.getText('u').catch((e) => e);
    expect(net).toBeInstanceOf(NetworkError);
    expect(pf.blockedUntil).toBe(0);
  });

  it('a wall clock jumping backwards cannot cause a long wait', async () => {
    const c = clock();
    const f = fakeFetch([new Response('a'), new Response('b')]);
    const pf = new PoliteFetcher({ fetchImpl: f.impl, now: c.now, sleep: c.sleep });
    await pf.getText('u');
    c.advance(-3_600_000); // NTP correction / resume with a wrong clock
    await pf.getText('u');
    expect(Math.max(...c.sleeps)).toBeLessThanOrEqual(3000);
  });
});
