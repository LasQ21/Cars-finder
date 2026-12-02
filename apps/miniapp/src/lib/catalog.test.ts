import { describe, expect, it } from 'vitest';
import { CATALOG, POPULAR_MAKES, buildFormCatalog, makeLabel, modelLabel, slugLabel } from './catalog';

describe('labels', () => {
  it('turns slugs into readable names', () => {
    expect(slugLabel('passat-b5')).toBe('Passat B5');
    expect(slugLabel('cx-5')).toBe('CX-5');
    expect(slugLabel('3-series')).toBe('3 Series');
    expect(slugLabel('2107')).toBe('2107');
    expect(makeLabel('vaz-lada')).toBe('ВАЗ / Lada');
    expect(makeLabel('mercedes-benz')).toBe('Mercedes-Benz');
    expect(makeLabel('land-rover')).toBe('Land Rover');
    expect(makeLabel('hyundai')).toBe('Hyundai');
    expect(modelLabel('hyundai', 'accent')).toBe('Accent');
  });
});

describe('buildFormCatalog', () => {
  const server = [
    { make: 'vaz-lada', count: 50, models: [{ model: '2107', count: 30 }, { model: '2110', count: 20 }] },
    { make: 'volkswagen', count: 9, models: [{ model: 'passat-b5', count: 9 }] },
    { make: 'hyundai', count: 5, models: [{ model: 'accent', count: 4 }, { model: 'i30', count: 1 }] },
  ];

  it('keeps hand-picked makes first and adds the most listed ones', () => {
    const c = buildFormCatalog(server);
    expect(c.popular.slice(0, CATALOG.length).map((m) => m.key)).toEqual(CATALOG.map((m) => m.key));
    expect(c.popular.map((m) => m.key)).toContain('vaz-lada');
    expect(c.popular.length).toBeLessThanOrEqual(POPULAR_MAKES);
    expect(c.all.find((m) => m.key === 'volkswagen')?.models).toEqual(['golf', 'passat', 'polo', 'passat-b5']);
    expect(c.all.find((m) => m.key === 'hyundai')?.models).toEqual(['accent', 'matrix', 'getz', 'elantra', 'i30']);
    expect(c.all.map((m) => m.label)).toEqual([...c.all.map((m) => m.label)].sort((a, b) => a.localeCompare(b)));
  });

  it('never drops what an existing search has selected, even with an empty server catalog', () => {
    const c = buildFormCatalog([], [
      { make: 'hyundai', models: ['accent'] },
      { make: 'tesla', models: ['model-3'] },
    ]);
    expect(c.popular.map((m) => m.key)).toContain('tesla');
    expect(c.all.find((m) => m.key === 'tesla')?.models).toEqual(['model-3']);
    expect(c.all.find((m) => m.key === 'hyundai')?.models).toContain('accent');
  });
});
