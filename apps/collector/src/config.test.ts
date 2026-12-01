import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config';
import { jitter, sleep } from './sleep';

const base = { INGEST_URL: 'https://cars-finder.example.workers.dev/ingest', INGEST_TOKEN: 'tok' };

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig(base)).toMatchObject({
      collectorId: 'home-1',
      pollMinSec: 60,
      pollMaxSec: 90,
      minGapSec: 3,
      maxCatchupPages: 5,
      heartbeatSec: 60,
      regionId: 7,
      priceToUsd: 12000,
      stateDir: './state',
      logDir: './logs',
      resendSeen: 'changed',
      searchUrl: null,
      customStopWords: [],
      sources: ['autoria', 'olx'],
      olxSearchUrl: null,
    });
  });

  it('SOURCES selects marketplaces (canonical order, OLX can be disabled)', () => {
    expect(loadConfig({ ...base, SOURCES: 'autoria' }).sources).toEqual(['autoria']);
    expect(loadConfig({ ...base, SOURCES: 'olx' }).sources).toEqual(['olx']);
    expect(loadConfig({ ...base, SOURCES: ' OLX , autoria ' }).sources).toEqual(['autoria', 'olx']);
    expect(loadConfig({ ...base, SOURCES: '' }).sources).toEqual(['autoria', 'olx']); // empty = default
    expect(() => loadConfig({ ...base, SOURCES: 'autoria,rst' })).toThrow(/SOURCES.*rst/);
    expect(() => loadConfig({ ...base, SOURCES: ',' })).toThrow(/SOURCES/);
  });

  it('OLX_SEARCH_URL must be a public OLX passenger-car search', () => {
    const url = 'https://www.olx.ua/uk/transport/legkovye-avtomobili/kha/?currency=USD';
    expect(loadConfig({ ...base, OLX_SEARCH_URL: url }).olxSearchUrl).toBe(url);
    expect(() => loadConfig({ ...base, OLX_SEARCH_URL: 'https://www.olx.ua/api/v1/offers/' })).toThrow(/OLX_SEARCH_URL/);
  });

  it('parses overrides', () => {
    const c = loadConfig({
      ...base,
      POLL_MIN_SEC: '70',
      POLL_MAX_SEC: '120',
      CUSTOM_STOP_WORDS: 'обмен, кредит ,',
      LOG_DIR: 'none',
      AUTORIA_SEARCH_URL: 'https://auto.ria.com/uk/search/?state%5B0%5D=7&order=7',
    });
    expect(c).toMatchObject({ pollMinSec: 70, pollMaxSec: 120, logDir: null, customStopWords: ['обмен', 'кредит'] });
  });

  it('rejects missing secrets and impolite settings', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, INGEST_TOKEN: 'replace-me' })).toThrow(/INGEST_TOKEN/);
    expect(() => loadConfig({ ...base, INGEST_URL: 'http://example.com/ingest' })).toThrow(/https/);
    expect(() => loadConfig({ ...base, MIN_GAP_SEC: '1' })).toThrow(/MIN_GAP_SEC/);
    expect(() => loadConfig({ ...base, MAX_CATCHUP_PAGES: '10' })).toThrow(/MAX_CATCHUP_PAGES/);
    expect(() => loadConfig({ ...base, POLL_MIN_SEC: '90', POLL_MAX_SEC: '60' })).toThrow(/POLL_MAX_SEC/);
    expect(() => loadConfig({ ...base, AUTORIA_SEARCH_URL: 'https://auto.ria.com/bff/search/x' })).toThrow(
      /AUTORIA_SEARCH_URL/,
    );
  });

  it('allows plain http only for localhost', () => {
    expect(loadConfig({ ...base, INGEST_URL: 'http://localhost:8787/ingest' }).ingestUrl).toBe(
      'http://localhost:8787/ingest',
    );
  });
});

describe('sleep / jitter', () => {
  it('jitter stays within bounds', () => {
    expect(jitter(60_000, 90_000, () => 0)).toBe(60_000);
    expect(jitter(60_000, 90_000, () => 1)).toBe(90_000);
    expect(jitter(60_000, 90_000, () => 0.5)).toBe(75_000);
  });

  it('sleep resolves early on abort', async () => {
    const ac = new AbortController();
    const started = Date.now();
    setTimeout(() => ac.abort(), 20);
    await sleep(10_000, ac.signal);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
