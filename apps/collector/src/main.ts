// Collector entry point: poll AUTO.RIA -> parse -> text filters -> POST /ingest.
import path from 'node:path';
import { textVerdict } from '@cars/core';
import { ConfigError, loadConfig, loadDotEnv } from './config';
import { PoliteFetcher } from './http';
import { createLogger } from './log';
import { runCycle } from './poll';
import { Sender } from './sender';
import { jitter, sleep } from './sleep';
import { createAutoriaSource } from './sources/autoria';
import { StateStore } from './state';

/** Retry delay when page 0 failed for network reasons (e.g. Wi-Fi not up yet after resume). */
const OFFLINE_RETRY_MS = 20_000;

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

  const log = createLogger({ level: cfg.logLevel, dir: cfg.logDir, stdout: cfg.logStdout });
  const stop = new AbortController();
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(sig, () => {
      log.info(`received ${sig}, stopping after the current step`);
      stop.abort();
    });
  }
  process.on('unhandledRejection', (e) => log.error('unhandled rejection', { error: String(e) }));

  const store = new StateStore(cfg.stateDir);
  const state = store.load();
  const fetcher = new PoliteFetcher({
    userAgent: cfg.userAgent,
    minGapMs: cfg.minGapSec * 1000,
    timeoutMs: cfg.requestTimeoutSec * 1000,
  });
  const sender = new Sender({
    url: cfg.ingestUrl,
    token: cfg.ingestToken,
    collectorId: cfg.collectorId,
    outboxDir: path.join(cfg.stateDir, 'outbox'),
    log,
  });
  const source = createAutoriaSource({
    stateId: cfg.regionId,
    priceToUsd: cfg.priceToUsd,
    searchUrl: cfg.searchUrl,
  });

  log.info('collector started', {
    collectorId: cfg.collectorId,
    seen: Object.keys(state.seen).length,
    pending: state.pending.length,
    outbox: sender.outboxSize(),
    firstPage: source.searchUrl(0),
  });

  // Heartbeat loop: independent of polling, so the Worker knows we are alive
  // even while we are backing off after a 403/429.
  const heartbeatLoop = (async () => {
    while (!stop.signal.aborted) {
      try {
        await sender.heartbeat(source.id, cfg.heartbeatSec * 1000 - 5_000);
      } catch (e) {
        log.warn('heartbeat failed', { error: (e as Error).message });
      }
      await sleep(cfg.heartbeatSec * 1000, stop.signal);
    }
  })();

  let lastLoopAt = Date.now();
  while (!stop.signal.aborted) {
    const loopStart = Date.now();
    const gap = loopStart - lastLoopAt;
    if (gap > cfg.pollMaxSec * 1000 * 3) {
      // Laptop slept/hibernated or the process was frozen. Sockets in the
      // keep-alive pool may be dead; the request timeout + retry covers that,
      // and catch-up (all cards new -> next page) recovers missed listings.
      log.info('resumed after a long pause (sleep/hibernate?)', { pausedSec: Math.round(gap / 1000) });
    }

    const blockedUntil = fetcher.blockedUntil;
    if (blockedUntil > Date.now()) {
      const waitMs = blockedUntil - Date.now();
      log.warn('site asked us to slow down, pausing', { minutes: Math.round(waitMs / 60_000) });
      await sleep(waitMs, stop.signal);
      lastLoopAt = Date.now();
      continue;
    }

    let nextDelay = jitter(cfg.pollMinSec * 1000, cfg.pollMaxSec * 1000);
    try {
      const r = await runCycle(
        state,
        {
          source,
          get: (url) => fetcher.getText(url),
          verdict: (l) => textVerdict(l, cfg.customStopWords),
          now: () => new Date(),
          log,
        },
        {
          maxPages: cfg.maxCatchupPages,
          detailsPerCycle: cfg.detailsPerCycle,
          pendingMaxAgeMs: cfg.pendingMaxAgeMin * 60_000,
          maxDetailAttempts: 3,
          resendSeen: cfg.resendSeen,
        },
      );
      store.save(state);
      sender.addStats(r.stats);
      const sent = await sender.sendItems(r.items, source.id);
      log.info('cycle done', {
        pages: r.pagesFetched,
        cards: r.stats.parsedCards,
        new: r.newCount,
        pending: state.pending.length,
        sent: r.items.length,
        buffered: sent.buffered,
        httpErrors: r.stats.httpErrors,
      });
      if (r.offline) nextDelay = OFFLINE_RETRY_MS;
    } catch (e) {
      // Disk full, a bug, ... keep the process alive; pm2/Task Scheduler restarts cover crashes anyway.
      log.error('cycle crashed', { error: (e as Error).stack ?? String(e) });
    }

    lastLoopAt = Date.now();
    await sleep(nextDelay, stop.signal);
  }

  await heartbeatLoop.catch(() => undefined);
  store.save(state);
  log.info('collector stopped');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
