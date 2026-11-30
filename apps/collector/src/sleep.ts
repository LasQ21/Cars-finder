export type SleepFn = (ms: number, signal?: AbortSignal) => Promise<void>;

const CHUNK_MS = 5_000;

/**
 * Sleep that survives laptop sleep/hibernate and clock jumps.
 *
 * Timers may or may not advance while the OS is suspended (platform-dependent),
 * so we sleep in short chunks and stop as soon as EITHER the monotonic clock
 * OR the wall clock says the time is up. After a resume the loop therefore
 * wakes within ~5 s instead of finishing a stale timer; a backwards wall-clock
 * jump (NTP fix) cannot stretch the sleep because the monotonic clock still ends it.
 * Resolves early (without throwing) when `signal` aborts.
 */
export const sleep: SleepFn = async (ms, signal) => {
  if (ms <= 0 || signal?.aborted) return;
  const monoEnd = performance.now() + ms;
  const wallEnd = Date.now() + ms;
  while (!signal?.aborted) {
    const left = Math.min(monoEnd - performance.now(), wallEnd - Date.now());
    if (left <= 0) return;
    await new Promise<void>((resolve) => {
      const t = setTimeout(done, Math.min(left, CHUNK_MS));
      function done() {
        signal?.removeEventListener('abort', done);
        clearTimeout(t);
        resolve();
      }
      signal?.addEventListener('abort', done, { once: true });
    });
  }
};

/** Uniform random integer in [minMs, maxMs]. */
export function jitter(minMs: number, maxMs: number, rand: () => number = Math.random): number {
  const lo = Math.min(minMs, maxMs);
  const hi = Math.max(minMs, maxMs);
  return Math.round(lo + rand() * (hi - lo));
}
