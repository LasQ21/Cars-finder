import { describe, expect, it } from 'vitest';
import {
  analyzeRstPage,
  cardClassCandidates,
  embeddedStateMarkers,
  findListingLinks,
  isChallengePage,
  isRstUrl,
  jsonLdSummary,
  scrub,
} from './probe';

// Synthetic page: the real RST markup is unknown until it is captured from home.
const card = (id: number, href: string) => `
  <div class="item-card item-card--x">
    <a class="item-card__link" href="${href}"><h3 class="item-card__title">Hyundai Accent 2008</h3></a>
    <span class="item-card__price">$5 500</span>
    <p class="item-card__desc">Тел. 067 123 45 67, mail me@example.com, id ${id}</p>
  </div>`;
const PAGE = `<html><head><title>Авто з пробігом Харків — RST</title>
<script type="application/ld+json">{"@type":"ItemList","itemListElement":[{"@type":"ListItem","position":1,"url":"x"}]}</script>
<script>window.__STATE__ = {"a":1}; if (window.x == 1) {}</script>
</head><body>
${card(1, '/oldcars/hyundai/accent/hyundai_accent_12345678.html')}
${card(2, 'https://rst.ua/ukr/oldcars/daewoo/lanos/daewoo_lanos_23456789.html')}
${card(3, '/oldcars/hyundai/accent/hyundai_accent_12345678.html')}
<a href="/oldcars/kharkov/?page=2">2</a>
</body></html>`;

describe('rst probe helpers', () => {
  it('accepts only public https rst.ua URLs', () => {
    expect(isRstUrl('https://rst.ua/ukr/oldcars/kharkov/')).toBe(true);
    expect(isRstUrl('https://m.rst.ua/oldcars/')).toBe(true);
    expect(isRstUrl('http://rst.ua/oldcars/')).toBe(false);
    expect(isRstUrl('https://rst.ua.evil.com/oldcars/')).toBe(false);
  });

  it('detects a Cloudflare challenge page', () => {
    expect(isChallengePage('<title>Just a moment...</title><script src="https://challenges.cloudflare.com/x"></script>')).toBe(true);
    expect(isChallengePage(PAGE)).toBe(false);
  });

  it('finds unique listing links with numeric ids, absolute URLs', () => {
    const links = findListingLinks(PAGE);
    expect(links.map((l) => l.id)).toEqual(['12345678', '23456789']);
    expect(links[0]!.url).toBe('https://rst.ua/oldcars/hyundai/accent/hyundai_accent_12345678.html');
    expect(links[1]!.url).toBe('https://rst.ua/ukr/oldcars/daewoo/lanos/daewoo_lanos_23456789.html');
  });

  it('summarises JSON-LD and tolerates broken blocks', () => {
    expect(jsonLdSummary(PAGE)).toEqual([{ types: ['ItemList'], keys: ['@type', 'position', 'url'], items: 1 }]);
    const bad = jsonLdSummary('<script type="application/ld+json">{oops</script>');
    expect(bad[0]!.error).toBeTruthy();
  });

  it('lists window state assignments but not comparisons', () => {
    expect(embeddedStateMarkers(PAGE)).toEqual(['window.__STATE__']);
    expect(embeddedStateMarkers('<script id="data" type="application/json">{}</script>')).toEqual(['script#data']);
  });

  it('ranks classes that repeat once per card', () => {
    const top = cardClassCandidates(PAGE, 2).map((c) => c.cls);
    expect(top.slice(0, 2)).toEqual(expect.arrayContaining(['item-card']));
    expect(cardClassCandidates(PAGE, 0)).toEqual([]);
  });

  it('scrubs phones and e-mails but keeps ids and prices', () => {
    const s = scrub('Тел. 067 123 45 67 / +380671234567, me@example.com, id 12345678, $5 500');
    expect(s).not.toMatch(/067 123|380671234567|example\.com/);
    expect(s).toContain('12345678');
    expect(s).toContain('$5 500');
  });

  it('builds a full report with scrubbed snippets', () => {
    const r = analyzeRstPage(PAGE);
    expect(r.title).toBe('Авто з пробігом Харків — RST');
    expect(r.challenge).toBe(false);
    expect(r.links).toHaveLength(2);
    expect(r.snippets).toHaveLength(2);
    expect(r.snippets.join('')).not.toContain('example.com');
    expect(r.snippets[0]).toContain('item-card__price');
  });
});
