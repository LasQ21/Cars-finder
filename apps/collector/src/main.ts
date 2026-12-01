// Collector entry point: poll AUTO.RIA and OLX -> parse -> text filters -> POST /ingest.
import path from 'node:path';
import { textVerdict } from '@cars/core';
import { ConfigError, loadConfig, loadDotEnv, type Config } from './config';
import { createLogger } from './log';
import { createRunners, runRound } from './round';
import { Sender } from './sender';
import { jitter, sleep } from './sleep';

/** Retry delay when page 0 failed for network reasons (e.g. Wi-Fi not up yet after resume). */
const OFFLINE_RETRY_MS = 20_000;

async function main(): Promise<void> {
  loadDotEnv(path.resolve('.env'));
  let cfg: Config;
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

  const runners = createRunners(cfg);
  const sender = new Sender({
    url: cfg.ingestUrl,
    token: cfg.ingestToken,
    collectorId: cfg.collectorId,
    outboxDir: path.join(cfg.stateDir, 'outbox'),
    log,
  });

  log.info('collector started', {
    collectorId: cfg.collectorId,
    sources: runners.map((r) => ({
      source: r.source.id,
      seen: Object.keys(r.state.seen).length,
      pending: r.state.pending.length,
      firstPage: r.source.searchUrl(0),
    })),
    outbox: sender.outboxSize(),
  });

  // Heartbeat loop: independent of polling, so the Worker knows we are alive
  // even while we are backing off after a 403/429.
  const heartbeatSource = runners[0]!.source.id;
  const heartbeatLoop = (async () => {
    while (!stop.signal.aborted) {
      try {
        await sender.heartbeat(heartbeatSource, cfg.heartbeatSec * 1000 - 5_000);
      } catch (e) {
        log.warn('heartbeat failed', { error: (e as Error).message });
      }
      await sleep(cfg.heartbeatSec * 1000, stop.signal);
    }
  })();

  let lastLoopAt = Date.now();
  while (!stop.signal.aborted) {
    const gap = Date.now() - lastLoopAt;
    if (gap > cfg.pollMaxSec * 1000 * 3) {
      // Laptop slept/hibernated or the process was frozen. Sockets in the
      // keep-alive pool may be dead; the request timeout + retry covers that,
      // and catch-up (all cards new -> next page) recovers missed listings.
      log.info('resumed after a long pause (sleep/hibernate?)', { pausedSec: Math.round(gap / 1000) });
    }

    const round = await runRound(runners, {
      sender,
      verdict: (l) => textVerdict(l, cfg.customStopWords),
      now: () => new Date(),
      log,
      cycle: {
        maxPages: cfg.maxCatchupPages,
        detailsPerCycle: cfg.detailsPerCycle,
        pendingMaxAgeMs: cfg.pendingMaxAgeMin * 60_000,
        maxDetailAttempts: 3,
        resendSeen: cfg.resendSeen,
      },
    });

    let nextDelay = jitter(cfg.pollMinSec * 1000, cfg.pollMaxSec * 1000);
    if (round.allBlockedUntil > Date.now()) {
      // Every site asked us to slow down: sleep until the first backoff ends.
      nextDelay = Math.max(nextDelay, round.allBlockedUntil - Date.now());
      log.warn('all sites asked us to slow down, pausing', { minutes: Math.round(nextDelay / 60_000) });
    } else if (round.offline) {
      nextDelay = OFFLINE_RETRY_MS;
    }

    lastLoopAt = Date.now();
    await sleep(nextDelay, stop.signal);
  }

  await heartbeatLoop.catch(() => undefined);
  for (const r of runners) r.saveState(r.state);
  log.info('collector stopped');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
