// Test helpers: read trimmed AUTO.RIA pages from apps/collector/__fixtures__.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Listing } from '@cars/shared/contracts';

const dir = fileURLToPath(new URL('../../__fixtures__/', import.meta.url));

export function fixture(name: string): string {
  return fs.readFileSync(dir + name, 'utf8');
}

/** Rewrites the embedded `window.__PINIA__` JSON of a fixture. */
export function withPinia(html: string, mutate: (state: any) => void): string {
  const marker = 'window.__PINIA__ = ';
  const start = html.indexOf(marker) + marker.length;
  const end = html.indexOf('</script>', start);
  const state = JSON.parse(html.slice(start, end).trim().replace(/;\s*$/, ''));
  mutate(state);
  return html.slice(0, start) + JSON.stringify(state) + ';' + html.slice(end);
}

/** A minimal valid listing for state/sender tests. */
export function makeListing(id: number, over: Partial<Listing> = {}): Listing {
  return {
    id: `autoria:${id}`,
    source: 'autoria',
    externalId: String(id),
    url: `https://auto.ria.com/uk/auto_ford_focus_${id}.html`,
    title: 'Ford Focus 2012',
    make: 'ford',
    model: 'focus',
    generation: null,
    year: 2012,
    mileageKkm: 200,
    priceUsd: 6000,
    fuel: 'petrol',
    engineL: 1.6,
    gearbox: 'manual',
    city: 'Харків',
    regionId: 7,
    description: '',
    photos: [],
    badges: [],
    sellerKey: null,
    isDealer: null,
    importedFrom: null,
    hasAccident: null,
    vin: null,
    plate: null,
    publishedAt: null,
    fetchedAt: '2026-11-30T23:00:00.000Z',
    ...over,
  };
}
