#!/usr/bin/env node
// Builds a small test fixture from a full saved AUTO.RIA page (1+ MB).
// Keeps the original `window.__PINIA__` nesting but drops everything the
// parsers do not need, plus analytics noise.
//
// Usage:
//   node scripts/trim-fixture.mjs search  <in.html> <out.html> <cardId,cardId,...> [nestedBlockId,...]
//   node scripts/trim-fixture.mjs listing <in.html> <out.html>
import fs from 'node:fs';

const [mode, inPath, outPath, idsArg = '', extraArg = ''] = process.argv.slice(2);
if (!mode || !inPath || !outPath) {
  console.error('usage: trim-fixture.mjs search|listing <in.html> <out.html> [ids] [extraBlockIds]');
  process.exit(2);
}

const html = fs.readFileSync(inPath, 'utf8');
const marker = 'window.__PINIA__ = ';
const start = html.indexOf(marker);
if (start < 0) throw new Error('no __PINIA__ in input');
const end = html.indexOf('</script>', start);
const raw = html.slice(start + marker.length, end).trim().replace(/;\s*$/, '');
const pinia = JSON.parse(raw);

const DROP_KEYS = new Set(['analytic', 'analyticNative', 'actionClickGA']);
// Per-listing tokens the parsers do not need; keep them out of the repo.
const REDACT_KEYS = new Set(['reportToken', 'secure', 'phoneId']);
const REDACT_PAIRS = new Set(['reportToken', 'phoneId']); // also inside [["key","value"]] lists
const strip = (v) =>
  JSON.parse(
    JSON.stringify(v, (k, x) => {
      if (DROP_KEYS.has(k)) return undefined;
      if (REDACT_KEYS.has(k) && typeof x === 'string') return 'REDACTED';
      if (Array.isArray(x) && x.length === 2 && REDACT_PAIRS.has(x[0]) && typeof x[1] === 'string') return [x[0], 'REDACTED'];
      return x;
    }),
  );

/** Keep nodes whose `id` is in `keep` (whole subtree) and the path leading to them. */
function prune(v, keep) {
  if (v === null || typeof v !== 'object') return [false, v];
  if (Array.isArray(v)) {
    const kept = v.map((x) => prune(x, keep)).filter(([k]) => k).map(([, x]) => x);
    return [kept.length > 0, kept];
  }
  if (typeof v.id === 'string' && keep.has(v.id)) return [true, strip(v)];
  const out = {};
  let any = false;
  for (const [k, x] of Object.entries(v)) {
    if (DROP_KEYS.has(k)) continue;
    const [kept, val] = prune(x, keep);
    if (kept) {
      out[k] = val;
      any = true;
    } else if (x === null || typeof x !== 'object') {
      out[k] = x;
    }
  }
  return [any, any ? out : undefined];
}

let trimmed;
if (mode === 'search') {
  const ids = new Set(idsArg.split(',').filter(Boolean).map((x) => `Auto${x}`));
  for (const extra of extraArg.split(',').filter(Boolean)) ids.add(extra);
  const items = pinia.list.lists.items;
  trimmed = {
    page: { path: pinia.page.path },
    searchPage: { searchResultData: pinia.searchPage.searchResultData },
    list: {
      lists: {
        items: {
          page: items.page,
          totalPage: items.totalPage,
          items: strip(items.items.filter((x) => ids.has(x.id))),
          apiData: items.apiData,
          showMore: items.showMore,
        },
      },
    },
  };
} else if (mode === 'listing') {
  const keep = new Set([
    'sellerInfoMainInfo',
    'sellerInfoPhone0',
    'descBadges',
    'mvsBadges',
    'provenDamage',
    'advertStatisticPublicationData',
    'basicInfoTableMainInfo',
  ]);
  const [path] = Object.keys(pinia.page.structures);
  const s = pinia.page.structures[path];
  const [, templates] = prune(s.templates, keep);
  trimmed = {
    page: {
      path: pinia.page.path,
      structures: {
        [path]: {
          templates,
          breadcrumbsLD: s.breadcrumbsLD,
          ldJSON: s.ldJSON,
          photoLdJSON: s.photoLdJSON,
        },
      },
    },
  };
} else {
  throw new Error(`unknown mode ${mode}`);
}

const out = `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="utf-8">
<title>AUTO.RIA fixture (trimmed by scripts/trim-fixture.mjs)</title>
<script>
      window.cacheState = false;
      window.__PINIA__ = ${JSON.stringify(strip(trimmed))};</script>
</head>
<body><div id="app"></div></body>
</html>
`;
fs.writeFileSync(outPath, out);
console.error(`wrote ${outPath}: ${out.length} bytes`);
