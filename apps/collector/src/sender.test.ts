import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_VERDICT, IngestBatchSchema, INGEST_MAX_BYTES } from '@cars/shared/contracts';
import { MAX_ITEMS_PER_BATCH, Sender, buildBatches, zeroStats, type IngestItem } from './sender';
import { makeListing } from './testing/fixtures';

const meta = { collectorId: 'home-1', source: 'autoria' as const, sentAt: '2026-11-30T23:00:00.000Z' };
const item = (id: number, over = {}): IngestItem => ({
  listing: makeListing(id, over),
  textVerdict: { ...EMPTY_VERDICT, hideReasons: [], flags: [], matched: [] },
});
const stats = { pagesFetched: 2, httpErrors: 1, parsedCards: 40 };

describe('buildBatches', () => {
  it('empty items -> one valid heartbeat batch', () => {
    const [hb, ...rest] = buildBatches([], stats, meta);
    expect(rest).toEqual([]);
    expect(hb).toEqual({ ...meta, listings: [], stats });
    expect(IngestBatchSchema.safeParse(hb).success).toBe(true);
  });

  it('chunks by count and puts stats only into the first batch', () => {
    const items = Array.from({ length: 120 }, (_, i) => item(i + 1));
    const batches = buildBatches(items, stats, meta);
    const sizes = batches.map((b) => b.listings.length);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(120);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_ITEMS_PER_BATCH);
    expect(batches[0]!.stats).toEqual(stats);
    expect(batches[1]!.stats).toEqual(zeroStats());
    for (const b of batches) expect(IngestBatchSchema.safeParse(b).success).toBe(true);
  });

  it('chunks by size to stay under the 1 MB ingest limit', () => {
    const big = 'я'.repeat(60_000); // ~120 KB in UTF-8
    const items = Array.from({ length: 20 }, (_, i) => item(i + 1, { description: big }));
    const batches = buildBatches(items, stats, meta);
    expect(batches.length).toBeGreaterThan(1);
    for (const b of batches) {
      expect(Buffer.byteLength(JSON.stringify(b))).toBeLessThan(INGEST_MAX_BYTES);
      expect(IngestBatchSchema.safeParse(b).success).toBe(true);
    }
    expect(batches.flatMap((b) => b.listings)).toHaveLength(20);
  });
});

type Reply = number | 'network';

function fakeWorker(replies: Reply[]) {
  const calls: Array<{ url: string; auth: string | null; body: any }> = [];
  let i = 0;
  const impl = (async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    calls.push({ url, auth: headers.get('authorization'), body: JSON.parse(String(init.body)) });
    const r = replies[Math.min(i++, replies.length - 1)]!;
    if (r === 'network') throw new TypeError('fetch failed');
    const body = r === 200 ? JSON.stringify({ accepted: 1, newIds: [] }) : 'err';
    return new Response(body, { status: r });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('Sender', () => {
  let dir: string;
  let t: number;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-sender-'));
    t = Date.parse('2026-11-30T23:00:00Z');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const make = (replies: Reply[]) => {
    const w = fakeWorker(replies);
    const sender = new Sender({
      url: 'https://cars-finder.example.workers.dev/ingest',
      token: 'secret-token',
      collectorId: 'home-1',
      outboxDir: path.join(dir, 'outbox'),
      fetchImpl: w.impl,
      sleep: async (ms) => {
        t += ms;
      },
      now: () => new Date(t),
      retryDelaysMs: [10, 20],
    });
    return { sender, w };
  };

  it('POSTs a valid batch with the Bearer token and pending stats', async () => {
    const { sender, w } = make([200]);
    sender.addStats(stats);
    expect(await sender.sendItems([item(1)])).toEqual({ sent: 1, buffered: 0 });
    expect(w.calls[0]!.auth).toBe('Bearer secret-token');
    expect(IngestBatchSchema.safeParse(w.calls[0]!.body).success).toBe(true);
    expect(w.calls[0]!.body.stats).toEqual(stats);
  });

  it('retries transient errors, then buffers on disk and re-sends later', async () => {
    const { sender, w } = make([503, 'network', 503, 200]);
    expect(await sender.sendItems([item(1)])).toEqual({ sent: 0, buffered: 1 });
    expect(w.calls).toHaveLength(3); // 1 + 2 retries
    expect(sender.outboxSize()).toBe(1);

    expect(await sender.flushOutbox()).toBe(1);
    expect(sender.outboxSize()).toBe(0);
    expect(w.calls[3]!.body.listings[0].listing.id).toBe('autoria:1');
  });

  it('keeps order: new batches queue behind buffered ones while offline', async () => {
    const { sender, w } = make(['network']);
    await sender.sendItems([item(1)]);
    await sender.sendItems([item(2)]);
    // First call tried 3 times, second call tried to flush once and then queued directly.
    expect(w.calls).toHaveLength(4);
    expect(sender.outboxSize()).toBe(2);
  });

  it('drops batches the Worker rejects (400) instead of retrying forever', async () => {
    const { sender, w } = make([400]);
    expect(await sender.sendItems([item(1)])).toEqual({ sent: 0, buffered: 0 });
    expect(w.calls).toHaveLength(1);
    expect(sender.outboxSize()).toBe(0);
  });

  it('keeps batches on 401 (token can be fixed without data loss)', async () => {
    const { sender } = make([401]);
    expect(await sender.sendItems([item(1)])).toEqual({ sent: 0, buffered: 1 });
  });

  it('heartbeat: empty batch only when idle, stats kept if it fails', async () => {
    const { sender, w } = make(['network', 200, 200]);
    sender.addStats(stats);
    expect(await sender.heartbeat()).toBe(false);
    expect(await sender.heartbeat()).toBe(true);
    expect(w.calls[1]!.body.listings).toEqual([]);
    expect(w.calls[1]!.body.stats).toEqual(stats); // re-attached after the failed pulse
    // Just sent: the next pulse within idle time is skipped.
    t += 10_000;
    expect(await sender.heartbeat()).toBe(true);
    expect(w.calls).toHaveLength(2);
    t += 60_000;
    await sender.heartbeat();
    expect(w.calls).toHaveLength(3);
    expect(w.calls[2]!.body.stats).toEqual(zeroStats());
  });

  it('heartbeats are never written to the offline buffer', async () => {
    const { sender } = make(['network']);
    await sender.heartbeat();
    expect(sender.outboxSize()).toBe(0);
  });

  it('caps the outbox size, dropping the oldest', async () => {
    const w = fakeWorker(['network']);
    const sender = new Sender({
      url: 'https://x.example/ingest',
      token: 't',
      collectorId: 'home-1',
      outboxDir: path.join(dir, 'outbox'),
      fetchImpl: w.impl,
      sleep: async () => {},
      now: () => new Date((t += 1000)),
      retryDelaysMs: [],
      maxOutboxFiles: 2,
    });
    for (let i = 1; i <= 4; i++) await sender.sendItems([item(i)]);
    expect(sender.outboxSize()).toBe(2);
    const files = fs.readdirSync(path.join(dir, 'outbox')).sort();
    const ids = files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, 'outbox', f), 'utf8')).listings[0].listing.id);
    expect(ids).toEqual(['autoria:3', 'autoria:4']);
  });
});
