import fs from 'node:fs';
import type { Source } from '@cars/shared/contracts';
import { DEFAULT_USER_AGENT } from './http';
import type { LogLevel } from './log';
import { KHARKIV_STATE_ID } from './sources/autoria/url';
import { isOlxSearchUrl } from './sources/olx/url';

/**
 * Every marketplace the collector can poll, in polling order. RST.ua (`rst`) is
 * deliberately not here yet: its parser waits for a page captured from home
 * (`pnpm rst-probe`), so existing setups keep polling exactly autoria + olx.
 */
export const ALL_SOURCES: readonly Source[] = ['autoria', 'olx'];

export interface Config {
  ingestUrl: string;
  ingestToken: string;
  collectorId: string;
  pollMinSec: number;
  pollMaxSec: number;
  /** Pause between any two requests to the marketplace. */
  minGapSec: number;
  requestTimeoutSec: number;
  maxCatchupPages: number;
  detailsPerCycle: number;
  pendingMaxAgeMin: number;
  heartbeatSec: number;
  resendSeen: 'changed' | 'all';
  stateDir: string;
  logDir: string | null;
  logStdout: boolean;
  logLevel: LogLevel;
  /** AUTO.RIA state (oblast) id; 7 = Kharkiv. */
  regionId: number;
  priceToUsd: number;
  /** Optional full search URL copied from the browser (its `page` param is replaced). */
  searchUrl: string | null;
  /** Enabled marketplaces, polled in this order every cycle (SOURCES=autoria,olx). */
  sources: Source[];
  /** Optional OLX search URL copied from the browser (its `page` param is replaced). */
  olxSearchUrl: string | null;
  userAgent: string;
  customStopWords: string[];
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

type Env = Record<string, string | undefined>;

/** Reads and validates settings from environment variables. Pure (no I/O). */
export function loadConfig(env: Env): Config {
  const problems: string[] = [];
  const get = (k: string) => env[k]?.trim() || undefined;
  const int = (k: string, def: number, min: number, max: number): number => {
    const raw = get(k);
    if (raw === undefined) return def;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) {
      problems.push(`${k} must be an integer in [${min}, ${max}], got "${raw}"`);
      return def;
    }
    return n;
  };

  const ingestUrl = get('INGEST_URL') ?? '';
  if (!ingestUrl) problems.push('INGEST_URL is required');
  else if (!/^https:\/\//.test(ingestUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ingestUrl))
    problems.push('INGEST_URL must be https:// (http:// only for localhost)');

  const ingestToken = get('INGEST_TOKEN') ?? '';
  if (!ingestToken || ingestToken === 'replace-me') problems.push('INGEST_TOKEN is required');

  const collectorId = get('COLLECTOR_ID') ?? 'home-1';
  if (collectorId.length > 64) problems.push('COLLECTOR_ID must be ≤ 64 chars');

  const pollMinSec = int('POLL_MIN_SEC', 60, 30, 3600);
  const pollMaxSec = int('POLL_MAX_SEC', 90, 30, 3600);
  if (pollMaxSec < pollMinSec) problems.push('POLL_MAX_SEC must be ≥ POLL_MIN_SEC');

  const resend = get('RESEND_SEEN') ?? 'changed';
  if (resend !== 'changed' && resend !== 'all') problems.push('RESEND_SEEN must be "changed" or "all"');

  const level = (get('LOG_LEVEL') ?? 'info') as LogLevel;
  if (!['debug', 'info', 'warn', 'error'].includes(level)) problems.push('LOG_LEVEL must be debug|info|warn|error');

  const searchUrl = get('AUTORIA_SEARCH_URL') ?? null;
  if (searchUrl && !/^https:\/\/auto\.ria\.com\/(uk\/|ru\/)?search\/\?/.test(searchUrl))
    problems.push('AUTORIA_SEARCH_URL must be a public https://auto.ria.com/uk/search/?... URL');

  const olxSearchUrl = get('OLX_SEARCH_URL') ?? null;
  if (olxSearchUrl && !isOlxSearchUrl(olxSearchUrl))
    problems.push('OLX_SEARCH_URL must be a public https://www.olx.ua/uk/transport/legkovye-avtomobili/... URL');

  const sources = parseSources(get('SOURCES'), problems);

  const logDir = get('LOG_DIR');

  const cfg: Config = {
    ingestUrl,
    ingestToken,
    collectorId,
    pollMinSec,
    pollMaxSec,
    minGapSec: int('MIN_GAP_SEC', 3, 3, 120),
    requestTimeoutSec: int('REQUEST_TIMEOUT_SEC', 20, 5, 120),
    maxCatchupPages: int('MAX_CATCHUP_PAGES', 5, 1, 5),
    detailsPerCycle: int('DETAILS_PER_CYCLE', 8, 0, 20),
    pendingMaxAgeMin: int('PENDING_MAX_AGE_MIN', 120, 5, 24 * 60),
    heartbeatSec: int('HEARTBEAT_SEC', 60, 30, 600),
    resendSeen: resend === 'all' ? 'all' : 'changed',
    stateDir: get('STATE_DIR') ?? './state',
    logDir: logDir === 'none' ? null : (logDir ?? './logs'),
    logStdout: get('LOG_STDOUT') !== '0',
    logLevel: level,
    regionId: int('AUTORIA_STATE_ID', KHARKIV_STATE_ID, 1, 100),
    priceToUsd: int('PRICE_TO_USD', 12000, 500, 1_000_000),
    searchUrl,
    sources,
    olxSearchUrl,
    userAgent: get('USER_AGENT') ?? DEFAULT_USER_AGENT,
    customStopWords: (get('CUSTOM_STOP_WORDS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };

  if (problems.length) throw new ConfigError(`Invalid configuration:\n  - ${problems.join('\n  - ')}`);
  return cfg;
}

/** `SOURCES=autoria,olx` -> ['autoria', 'olx'] in canonical order; default: all. */
export function parseSources(raw: string | undefined, problems: string[]): Source[] {
  if (raw === undefined) return [...ALL_SOURCES];
  const wanted = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const unknown = wanted.filter((s) => !(ALL_SOURCES as readonly string[]).includes(s));
  if (unknown.length) problems.push(`SOURCES: unknown source(s) ${unknown.join(', ')} (allowed: ${ALL_SOURCES.join(', ')})`);
  const out = ALL_SOURCES.filter((s) => wanted.includes(s));
  if (out.length === 0 && unknown.length === 0) problems.push('SOURCES must list at least one source');
  return out;
}

/**
 * Loads `.env` from the working directory into process.env (existing variables
 * win) using Node's built-in loader, so no dotenv dependency is needed.
 * Equivalent to `node --env-file=.env`.
 */
export function loadDotEnv(file = '.env'): boolean {
  if (!fs.existsSync(file)) return false;
  const loader = (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile;
  if (typeof loader !== 'function') return false; // Node < 20.12: use `node --env-file=.env`
  loader(file);
  return true;
}
