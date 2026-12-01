import type { Deal, Lang } from '@cars/shared/contracts';
import { dictionaries, formatUsd, t, type I18nKey } from '@cars/shared/i18n';
import type { InlineKeyboardButton, InlineKeyboardMarkup } from 'grammy/types';
import { encodeDealCallback, parseCallbackData, type DealAction } from './callbacks';

/** Telegram limit for photo captions. */
export const CAPTION_MAX = 1024;
const TITLE_MAX = 120;
const CITY_MAX = 40;

export interface FormattedDeal {
  /** First listing photo; null -> send as a text message. */
  photoUrl: string | null;
  /** HTML (parse_mode: 'HTML'), at most CAPTION_MAX characters. */
  caption: string;
  replyMarkup: InlineKeyboardMarkup;
}

/** Escapes text for Telegram's HTML parse mode. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Cuts to `max` code points, appending an ellipsis when shortened. */
export function truncate(s: string, max: number): string {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  if (max <= 1) return chars.slice(0, Math.max(0, max)).join('');
  return (
    chars
      .slice(0, max - 1)
      .join('')
      .trimEnd() + '…'
  );
}

function capitalizeWords(s: string): string {
  return s.replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** "Hyundai Accent 2008": the site title if present, else normalized make/model. */
export function dealTitle(deal: Deal): string {
  const { title, make, model, year } = deal.listing;
  const base = title.trim().replace(/\s+/g, ' ') || capitalizeWords(`${make} ${model}`.trim());
  return base.includes(String(year)) ? base : `${base} ${year}`.trim();
}

const DEAL_ACTION_KEYS: Record<DealAction, { idle: I18nKey; done: I18nKey }> = {
  fav: { idle: 'deal.btn.fav', done: 'deal.btn.favDone' },
  ni: { idle: 'deal.btn.ni', done: 'deal.btn.niDone' },
  rs: { idle: 'deal.btn.rs', done: 'deal.btn.rsDone' },
};

/**
 * [🔗 Open] [⭐ Favorite]
 * [👎 Not interested] [🚫 Reseller]
 * Callback buttons whose data would exceed 64 bytes are omitted.
 */
/** Public AUTO.RIA page with all listings of the same make/model (for a quick price check). */
export function similarUrl(listing: { source?: string; make?: string; model?: string }): string | null {
  // AUTO.RIA has the most listings to compare with, also for cars found on OLX.
  if (!listing.make || !listing.model) return null;
  const slug = /^[a-z0-9-]+$/;
  if (!slug.test(listing.make) || !slug.test(listing.model)) return null;
  return `https://auto.ria.com/uk/car/${listing.make}/${listing.model}/`;
}

export function buildDealKeyboard(
  listing: { id: string; url: string; source?: string; make?: string; model?: string },
  lang: Lang,
): InlineKeyboardMarkup {
  const cb = (action: DealAction): InlineKeyboardButton[] => {
    const data = encodeDealCallback(action, listing.id);
    return data ? [{ text: t(lang, DEAL_ACTION_KEYS[action].idle), callback_data: data }] : [];
  };
  const similar = similarUrl(listing);
  const rows: InlineKeyboardButton[][] = [
    [
      { text: t(lang, 'deal.btn.open'), url: listing.url },
      ...(similar ? [{ text: t(lang, 'deal.btn.similar'), url: similar }] : []),
    ],
    [...cb('fav')],
    [...cb('ni'), ...cb('rs')],
  ];
  return { inline_keyboard: rows.filter((r) => r.length > 0) };
}

/**
 * Returns a copy of `markup` where the button carrying `pressedData` shows its
 * "done" label. Other buttons (and their marks) are preserved.
 */
export function markKeyboard(
  markup: InlineKeyboardMarkup,
  pressedData: string,
  lang: Lang,
): InlineKeyboardMarkup {
  const parsed = parseCallbackData(pressedData);
  if (!parsed || parsed.kind !== 'deal') return markup;
  const doneText = t(lang, DEAL_ACTION_KEYS[parsed.action].done);
  return {
    inline_keyboard: markup.inline_keyboard.map((row) =>
      row.map((b) =>
        'callback_data' in b && b.callback_data === pressedData ? { ...b, text: doneText } : b,
      ),
    ),
  };
}

function profitLine(profit: number, lang: Lang): string {
  return profit >= 0
    ? t(lang, 'deal.profitBeforeRepair', { amount: formatUsd(profit) })
    : t(lang, 'deal.lossBeforeRepair', { amount: formatUsd(-profit) });
}

/** Known normalized value → translated label; unknown raw site text is shown as is. */
function label(lang: Lang, prefix: string, value: string | null | undefined): string | null {
  if (!value) return null;
  const key = `${prefix}.${value}`;
  return key in dictionaries[lang] ? t(lang, key as I18nKey) : value;
}

/** "Дизель 1.5 · механика · универсал" */
function specsLine(listing: Deal['listing'], lang: Lang): string | null {
  const fuel = label(lang, 'deal.fuel', listing.fuel);
  const engine = listing.engineL ? listing.engineL.toFixed(1) : null;
  const parts = [
    [fuel, engine].filter(Boolean).join(' ') || null,
    label(lang, 'deal.gearbox', listing.gearbox),
    label(lang, 'deal.body', listing.bodyType),
  ].filter((p): p is string => !!p);
  return parts.length ? parts.join(' · ') : null;
}

function buildCaption(deal: Deal, lang: Lang, titleMax: number): string {
  const { listing, verdict, price } = deal;
  const lines: string[] = [];

  lines.push(`<b>${escapeHtml(truncate(dealTitle(deal), titleMax))}</b>`);

  const mileage =
    listing.mileageKkm === null
      ? t(lang, 'deal.mileageUnknown')
      : t(lang, 'deal.mileage', { km: listing.mileageKkm });
  lines.push(
    escapeHtml(`${t(lang, 'deal.price', { amount: formatUsd(listing.priceUsd) })} · ${mileage}`),
  );

  const specs = specsLine(listing, lang);
  if (specs) lines.push(escapeHtml(specs));

  if (price.profitBeforeRepairUsd !== null) {
    lines.push(escapeHtml(profitLine(price.profitBeforeRepairUsd, lang)));
  }
  lines.push(
    escapeHtml(
      price.marketPriceUsd === null
        ? t(lang, 'deal.marketUnknown')
        : t(lang, 'deal.market', {
            amount: formatUsd(price.marketPriceUsd),
            count: price.sampleSize,
          }),
    ),
  );

  for (const flag of new Set(verdict.flags)) {
    lines.push(escapeHtml(t(lang, `deal.flag.${flag}`)));
  }

  const source = t(lang, `deal.source.${listing.source}`);
  const city = listing.city?.trim();
  lines.push(escapeHtml(city ? `${truncate(city, CITY_MAX)} · ${source}` : source));

  return lines.join('\n');
}

/** Pure: renders a deal notification (photo + HTML caption + inline keyboard). */
export function formatDeal(deal: Deal, lang: Lang): FormattedDeal {
  let caption = buildCaption(deal, lang, TITLE_MAX);
  // Escaping can inflate a long title; shrink it until the caption fits.
  for (let max = TITLE_MAX - 10; caption.length > CAPTION_MAX && max >= 10; max -= 10) {
    caption = buildCaption(deal, lang, max);
  }
  if (caption.length > CAPTION_MAX) {
    // Unreachable with sane i18n strings; keep the invariant anyway.
    caption = escapeHtml(truncate(dealTitle(deal), CAPTION_MAX / 8));
  }
  return {
    photoUrl: deal.listing.photos[0] ?? null,
    caption,
    replyMarkup: buildDealKeyboard(deal.listing, lang),
  };
}
