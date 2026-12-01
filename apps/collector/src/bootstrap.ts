// One-off bootstrap of the market price base.
//
//   pnpm --filter @cars/collector bootstrap      # AUTO.RIA Kharkiv 20 + Ukraine 30 pages, OLX Kharkiv 10 pages
//   pnpm --filter @cars/collector bootstrap -- --kharkiv-pages 10 --ukraine-pages 0 --olx-pages 5
//
// Reads public search pages (AUTO.RIA: 100 cards each; OLX: ~40 organic + promoted
// ads each; newest first, same filters as the live collector) and sends the cards to
// the Worker with mode "backfill": they are stored only as comparables for market
// medians — no notifications, no heartbeat. OLX is read for Kharkiv oblast only and
// only if it is enabled in SOURCES. Polite: one request at a time, ≥ 8 s apart; a
// block on one site stops that site only.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { textVerdict } from '@cars/core';
import { INGEST_MAX_BYTES, IngestBatchSchema, type IngestBatch } from '@cars/shared/contracts';
import { ConfigError, loadConfig, loadDotEnv } from './config';
import { BlockedError, PoliteFetcher } from './http';
import { buildOlxSearchUrl, withOlxPage } from './sources/olx/url';
import { parseOlxSearchPageDetailed } from './sources/olx/search';
import { createLogger } from './log';
import type { IngestItem } from './sender';
import { buildSearchUrl, KHARKIV_STATE_ID } from './sources/autoria/url';
import { parseSearchPageDetailed } from './sources/autoria/search';
import { ParseError } from './sources/errors';
import type { Listing, Source } from '@cars/shared/contracts';

export const BOOTSTRAP_PAGE_SIZE = 100;
export const BOOTSTRAP_BATCH = 50;
/** OLX shows at most 25 result pages. */
export const OLX_MAX_PAGES = 25;

export interface BootstrapPlan {
  label: string;
  site: Source;
  /** AUTO.RIA oblast id (null = all Ukraine); unused for OLX (always Kharkiv oblast). */
  stateId: number | null;
  pages: number;
}

export interface BootstrapArgs {
  kharkiv: number;
  ukraine: number;
  olx: number;
  gapSec: number;
}

export function parseArgs(argv: readonly string[]): BootstrapArgs {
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
    olx: Math.min(num('--olx-pages', 10), OLX_MAX_PAGES),
    gapSec: Math.max(num('--gap-sec', 8), 5),
  };
}

/** Split items into backfill batches that fit the Worker's size and count limits. */
export function backfillBatches(
  items: readonly IngestItem[],
  collectorId: string,
  sentAt: string,
  source: Source = 'autoria',
): IngestBatch[] {
  const out: IngestBatch[] = [];
  const make = (listings: IngestItem[]): IngestBatch => ({
    collectorId,
    sentAt,
    source,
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

/** Plans in run order; OLX only when enabled in SOURCES. */
export function bootstrapPlans(args: BootstrapArgs, sources: readonly Source[]): BootstrapPlan[] {
  const plans: BootstrapPlan[] = [];
  if (sources.includes('autoria')) {
    plans.push({ label: 'AUTO.RIA Kharkiv oblast', site: 'autoria', stateId: KHARKIV_STATE_ID, pages: args.kharkiv });
    plans.push({ label: 'AUTO.RIA all Ukraine', site: 'autoria', stateId: null, pages: args.ukraine });
  }
  if (sources.includes('olx')) plans.push({ label: 'OLX Kharkiv oblast', site: 'olx', stateId: null, pages: args.olx });
  return plans.filter((p) => p.pages > 0);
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
  // One polite fetcher per site: a block on OLX must not pause AUTO.RIA and vice versa.
  const fetchers = new Map<Source, PoliteFetcher>();
  const fetcherFor = (site: Source) => {
    let f = fetchers.get(site);
    if (!f) {
      f = new PoliteFetcher({
        userAgent: cfg.userAgent,
        minGapMs: args.gapSec * 1000,
        timeoutMs: cfg.requestTimeoutSec * 1000,
      });
      fetchers.set(site, f);
    }
    return f;
  };
  const plans = bootstrapPlans(args, cfg.sources);

  let total = 0;
  let hidden = 0;
  const blockedSites = new Set<Source>();
  const sentIds = new Set<string>(); // OLX repeats promoted ads on every page
  for (const plan of plans) {
    if (blockedSites.has(plan.site)) continue;
    let retried = false;
    for (let page = 0; page < plan.pages; page++) {
      const url =
        plan.site === 'olx'
          ? cfg.olxSearchUrl
            ? withOlxPage(cfg.olxSearchUrl, page)
            : buildOlxSearchUrl({ priceToUsd: cfg.priceToUsd, page })
          : buildSearchUrl({ stateId: plan.stateId, priceToUsd: cfg.priceToUsd, page, pageSize: BOOTSTRAP_PAGE_SIZE });
      let html: string;
      try {
        html = await fetcherFor(plan.site).getText(url);
      } catch (e) {
        if (e instanceof BlockedError) {
          log.warn('site asked us to slow down — skipping it (safe to re-run later)', { site: plan.site });
          blockedSites.add(plan.site);
          break;
        }
        log.warn('page fetch failed, skipping', { plan: plan.label, page, error: (e as Error).message });
        continue;
      }
      let listings: Listing[];
      try {
        const fetchedAt = new Date();
        listings =
          plan.site === 'olx'
            ? parseOlxSearchPageDetailed(html, { fetchedAt }).listings
            : parseSearchPageDetailed(html, { fetchedAt, regionId: plan.stateId }).listings;
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        const file = saveDebugPage(html, plan, page);
        const title = /<title>([^<]{0,120})/i.exec(html)?.[1] ?? '?';
        log.warn('page without listings (site check / end of results / layout change)', {
          plan: plan.label, page, code: e.code, title, saved: file,
        });
        if (page > 0 || retried) break; // end of results for this plan, or the site keeps refusing: next plan
        retried = true;
        log.info('waiting 60 s and retrying once');
        await new Promise((r) => setTimeout(r, 60_000));
        page--;
        continue;
      }
      const fresh = listings.filter((l) => !sentIds.has(l.id));
      if (listings.length === 0) break;
      for (const l of fresh) sentIds.add(l.id);
      const items: IngestItem[] = fresh.map((listing) => ({
        listing,
        textVerdict: textVerdict(listing, cfg.customStopWords),
      }));
      hidden += items.filter((i) => i.textVerdict.hide).length;
      for (const b of backfillBatches(items, `${cfg.collectorId}-bootstrap`, new Date().toISOString(), plan.site)) {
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
  const name = plan.site === 'olx' ? 'olx' : String(plan.stateId ?? 'ua');
  const file = path.join(dir, `bootstrap-${name}-p${page}.html`);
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
