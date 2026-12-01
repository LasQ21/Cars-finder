import { describe, expect, it } from 'vitest';
import { IngestBatchSchema } from '@cars/shared/contracts';
import { backfillBatches, BOOTSTRAP_BATCH, bootstrapPlans, parseArgs } from './bootstrap';
import { buildSearchUrl } from './sources/autoria/url';
import { makeListing } from './testing/fixtures';

describe('bootstrap', () => {
  it('parses args with safe bounds', () => {
    expect(parseArgs([])).toEqual({ kharkiv: 20, ukraine: 30, olx: 10, gapSec: 8 });
    expect(parseArgs(['--', '--kharkiv-pages', '5', '--ukraine-pages', '0', '--olx-pages', '3', '--gap-sec', '1'])).toEqual({
      kharkiv: 5,
      ukraine: 0,
      olx: 3,
      gapSec: 5,
    });
    expect(parseArgs(['--ukraine-pages', '999']).ukraine).toBe(50);
    expect(parseArgs(['--olx-pages', '999']).olx).toBe(25);
    expect(() => parseArgs(['--kharkiv-pages', 'x'])).toThrow();
  });

  it('builds all-Ukraine URLs without the oblast filter and with page size', () => {
    const u = buildSearchUrl({ stateId: null, priceToUsd: 12000, page: 2, pageSize: 100 });
    expect(u).not.toContain('state');
    expect(u).toContain('limit=100');
    expect(u).toContain('page=2');
    expect(buildSearchUrl({ stateId: 7, priceToUsd: 12000, page: 0 })).toContain('state%5B0%5D=7');
  });

  it('plans: AUTO.RIA Kharkiv + Ukraine, then OLX Kharkiv only if enabled', () => {
    const args = parseArgs([]);
    expect(bootstrapPlans(args, ['autoria', 'olx']).map((p) => [p.site, p.stateId, p.pages])).toEqual([
      ['autoria', 7, 20],
      ['autoria', null, 30],
      ['olx', null, 10],
    ]);
    expect(bootstrapPlans(args, ['autoria']).map((p) => p.site)).toEqual(['autoria', 'autoria']);
    expect(bootstrapPlans({ ...args, olx: 0 }, ['autoria', 'olx']).map((p) => p.site)).not.toContain('olx');
  });

  it('OLX backfill batches carry source olx', () => {
    const items = [{ listing: makeListing(1, { id: 'olx:1', source: 'olx' }), textVerdict: { hide: false, hideReasons: [], flags: [], matched: [] } }];
    const [b] = backfillBatches(items, 'home-1-bootstrap', new Date().toISOString(), 'olx');
    expect(b!.source).toBe('olx');
    expect(IngestBatchSchema.safeParse(b).success).toBe(true);
  });

  it('splits items into valid backfill batches', () => {
    const items = Array.from({ length: 120 }, (_, i) => ({ listing: makeListing(i + 1), textVerdict: { hide: false, hideReasons: [], flags: [], matched: [] } }));
    const batches = backfillBatches(items, 'home-1-bootstrap', new Date().toISOString());
    expect(batches.map((b) => b.listings.length)).toEqual([BOOTSTRAP_BATCH, BOOTSTRAP_BATCH, 20]);
    for (const b of batches) {
      expect(b.mode).toBe('backfill');
      expect(IngestBatchSchema.safeParse(b).success).toBe(true);
    }
  });
});
