import fs from 'node:fs';
import path from 'node:path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface Logger {
  debug(msg: string, extra?: Record<string, unknown>): void;
  info(msg: string, extra?: Record<string, unknown>): void;
  warn(msg: string, extra?: Record<string, unknown>): void;
  error(msg: string, extra?: Record<string, unknown>): void;
}

export interface LoggerOptions {
  level?: LogLevel;
  /** Directory for `collector.log`; null = stdout only. */
  dir?: string | null;
  /** Also print to stdout/stderr (off under Task Scheduler, where nobody reads it). */
  stdout?: boolean;
  /** Rotate when the file grows beyond this size. */
  maxBytes?: number;
  /** Rotated files kept: collector.1.log ... collector.N.log. */
  keep?: number;
}

/**
 * Line-oriented logger: stdout + optional rotating file (useful under Task
 * Scheduler, where stdout goes nowhere). Never pass phone numbers or tokens here.
 */
export function createLogger(opts: LoggerOptions = {}): Logger {
  const min = ORDER[opts.level ?? 'info'];
  const maxBytes = opts.maxBytes ?? 5_000_000;
  const keep = opts.keep ?? 3;
  const file = opts.dir ? path.join(opts.dir, 'collector.log') : null;
  if (opts.dir) fs.mkdirSync(opts.dir, { recursive: true });

  const rotate = () => {
    if (!file || !opts.dir) return;
    try {
      if (fs.statSync(file).size < maxBytes) return;
    } catch {
      return;
    }
    for (let i = keep - 1; i >= 1; i--) {
      const from = path.join(opts.dir, `collector.${i}.log`);
      if (fs.existsSync(from)) fs.renameSync(from, path.join(opts.dir, `collector.${i + 1}.log`));
    }
    fs.renameSync(file, path.join(opts.dir, 'collector.1.log'));
  };

  const write = (level: LogLevel, msg: string, extra?: Record<string, unknown>) => {
    if (ORDER[level] < min) return;
    const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${msg}${
      extra && Object.keys(extra).length ? ' ' + JSON.stringify(extra) : ''
    }`;
    if (opts.stdout !== false) (level === 'error' || level === 'warn' ? console.error : console.log)(line);
    if (file) {
      try {
        rotate();
        fs.appendFileSync(file, line + '\n');
      } catch {
        // Logging must never crash the collector.
      }
    }
  };

  return {
    debug: (m, e) => write('debug', m, e),
    info: (m, e) => write('info', m, e),
    warn: (m, e) => write('warn', m, e),
    error: (m, e) => write('error', m, e),
  };
}

export const silentLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} };
