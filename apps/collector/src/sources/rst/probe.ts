/**
 * Pure helpers for `pnpm rst-probe`: describe how an RST.ua search page embeds
 * its listings, so the real parser can be written against a page saved from
 * home. No I/O. Everything printed is scrubbed (no phones / e-mails).
 */

export const RST_ORIGIN = 'https://rst.ua';

/**
 * Starting point for the probe: used cars, Kharkiv oblast. UNCONFIRMED (rst.ua
 * shows a Cloudflare challenge to datacenter IPs, so it could not be checked):
 * if it is wrong, open rst.ua in a browser, choose Kharkiv oblast and "newest
 * first", and pass the copied URL to the probe.
 */
export const RST_PROBE_DEFAULT_URL = `${RST_ORIGIN}/ukr/oldcars/kharkov/`;

/** Only public rst.ua pages over https may be probed. */
export function isRstUrl(url: string): boolean {
  return /^https:\/\/(www\.|m\.)?rst\.ua\/[^\s]*$/.test(url);
}

/** Cloudflare "checking your browser" page instead of the real one. */
export function isChallengePage(html: string): boolean {
  return (
    /challenges\.cloudflare\.com|cf_chl_|cf-chl-|window\._cf_chl_opt/i.test(html) ||
    /<title>\s*(Just a moment|Attention Required|Один момент)/i.test(html)
  );
}

export interface ListingLink {
  /** Absolute URL. */
  url: string;
  /** Numeric id taken from the end of the file name. */
  id: string;
  /** Offset of the first occurrence in the page (for snippets). */
  index: number;
}

/**
 * Links that look like RST listing pages, e.g.
 * `/oldcars/hyundai/accent/hyundai_accent_12345678.html` (optionally under
 * `/ukr/`, `/rus/` or absolute). Unique by id, in page order.
 */
export function findListingLinks(html: string): ListingLink[] {
  const re =
    /href\s*=\s*["']((?:https?:\/\/(?:www\.|m\.)?rst\.ua)?\/(?:(?:ukr|rus|ua|ru)\/)?oldcars\/[^"'?#]*?(\d{5,})\.html?)["']/gi;
  const out: ListingLink[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(re)) {
    const id = m[2]!;
    if (seen.has(id)) continue;
    seen.add(id);
    const href = m[1]!;
    out.push({ url: href.startsWith('http') ? href : `${RST_ORIGIN}${href}`, id, index: m.index ?? 0 });
  }
  return out;
}

export interface JsonLdBlock {
  types: string[];
  /** Top-level keys of the first object (or of the first itemListElement item). */
  keys: string[];
  items: number;
  error?: string;
}

/** Summary of every `<script type="application/ld+json">` block. */
export function jsonLdSummary(html: string): JsonLdBlock[] {
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const out: JsonLdBlock[] = [];
  for (const m of html.matchAll(re)) {
    try {
      const data: unknown = JSON.parse(m[1]!.trim());
      const arr = Array.isArray(data) ? data : [data];
      const types = new Set<string>();
      for (const x of arr) if (x && typeof x === 'object' && '@type' in x) types.add(String((x as any)['@type']));
      const first = arr[0] as Record<string, unknown> | undefined;
      const list = first?.itemListElement;
      const sample = Array.isArray(list) && list.length ? (list[0] as Record<string, unknown>) : first;
      out.push({
        types: [...types],
        keys: sample && typeof sample === 'object' ? Object.keys(sample).slice(0, 30) : [],
        items: Array.isArray(list) ? list.length : arr.length,
      });
    } catch (e) {
      out.push({ types: [], keys: [], items: 0, error: String(e).slice(0, 80) });
    }
  }
  return out;
}

/** Names of `window.X = ...` assignments and `<script id="...">` JSON islands. */
export function embeddedStateMarkers(html: string): string[] {
  const names = new Set<string>();
  for (const m of html.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) names.add(`window.${m[1]}`);
  for (const m of html.matchAll(/<script[^>]*\bid\s*=\s*["']([^"']+)["'][^>]*type\s*=\s*["']application\/json["']/gi))
    names.add(`script#${m[1]}`);
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']application\/json["'][^>]*\bid\s*=\s*["']([^"']+)["']/gi))
    names.add(`script#${m[1]}`);
  return [...names];
}

/**
 * CSS classes that occur about once per listing card: candidates for the card
 * wrapper and its fields. Sorted by how close the count is to `cards`.
 */
export function cardClassCandidates(html: string, cards: number, limit = 30): Array<{ cls: string; count: number }> {
  if (cards <= 0) return [];
  const counts = new Map<string, number>();
  for (const m of html.matchAll(/\bclass\s*=\s*["']([^"']+)["']/gi))
    for (const c of m[1]!.split(/\s+/)) if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts]
    .filter(([, n]) => n >= Math.max(2, Math.floor(cards * 0.6)) && n <= cards * 3)
    .map(([cls, count]) => ({ cls, count }))
    .sort((a, b) => Math.abs(a.count - cards) - Math.abs(b.count - cards) || a.cls.localeCompare(b.cls))
    .slice(0, limit);
}

/** Masks phone numbers and e-mails; collapses whitespace. */
export function scrub(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/(?<![\w/_-])\+?(?:38)?0\d{9}(?![\w/_.-])/g, '[phone]')
    .replace(/(?<![\w/_-])\+?\(?\d{2,3}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}(?![\w/_.-])/g, '[phone]')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Scrubbed HTML around a listing link (where its card most likely is). */
export function snippetAround(html: string, index: number, before = 1500, after = 2500): string {
  return scrub(html.slice(Math.max(0, index - before), Math.min(html.length, index + after)));
}

export interface RstProbeReport {
  size: number;
  title: string | null;
  challenge: boolean;
  links: ListingLink[];
  jsonLd: JsonLdBlock[];
  stateMarkers: string[];
  classes: Array<{ cls: string; count: number }>;
  /** Scrubbed HTML around the first listing links. */
  snippets: string[];
}

export function analyzeRstPage(html: string, snippetCount = 2): RstProbeReport {
  const links = findListingLinks(html);
  return {
    size: html.length,
    title: /<title[^>]*>([^<]{0,150})/i.exec(html)?.[1]?.trim() ?? null,
    challenge: isChallengePage(html),
    links,
    jsonLd: jsonLdSummary(html),
    stateMarkers: embeddedStateMarkers(html),
    classes: cardClassCandidates(html, links.length),
    snippets: links.slice(0, snippetCount).map((l) => snippetAround(html, l.index)),
  };
}
