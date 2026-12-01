// One-off bootstrap of the market price base.
//
//   pnpm --filter @cars/collector bootstrap                # Kharkiv 20 pages + Ukraine 30 pages
//   pnpm --filter @cars/collector bootstrap -- --kharkiv-pages 10 --ukraine-pages 0
//
// Reads public AUTO.RIA search pages (100 cards each, newest first, same filters as
// the live collector) and sends the cards to the Worker with mode "backfill": they
// are stored only as comparables for market medians — no notifications, no heartbeat.
// Polite: one request at a time, ≥ 8 s apart, stops on a block or an empty page.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { textVerdict } from '@cars/core';
import { INGEST_MAX_BYTES, IngestBatchSchema, type IngestBatch } from '@cars/shared/contracts';
import { ConfigError, loadConfig, loadDotEnv } from './config';
import { BlockedError, PoliteFetcher } from './http';
import { createLogger } from './log';
import type { IngestItem } from './sender';
import { buildSearchUrl, KHARKIV_STATE_ID } from './sources/autoria/url';
import { parseSearchPageDetailed } from './sources/autoria/search';
import { ParseError } from './sources/autoria/errors';
import type { Listing } from '@cars/shared/contracts';

export const BOOTSTRAP_PAGE_SIZE = 100;
export const BOOTSTRAP_BATCH = 50;

export interface BootstrapPlan {
  label: string;
  stateId: number | null;
  pages: number;
}

export function parseArgs(argv: readonly string[]): { kharkiv: number; ukraine: number; gapSec: number } {
  const num = (flag: string, def: number) => {
    const i = argv.indexOf(flag);
    if (i < 0) return def;
    const n = Number(argv[i + 1]);
    if (!Number.isInteger(n) || n < 0) throw new Error(`${flag} expects a non-negative integer`);
    return n;
  };
  return {
    kharkiv: Math.min(num('--kharkiv-pages', 20), 50),
    ukraine: Math.min(num('--ukraine-pages', 30), 50),
    gapSec: Math.max(num('--gap-sec', 8), 5),
  };
}

/** Split items into backfill batches that fit the Worker's size and count limits. */
export function backfillBatches(items: readonly IngestItem[], collectorId: string, sentAt: string): IngestBatch[] {
  const out: IngestBatch[] = [];
  const make = (listings: IngestItem[]): IngestBatch => ({
    collectorId,
    sentAt,
    source: 'autoria',
    mode: 'backfill',
    listings,
    stats: { pagesFetched: 0, httpErrors: 0, parsedCards: 0 },
  });
  let cur: IngestItem[] = [];
  for (const item of items) {
    const next = [...cur, item];
    if (next.length > BOOTSTRAP_BATCH || JSON.stringify(make(next)).length * 2 > INGEST_MAX_BYTES * 0.9) {
      out.push(make(cur));
      cur = [item];
    } else cur = next;
  }
  if (cur.length) out.push(make(cur));
  return out;
}

async function post(url: string, token: string, batch: IngestBatch): Promise<void> {
  IngestBatchSchema.parse(batch);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) return;
      if (res.status === 400 || res.status === 401) throw new Error(`ingest rejected: ${res.status} ${await res.text()}`);
      throw new Error(`ingest ${res.status}`);
    } catch (e) {
      if (attempt >= 4 || String(e).includes('rejected')) throw e;
      await new Promise((r) => setTimeout(r, 3_000 * attempt));
    }
  }
}

async function main(): Promise<void> {
  loadDotEnv(path.resolve('.env'));
  let cfg;
  try {
    cfg = loadConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      process.exit(2);
    }
    throw e;
  }
  const args = parseArgs(process.argv.slice(2));
  const log = createLogger({ level: 'info', dir: null, stdout: true });
  const fetcher = new PoliteFetcher({
    userAgent: cfg.userAgent,
    minGapMs: args.gapSec * 1000,
    timeoutMs: cfg.requestTimeoutSec * 1000,
  });
  const plans: BootstrapPlan[] = [
    { label: 'Kharkiv oblast', stateId: KHARKIV_STATE_ID, pages: args.kharkiv },
    { label: 'all Ukraine', stateId: null, pages: args.ukraine },
  ];

  let total = 0;
  let hidden = 0;
  let retried = false;
  for (const plan of plans) {
    for (let page = 0; page < plan.pages; page++) {
      const url = buildSearchUrl({
        stateId: plan.stateId,
        priceToUsd: cfg.priceToUsd,
        page,
        pageSize: BOOTSTRAP_PAGE_SIZE,
      });
      let html: string;
      try {
        html = await fetcher.getText(url);
      } catch (e) {
        if (e instanceof BlockedError) {
          log.warn('site asked us to slow down — stopping bootstrap (safe to re-run later)');
          return finish(total, hidden, log);
        }
        log.warn('page fetch failed, skipping', { plan: plan.label, page, error: (e as Error).message });
        continue;
      }
      let listings: Listing[];
      try {
        listings = parseSearchPageDetailed(html, { fetchedAt: new Date(), regionId: plan.stateId }).listings;
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        const file = saveDebugPage(html, plan, page);
        const title = /<title>([^<]{0,120})/i.exec(html)?.[1] ?? '?';
        log.warn('page without listings (site check / end of results / layout change)', {
          plan: plan.label, page, code: e.code, title, saved: file,
        });
        if (page > 0 || retried) {
          retried = false;
          break; // end of results for this plan, or the site keeps refusing: next plan
        }
        retried = true;
        log.info('waiting 60 s and retrying once');
        await new Promise((r) => setTimeout(r, 60_000));
        page--;
        continue;
      }
      if (listings.length === 0) break;
      const items: IngestItem[] = listings.map((listing) => ({
        listing,
        textVerdict: textVerdict(listing, cfg.customStopWords),
      }));
      hidden += items.filter((i) => i.textVerdict.hide).length;
      for (const b of backfillBatches(items, `${cfg.collectorId}-bootstrap`, new Date().toISOString())) {
        await post(cfg.ingestUrl, cfg.ingestToken, b);
      }
      total += items.length;
      log.info('page stored', { plan: plan.label, page: page + 1, of: plan.pages, cards: items.length, total });
    }
  }
  finish(total, hidden, log);
}

function saveDebugPage(html: string, plan: BootstrapPlan, page: number): string {
  const dir = path.resolve('logs');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `bootstrap-${plan.stateId ?? 'ua'}-p${page}.html`);
  writeFileSync(file, html);
  return file;
}

function finish(total: number, hidden: number, log: ReturnType<typeof createLogger>): void {
  log.info('bootstrap done', { listings: total, hiddenByFilters: hidden });
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('src', 'bootstrap.ts'))) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
