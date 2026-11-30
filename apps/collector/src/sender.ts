import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  INGEST_MAX_BYTES,
  IngestBatchSchema,
  IngestResponseSchema,
  type FilterVerdict,
  type IngestBatch,
  type Listing,
  type Source,
} from '@cars/shared/contracts';
import { silentLogger, type Logger } from './log';
import { sleep as realSleep, type SleepFn } from './sleep';

export interface IngestItem {
  listing: Listing;
  textVerdict: FilterVerdict;
}

export type CycleStats = IngestBatch['stats'];
export const zeroStats = (): CycleStats => ({ pagesFetched: 0, httpErrors: 0, parsedCards: 0 });
export const addStats = (a: CycleStats, b: CycleStats): CycleStats => ({
  pagesFetched: a.pagesFetched + b.pagesFetched,
  httpErrors: a.httpErrors + b.httpErrors,
  parsedCards: a.parsedCards + b.parsedCards,
});

/** Small batches keep each Worker request within the Free-plan D1/subrequest budget. */
export const MAX_ITEMS_PER_BATCH = 10;
/** Headroom under the Worker's 1 MB limit. */
export const MAX_BATCH_BYTES = Math.floor(INGEST_MAX_BYTES * 0.9);

const byteLength = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8');

/**
 * Splits items into contract-valid batches (≤ 50 listings, ≤ ~900 KB each).
 * Stats go into the first batch only so the Worker does not double count.
 * No items -> one empty batch (heartbeat). Pure.
 */
export function buildBatches(
  items: readonly IngestItem[],
  stats: CycleStats,
  meta: { collectorId: string; source: Source; sentAt: string },
): IngestBatch[] {
  const make = (listings: IngestItem[], s: CycleStats): IngestBatch => ({
    collectorId: meta.collectorId,
    sentAt: meta.sentAt,
    source: meta.source,
    listings,
    stats: s,
  });
  const envelope = byteLength(make([], stats));
  const batches: IngestBatch[] = [];
  let cur: IngestItem[] = [];
  let curBytes = envelope;
  for (const item of items) {
    const size = byteLength(item) + 1;
    if (envelope + size > MAX_BATCH_BYTES) continue; // a single absurd listing; cannot be sent
    if (cur.length >= MAX_ITEMS_PER_BATCH || curBytes + size > MAX_BATCH_BYTES) {
      batches.push(make(cur, zeroStats()));
      cur = [];
      curBytes = envelope;
    }
    cur.push(item);
    curBytes += size;
  }
  if (cur.length > 0 || batches.length === 0) batches.push(make(cur, zeroStats()));
  batches[0]!.stats = { ...stats };
  return batches;
}

type PostResult = 'ok' | 'retryable' | 'rejected' | 'auth';

export interface SenderOptions {
  url: string;
  token: string;
  collectorId: string;
  /** Offline buffer directory (one JSON file per batch). */
  outboxDir: string;
  fetchImpl?: typeof fetch;
  sleep?: SleepFn;
  now?: () => Date;
  log?: Logger;
  timeoutMs?: number;
  /** Pauses between attempts of one POST; attempts = delays + 1. */
  retryDelaysMs?: number[];
  maxOutboxFiles?: number;
}

/**
 * Delivers batches to the Worker: `POST /ingest` with `Authorization: Bearer`.
 * Retries transient failures, then parks the batch on disk and re-sends it
 * (oldest first) once the network is back. Heartbeats are never buffered.
 */
export class Sender {
  private readonly o: Required<Omit<SenderOptions, 'fetchImpl'>> & { fetchImpl: typeof fetch };
  private pendingStats = zeroStats();
  private lastOkAtMs = 0;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(opts: SenderOptions) {
    this.o = {
      fetchImpl: opts.fetchImpl ?? ((...a) => fetch(...a)),
      sleep: opts.sleep ?? realSleep,
      now: opts.now ?? (() => new Date()),
      log: opts.log ?? silentLogger,
      timeoutMs: opts.timeoutMs ?? 15_000,
      retryDelaysMs: opts.retryDelaysMs ?? [2_000, 8_000],
      maxOutboxFiles: opts.maxOutboxFiles ?? 500,
      url: opts.url,
      token: opts.token,
      collectorId: opts.collectorId,
      outboxDir: opts.outboxDir,
    };
  }

  /** Counters to attach to the next outgoing batch or heartbeat. */
  addStats(s: CycleStats): void {
    this.pendingStats = addStats(this.pendingStats, s);
  }

  /** Time of the last accepted POST (epoch ms, 0 = never). */
  get lastOkAt(): number {
    return this.lastOkAtMs;
  }

  /** Sends listings (with any pending stats); buffers to disk if the Worker is unreachable. */
  sendItems(items: readonly IngestItem[], source: Source = 'autoria'): Promise<{ sent: number; buffered: number }> {
    return this.exclusive(async () => {
      if (items.length === 0) return { sent: 0, buffered: 0 };
      const stats = this.takeStats();
      const batches = buildBatches(items, stats, {
        collectorId: this.o.collectorId,
        source,
        sentAt: this.o.now().toISOString(),
      });
      await this.flushUnlocked();
      let sent = 0;
      let buffered = 0;
      let offline = this.outboxFiles().length > 0; // keep order: older buffered data first
      for (const b of batches) {
        if (!offline) {
          const r = await this.postWithRetry(b);
          if (r === 'ok') {
            sent++;
            continue;
          }
          if (r === 'rejected') continue; // logged; resending would fail again
          offline = true;
        }
        this.writeOutbox(b);
        buffered++;
      }
      return { sent, buffered };
    });
  }

  /**
   * Pulse: an empty batch, only if nothing was accepted for `idleMs`.
   * Also retries the offline buffer first. Returns true if a request succeeded.
   */
  heartbeat(source: Source = 'autoria', idleMs = 55_000): Promise<boolean> {
    return this.exclusive(async () => {
      await this.flushUnlocked();
      if (this.o.now().getTime() - this.lastOkAtMs < idleMs) return true;
      const stats = this.takeStats();
      const [batch] = buildBatches([], stats, {
        collectorId: this.o.collectorId,
        source,
        sentAt: this.o.now().toISOString(),
      });
      const r = await this.post(batch!);
      if (r !== 'ok') this.addStats(stats);
      return r === 'ok';
    });
  }

  /** Re-sends buffered batches oldest first; stops at the first failure. */
  flushOutbox(): Promise<number> {
    return this.exclusive(() => this.flushUnlocked());
  }

  outboxSize(): number {
    return this.outboxFiles().length;
  }

  private takeStats(): CycleStats {
    const s = this.pendingStats;
    this.pendingStats = zeroStats();
    return s;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async flushUnlocked(): Promise<number> {
    let sent = 0;
    for (const file of this.outboxFiles()) {
      const full = path.join(this.o.outboxDir, file);
      let batch: IngestBatch | null = null;
      try {
        const parsed = IngestBatchSchema.safeParse(JSON.parse(fs.readFileSync(full, 'utf8')));
        if (parsed.success) batch = parsed.data;
      } catch {
        // unreadable
      }
      if (!batch) {
        this.o.log.warn('outbox: dropping unreadable batch', { file });
        fs.rmSync(full, { force: true });
        continue;
      }
      const r = await this.post(batch); // single attempt per flush; the next cycle tries again
      if (r === 'ok' || r === 'rejected') {
        fs.rmSync(full, { force: true });
        if (r === 'ok') sent++;
        continue;
      }
      break;
    }
    if (sent > 0) this.o.log.info('outbox: re-sent buffered batches', { sent, left: this.outboxFiles().length });
    return sent;
  }

  private async postWithRetry(batch: IngestBatch): Promise<PostResult> {
    const delays = this.o.retryDelaysMs;
    for (let attempt = 0; ; attempt++) {
      const r = await this.post(batch);
      if (r !== 'retryable' || attempt >= delays.length) return r;
      await this.o.sleep(delays[attempt]!);
    }
  }

  private async post(batch: IngestBatch): Promise<PostResult> {
    let res: Response;
    try {
      res = await this.o.fetchImpl(this.o.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.o.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(this.o.timeoutMs),
      });
    } catch (e) {
      this.o.log.warn('ingest: network error', { error: (e as Error).message });
      return 'retryable';
    }
    const text = await res.text().catch(() => '');
    if (res.ok) {
      this.lastOkAtMs = this.o.now().getTime();
      const parsed = IngestResponseSchema.safeParse(safeJson(text));
      if (batch.listings.length > 0) {
        this.o.log.info('ingest: accepted', {
          listings: batch.listings.length,
          accepted: parsed.success ? parsed.data.accepted : null,
          newIds: parsed.success ? parsed.data.newIds.length : null,
        });
      }
      return 'ok';
    }
    if (res.status === 401 || res.status === 403) {
      this.o.log.error('ingest: unauthorized - check INGEST_TOKEN (same value as the Worker secret)', {
        status: res.status,
      });
      return 'auth';
    }
    if (res.status === 429 || res.status === 408 || res.status >= 500) {
      this.o.log.warn('ingest: transient failure', { status: res.status });
      return 'retryable';
    }
    this.o.log.error('ingest: batch rejected, dropping it', { status: res.status, body: text.slice(0, 300) });
    return 'rejected';
  }

  private outboxFiles(): string[] {
    try {
      return fs
        .readdirSync(this.o.outboxDir)
        .filter((f) => f.endsWith('.json'))
        .sort();
    } catch {
      return [];
    }
  }

  private writeOutbox(batch: IngestBatch): void {
    if (batch.listings.length === 0) return; // heartbeats are not worth buffering
    fs.mkdirSync(this.o.outboxDir, { recursive: true });
    const name = `${String(this.o.now().getTime()).padStart(13, '0')}-${randomBytes(4).toString('hex')}.json`;
    const tmp = path.join(this.o.outboxDir, `${name}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(batch));
    fs.renameSync(tmp, path.join(this.o.outboxDir, name));
    const files = this.outboxFiles();
    const excess = files.length - this.o.maxOutboxFiles;
    for (const f of files.slice(0, Math.max(0, excess))) fs.rmSync(path.join(this.o.outboxDir, f), { force: true });
    this.o.log.warn('ingest: Worker unreachable, batch buffered on disk', { files: Math.min(files.length, this.o.maxOutboxFiles) });
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
