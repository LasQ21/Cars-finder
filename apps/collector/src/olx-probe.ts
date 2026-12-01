// One-off probe of a public OLX search page (run from home; OLX blocks datacenter IPs).
//
//   pnpm olx-probe '<OLX search URL copied from the browser>'
//   pnpm olx-probe --file logs/olx-probe.html        # re-analyse the saved page, no request
//
// Fetches ONE page politely, saves it to logs/olx-probe.html and prints a short,
// privacy-safe summary of how listings are embedded (no phones, user ids hashed).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { textVerdict } from '@cars/core';
import { PoliteFetcher } from './http';
import { parseOlxSearchPageDetailed } from './sources/olx/search';

const DEFAULT_URL =
  'https://www.olx.ua/uk/transport/legkovye-avtomobili/kha/?currency=USD&search%5Border%5D=created_at%3Adesc';

/** Our production parser on the same page (offline check, no extra request). */
function checkWithOurParser(html: string): void {
  try {
    const r = parseOlxSearchPageDetailed(html, { fetchedAt: new Date() });
    const reasons = new Map<string, number>();
    for (const s of r.skipped) reasons.set(s.reason, (reasons.get(s.reason) ?? 0) + 1);
    console.log('\nOUR PARSER: cards', r.cardCount, 'listings', r.listings.length, 'skipped', r.skipped.length);
    console.log('skipped reasons:', Object.fromEntries(reasons));
    for (const l of r.listings.slice(0, 6)) {
      const v = textVerdict(l);
      console.log(
        `  ${l.title} | $${l.priceUsd} | ${l.mileageKkm}k | ${l.fuel} ${l.engineL ?? ''} ${l.gearbox} ${l.bodyType ?? ''}` +
          ` | ${l.city} | dealer=${l.isDealer} | ${v.hide ? `HIDE ${v.hideReasons.join(',')}` : 'ok'} ${v.flags.join(',')}`,
      );
    }
  } catch (e) {
    console.log('\nOUR PARSER FAILED:', String(e));
  }
}

const hash = (v: unknown) => createHash('sha256').update(String(v)).digest('hex').slice(0, 10);

/** Redact anything that looks personal before printing. */
function scrub(v: unknown, key = ''): unknown {
  if (Array.isArray(v)) return v.slice(0, 3).map((x) => scrub(x, key));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if (/phone|email|token|contact/i.test(k)) out[k] = '[redacted]';
      else if (/^(user|seller|owner)$/i.test(key) && /^(id|uuid|name|photo|logo)$/i.test(k)) out[k] = `#${hash(val)}`;
      else out[k] = scrub(val, k);
    }
    return out;
  }
  if (typeof v === 'string' && v.length > 120) return `${v.slice(0, 120)}…`;
  return v;
}

function findAds(o: unknown, depth = 0): unknown[] | null {
  if (depth > 8 || !o || typeof o !== 'object') return null;
  if (Array.isArray(o)) {
    if (o.length > 3 && o.every((x) => x && typeof x === 'object' && 'id' in x && ('title' in x || 'url' in x)))
      return o;
    for (const x of o) {
      const r = findAds(x, depth + 1);
      if (r) return r;
    }
    return null;
  }
  for (const v of Object.values(o)) {
    const r = findAds(v, depth + 1);
    if (r) return r;
  }
  return null;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const fileIdx = argv.indexOf('--file');
  const url = argv.find((a) => a.startsWith('https://www.olx.ua/')) ?? DEFAULT_URL;
  let html: string;
  if (fileIdx >= 0 && argv[fileIdx + 1]) {
    html = readFileSync(argv[fileIdx + 1]!, 'utf8');
  } else {
    html = await new PoliteFetcher().getText(url);
    const dir = path.resolve('logs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'olx-probe.html'), html);
  }

  console.log('URL:', url);
  console.log('size:', html.length, 'title:', /<title>([^<]{0,150})/i.exec(html)?.[1]);
  const markers = ['__PRERENDERED_STATE__', '__NEXT_DATA__', '__INITIAL_STATE__', 'application/ld+json', 'data-cy="l-card"'];
  for (const m of markers) console.log('marker', m, html.split(m).length - 1);

  let state: unknown = null;
  const pre = /window\.__PRERENDERED_STATE__\s*=\s*("(?:[^"\\]|\\.)*")/.exec(html);
  const next = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  try {
    if (pre?.[1]) state = JSON.parse(JSON.parse(pre[1]) as string);
    else if (next?.[1]) state = JSON.parse(next[1]);
  } catch (e) {
    console.log('state parse error:', String(e));
  }
  if (state && typeof state === 'object') console.log('state keys:', Object.keys(state).slice(0, 20));
  const ads = findAds(state);
  console.log('ads found:', ads?.length ?? 0);
  checkWithOurParser(html);
  if (argv.includes('--brief') || !ads) return;
  type Ad = Record<string, any>;
  const catIds = new Set<number>();
  const paramKeys = new Map<string, number>();
  console.log('\nTABLE (one line per ad):');
  for (const ad of ads as Ad[]) {
    catIds.add(ad.category?.id);
    const params = (ad.params ?? []) as Ad[];
    for (const p of params) paramKeys.set(p.key, (paramKeys.get(p.key) ?? 0) + 1);
    const ps = params
      .map((p) => `${p.key}=${Array.isArray(p.normalizedValue) ? p.normalizedValue.join('|') : p.normalizedValue}(${String(p.value).slice(0, 25)})`)
      .join(' ');
    const pr = ad.price?.regularPrice;
    console.log(
      [
        ad.id,
        ad.isPromoted ? 'PROMO' : 'organic',
        ad.isBusiness ? 'biz' : 'private',
        `cat=${ad.category?.id}`,
        `${pr?.value} ${pr?.currencyCode}`,
        `"${String(ad.price?.displayValue)}"`,
        `${ad.location?.regionNormalizedName}/${ad.location?.regionId}/${ad.location?.cityName}`,
        `user#${hash(ad.user?.id)}`,
        ad.createdTime,
        `"${String(ad.title).slice(0, 40)}"`,
        ps,
      ].join(' | '),
    );
  }
  console.log('\nPARAM KEYS:', Object.fromEntries(paramKeys));
  const cats = (state as Ad).categories;
  const flat = JSON.stringify(cats ?? {});
  console.log('\nCATEGORIES of these ads:');
  for (const id of catIds) {
    const m = new RegExp(`\\{[^{}]*"id":${id}[^{}]*\\}`).exec(flat);
    console.log(id, m ? m[0].slice(0, 300) : '(not in state.categories)');
  }
  const listing = (state as Ad).listing ?? {};
  console.log('\nlisting keys:', Object.keys(listing));
  console.log('listing.params / metaData sample:', JSON.stringify(listing.listing?.metaData ?? listing.metaData ?? {}).slice(0, 800));
}

main().catch((e) => {
  console.error('probe failed:', String(e));
  process.exit(1);
});
