import type { FilterVerdict, FlagReason, HideReason, Listing } from '@cars/shared/contracts';
import { RESELLER_MIN_LISTINGS } from '@cars/shared/contracts';
import {
  BARGAIN_KEYWORDS,
  POSSIBLE_REPAIR_KEYWORDS,
  RESELLER_KEYWORDS,
  RESELLER_STOCK_EXCEPT_IN_SENTENCE,
  RESELLER_STOCK_KEYWORDS,
  SEVERE_KEYWORDS,
  US_AMERICA_EXCEPT_BEFORE,
  US_AMERICA_KEYWORDS,
  US_IMPORT_BADGE_KEYWORDS,
  US_IMPORT_KEYWORDS,
  US_TOTAL_EXCEPT,
  US_TOTAL_KEYWORDS,
} from '../keywords';
import { WB_LEFT, WB_RIGHT, compileWordList, literalToSource } from './dsl';
import {
  type Exceptions,
  type MatchContext,
  compileExceptions,
  isExcepted,
  isSuppressed,
} from './negation';
import { normalizeText } from './normalize';

export { normalizeText } from './normalize';

/** Context for filters that need stored data (runs in the Worker). */
export interface SellerContext {
  /** Distinct cars this seller listed within RESELLER_WINDOW_DAYS (including this one). */
  sellerListings60d: number;
  blockedSellers: ReadonlySet<string>;
}

type Outcome = { kind: 'hide'; reason: HideReason } | { kind: 'flag'; reason: FlagReason };

interface Rule {
  outcome: Outcome;
  re: RegExp;
  ctx: MatchContext;
  except?: Exceptions;
}

const hideRule = (
  reason: HideReason,
  words: readonly string[],
  ctx: MatchContext = 'default',
  except?: Exceptions,
): Rule => ({
  outcome: { kind: 'hide', reason },
  re: compileWordList(words),
  ctx,
  ...(except ? { except } : {}),
});
const flagRule = (reason: FlagReason, words: readonly string[]): Rule => ({
  outcome: { kind: 'flag', reason },
  re: compileWordList(words),
  ctx: 'default',
});

/** Rules applied to title + description. */
const TEXT_RULES: readonly Rule[] = [
  hideRule('us_import', US_IMPORT_KEYWORDS),
  hideRule(
    'us_import',
    US_AMERICA_KEYWORDS,
    'default',
    compileExceptions({ before: US_AMERICA_EXCEPT_BEFORE }),
  ),
  hideRule(
    'us_import',
    US_TOTAL_KEYWORDS,
    'default',
    compileExceptions({ segment: US_TOTAL_EXCEPT }),
  ),
  hideRule('reseller_words', RESELLER_KEYWORDS, 'reseller'),
  hideRule(
    'reseller_words',
    RESELLER_STOCK_KEYWORDS,
    'reseller',
    compileExceptions({ sentence: RESELLER_STOCK_EXCEPT_IN_SENTENCE }),
  ),
  hideRule('severe_problem', SEVERE_KEYWORDS, 'severe'),
  flagRule('possible_repair', POSSIBLE_REPAIR_KEYWORDS),
  flagRule('bargain_hint', BARGAIN_KEYWORDS),
];

/**
 * Rules applied to site badges. Deliberately narrow: "Доступний кредит" is set
 * by AUTO.RIA on most listings and is not a reseller sign; "Перевірений VIN" is neutral.
 */
const BADGE_RULES: readonly Rule[] = [
  hideRule('us_import', US_IMPORT_BADGE_KEYWORDS),
  flagRule('bargain_hint', BARGAIN_KEYWORDS),
];

const US_COUNTRY = compileWordList([
  'сша',
  'usa',
  'us',
  'u s a?',
  'америк*',
  'united states*',
  'сполучені штати*',
  'соединенные штаты*',
  'штати',
  'штаты',
]);

/** Max matches recorded per rule (keeps CPU and `matched` bounded on huge texts). */
const MAX_MATCHES_PER_RULE = 5;
const MAX_MATCH_LABEL = 48;

function findMatches(text: string, rule: Rule): string[] {
  const found: string[] = [];
  if (text.length === 0) return found;
  for (const m of text.matchAll(rule.re)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (isSuppressed(text, start, end, rule.ctx)) continue;
    if (rule.except && isExcepted(text, start, end, rule.except)) continue;
    found.push(m[0].replace(/\s+/g, ' ').slice(0, MAX_MATCH_LABEL));
    if (found.length >= MAX_MATCHES_PER_RULE) break;
  }
  return found;
}

class VerdictBuilder {
  private readonly hide = new Set<HideReason>();
  private readonly flags = new Set<FlagReason>();
  private readonly matched = new Set<string>();

  add(outcome: Outcome, label: string): void {
    if (outcome.kind === 'hide') this.hide.add(outcome.reason);
    else this.flags.add(outcome.reason);
    this.matched.add(`${outcome.reason}:${label}`);
  }

  apply(text: string, rules: readonly Rule[], prefix = ''): void {
    for (const rule of rules) {
      for (const m of findMatches(text, rule)) this.add(rule.outcome, prefix + m);
    }
  }

  build(): FilterVerdict {
    const hideReasons = [...this.hide];
    return {
      hide: hideReasons.length > 0,
      hideReasons,
      flags: [...this.flags],
      matched: [...this.matched],
    };
  }
}

/** Compiled custom stop-word regexes, keyed by the joined word list (small, bounded cache). */
const customCache = new Map<string, RegExp | null>();
const CUSTOM_CACHE_MAX = 16;

function compileCustom(words: readonly string[]): RegExp | null {
  const key = words.join('\u0000');
  const cached = customCache.get(key);
  if (cached !== undefined) return cached;
  const sources = words
    .map((w) => normalizeText(w))
    .filter((w) => w.replace(/\*$/, '').length >= 2)
    .map(literalToSource);
  const re =
    sources.length > 0 ? new RegExp(`${WB_LEFT}(?:${sources.join('|')})${WB_RIGHT}`, 'gu') : null;
  if (customCache.size >= CUSTOM_CACHE_MAX) customCache.clear();
  customCache.set(key, re);
  return re;
}

/** Hide reason for user-defined stop words. */
const CUSTOM_OUTCOME: Outcome = { kind: 'hide', reason: 'custom_stop_word' };

export function isUsCountry(country: string | null): boolean {
  if (country === null) return false;
  US_COUNTRY.lastIndex = 0;
  return US_COUNTRY.test(normalizeText(country.replace(/\./g, ' ')));
}

/**
 * Text/field-only filters (US imports, reseller phrases, severe problems, flags).
 * Pure; runs in the collector.
 *
 * `customStopWords` are user-defined words/phrases (ru/uk); a trailing `*`
 * matches any word ending. They hide the listing unless negated ("без ГБО").
 */
export function textVerdict(
  listing: Listing,
  customStopWords: readonly string[] = [],
): FilterVerdict {
  const v = new VerdictBuilder();

  if (isUsCountry(listing.importedFrom))
    v.add({ kind: 'hide', reason: 'us_import' }, 'field:importedFrom');
  if (listing.isDealer === true) v.add({ kind: 'hide', reason: 'dealer' }, 'field:isDealer');
  if (listing.hasAccident === true)
    v.add({ kind: 'flag', reason: 'possible_repair' }, 'field:hasAccident');

  const text = normalizeText(`${listing.title}\n${listing.description}`);
  v.apply(text, TEXT_RULES);

  for (const badge of listing.badges) v.apply(normalizeText(badge), BADGE_RULES, 'badge:');

  if (customStopWords.length > 0) {
    const re = compileCustom(customStopWords);
    if (re) {
      for (const m of findMatches(text, { outcome: CUSTOM_OUTCOME, re, ctx: 'default' })) {
        v.add(CUSTOM_OUTCOME, `custom:${m}`);
      }
    }
  }

  return v.build();
}

/** Filters that need DB-derived context (dealer flag, reseller seller, blocked). Runs in the Worker. */
export function sellerVerdict(listing: Listing, ctx: SellerContext): FilterVerdict {
  const v = new VerdictBuilder();
  if (listing.isDealer === true) v.add({ kind: 'hide', reason: 'dealer' }, 'field:isDealer');
  // Seller-based rules need a stable seller id; without it the count is meaningless.
  if (listing.sellerKey !== null) {
    if (ctx.blockedSellers.has(listing.sellerKey))
      v.add({ kind: 'hide', reason: 'blocked_seller' }, 'seller');
    if (ctx.sellerListings60d >= RESELLER_MIN_LISTINGS) {
      v.add({ kind: 'hide', reason: 'reseller_seller' }, `listings60d=${ctx.sellerListings60d}`);
    }
  }
  return v.build();
}

/** Union of two verdicts; `hide` if either hides. */
export function mergeVerdicts(a: FilterVerdict, b: FilterVerdict): FilterVerdict {
  const uniq = <T>(xs: T[]) => [...new Set(xs)];
  const hideReasons = uniq([...a.hideReasons, ...b.hideReasons]);
  return {
    hide: a.hide || b.hide || hideReasons.length > 0,
    hideReasons,
    flags: uniq([...a.flags, ...b.flags]),
    matched: uniq([...a.matched, ...b.matched]),
  };
}
