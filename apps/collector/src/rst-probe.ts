// One-off probe of a public RST.ua search page (run from home: rst.ua shows a
// Cloudflare challenge to datacenter IPs, and we never try to get around it).
//
//   pnpm rst-probe                                   # default Kharkiv search URL
//   pnpm rst-probe '<RST search URL copied from the browser>'
//   pnpm rst-probe --file logs/rst-probe.html        # re-analyse the saved page, no request
//
// Fetches ONE page politely, saves it to logs/rst-probe.html and prints a short,
// privacy-safe summary of how listings are embedded. Send that file (or the
// output) to the developer so the real RST parser can be written and tested on it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BlockedError, PoliteFetcher } from './http';
import { analyzeRstPage, isRstUrl, RST_PROBE_DEFAULT_URL } from './sources/rst/probe';

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const fileIdx = argv.indexOf('--file');
  const urlArg = argv.find((a) => a.startsWith('http'));
  if (urlArg && !isRstUrl(urlArg)) {
    console.error('Only public https://rst.ua/... pages can be probed.');
    process.exit(2);
  }
  const url = urlArg ?? RST_PROBE_DEFAULT_URL;

  let html: string;
  if (fileIdx >= 0 && argv[fileIdx + 1]) {
    html = readFileSync(argv[fileIdx + 1]!, 'utf8');
  } else {
    try {
      html = await new PoliteFetcher().getText(url);
    } catch (e) {
      if (e instanceof BlockedError) {
        console.error(
          `rst.ua refused the request (HTTP ${e.status}). From this connection the site does not serve ` +
            'pages to scripts; we do not bypass that. Try again later or from another home connection.',
        );
        process.exit(3);
      }
      throw e;
    }
    const dir = path.resolve('logs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'rst-probe.html'), html);
    console.log('saved:', path.join(dir, 'rst-probe.html'));
  }

  const r = analyzeRstPage(html);
  console.log('URL:', url);
  console.log('size:', r.size, 'title:', r.title);
  if (r.challenge) {
    console.log('\nThis is a Cloudflare challenge page, not search results. Nothing to analyse.');
    process.exit(3);
  }
  console.log('listing links:', r.links.length);
  for (const l of r.links.slice(0, 5)) console.log('  ', l.id, l.url);
  console.log('JSON-LD blocks:', JSON.stringify(r.jsonLd));
  console.log('embedded state:', r.stateMarkers.join(', ') || '(none)');
  console.log('\nclasses that repeat ~once per card:');
  for (const c of r.classes) console.log(`  ${String(c.count).padStart(4)}  ${c.cls}`);
  r.snippets.forEach((s, i) => console.log(`\n--- around listing link #${i + 1} (scrubbed) ---\n${s}`));
}

main().catch((e) => {
  console.error('probe failed:', String(e));
  process.exit(1);
});
