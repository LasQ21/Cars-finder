import { sleep as realSleep, type SleepFn } from './sleep';

/** A regular desktop browser. Override with USER_AGENT if the site starts rejecting it. */
export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

export const BLOCK_BACKOFF_BASE_MS = 60_000;
export const BLOCK_BACKOFF_MAX_MS = 30 * 60_000;

/** Non-2xx response that is not a block (404, 5xx, ...). */
export class HttpError extends Error {
  override readonly name: string = 'HttpError';
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
  /** 5xx and 408 are worth retrying later; 404/410 mean the page is gone. */
  get retryable(): boolean {
    return this.status >= 500 || this.status === 408;
  }
  get gone(): boolean {
    return this.status === 404 || this.status === 410;
  }
}

/**
 * 403/429 from the site, or a request refused locally because we are still
 * in the backoff window after one. The caller must stop fetching until `untilMs`.
 */
export class BlockedError extends HttpError {
  override readonly name = 'BlockedError';
  constructor(
    status: number,
    url: string,
    readonly untilMs: number,
  ) {
    super(status, url);
    this.message = `blocked (HTTP ${status}) until ${new Date(untilMs).toISOString()}`;
  }
}

/** DNS failure, refused/reset connection, timeout, stale socket after resume... */
export class NetworkError extends Error {
  override readonly name = 'NetworkError';
  constructor(
    readonly url: string,
    readonly causeMessage: string,
  ) {
    super(`network error for ${url}: ${causeMessage}`);
  }
}

/** Exponential pause after consecutive blocks: 1, 2, 4, 8, 16, 30, 30... minutes. */
export function blockBackoffMs(consecutiveBlocks: number): number {
  const n = Math.max(1, consecutiveBlocks);
  return Math.min(BLOCK_BACKOFF_MAX_MS, BLOCK_BACKOFF_BASE_MS * 2 ** (n - 1));
}

/** `Retry-After` in seconds or as an HTTP date; null if absent/invalid. */
export function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - nowMs) : null;
}

export interface PoliteFetcherOptions {
  userAgent?: string;
  /** Minimum pause between two requests to the site (≥ 3 s). */
  minGapMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: SleepFn;
}

/**
 * The only way the collector talks to a marketplace: one request at a time,
 * at least `minGapMs` apart, browser-like headers, hard timeout, and an
 * exponential pause (up to 30 min) after 403/429.
 */
export class PoliteFetcher {
  private readonly ua: string;
  private readonly minGapMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: SleepFn;
  private chain: Promise<unknown> = Promise.resolve();
  private lastRequestAt = 0;
  private consecutiveBlocks = 0;
  private blockedUntilMs = 0;
  private lastBlockStatus = 429;

  constructor(opts: PoliteFetcherOptions = {}) {
    this.ua = opts.userAgent ?? DEFAULT_USER_AGENT;
    this.minGapMs = Math.max(3_000, opts.minGapMs ?? 3_000);
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.fetchImpl = opts.fetchImpl ?? ((...a) => fetch(...a));
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? realSleep;
  }

  /** Epoch ms until which requests are refused (0 = not blocked). */
  get blockedUntil(): number {
    // Guard against a wall clock that jumped backwards: never more than the max backoff ahead.
    const cap = this.now() + BLOCK_BACKOFF_MAX_MS;
    return Math.min(this.blockedUntilMs, cap);
  }

  /** GET a page as text. Serialized: concurrent callers queue up. */
  getText(url: string): Promise<string> {
    const run = this.chain.then(() => this.doGet(url));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async doGet(url: string): Promise<string> {
    const blockedUntil = this.blockedUntil;
    if (blockedUntil > this.now()) throw new BlockedError(this.lastBlockStatus, url, blockedUntil);

    // Clamp to [0, minGap] so a wall-clock jump cannot cause a huge or negative wait.
    const wait = Math.min(this.minGapMs, Math.max(0, this.lastRequestAt + this.minGapMs - this.now()));
    if (wait > 0) await this.sleep(wait);
    this.lastRequestAt = this.now();

    let res: Response;
    let body: string;
    try {
      res = await this.fetchImpl(url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': this.ua,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'uk-UA,uk;q=0.9,ru;q=0.8,en;q=0.6',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.ok) {
        body = await res.text();
      } else {
        body = '';
        // Release the socket; the error body is not needed. Not awaited: cancel may wait on a tee'd branch.
        void res.body?.cancel().catch(() => undefined);
      }
    } catch (e) {
      throw new NetworkError(url, errorMessage(e));
    } finally {
      this.lastRequestAt = this.now();
    }

    if (res.status === 403 || res.status === 429) {
      this.consecutiveBlocks++;
      this.lastBlockStatus = res.status;
      const retryAfter = parseRetryAfter(res.headers.get('retry-after'), this.now()) ?? 0;
      const pause = Math.min(BLOCK_BACKOFF_MAX_MS, Math.max(retryAfter, blockBackoffMs(this.consecutiveBlocks)));
      this.blockedUntilMs = this.now() + pause;
      throw new BlockedError(res.status, url, this.blockedUntilMs);
    }
    if (!res.ok) throw new HttpError(res.status, url);
    this.consecutiveBlocks = 0;
    return body;
  }
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) {
    const cause = (e as Error & { cause?: unknown }).cause;
    const causeMsg = cause instanceof Error ? cause.message : cause ? String(cause) : '';
    return causeMsg ? `${e.name}: ${e.message} (${causeMsg})` : `${e.name}: ${e.message}`;
  }
  return String(e);
}
