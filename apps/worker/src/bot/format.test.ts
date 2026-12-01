import { describe, expect, it } from 'vitest';
import { byteLength, CALLBACK_DATA_MAX_BYTES } from './callbacks';
import {
  buildDealKeyboard,
  CAPTION_MAX,
  dealTitle,
  escapeHtml,
  formatDeal,
  markKeyboard,
  truncate,
} from './format';
import { makeDeal } from './__fixtures__/deal';

function callbackData(markup: ReturnType<typeof buildDealKeyboard>): string[] {
  return markup.inline_keyboard
    .flat()
    .flatMap((b) => ('callback_data' in b ? [b.callback_data] : []));
}

// formatUsd groups thousands with a no-break space.
describe('formatDeal', () => {
  it('renders the ru caption', () => {
    const f = formatDeal(
      makeDeal({ verdict: { flags: ['possible_repair', 'bargain_hint'] } }),
      'ru',
    );
    expect(f.photoUrl).toBe(
      'https://cdn.riastatic.com/photosnew/auto/photo/hyundai_accent__1f.jpg',
    );
    expect(f.caption).toBe(
      [
        '<b>Hyundai Accent 2008</b>',
        '💵 $5\u00a0000 · 180 тыс. км',
        'Бензин 1.4 · механика',
        '💰 ≈ +$900 до ремонта',
        'рынок ≈ $5\u00a0900 (34 похожих)',
        '⚠️ возможен ремонт',
        '🤝 торг',
        'Харків · AUTO.RIA',
      ].join('\n'),
    );
  });

  it('renders the uk caption', () => {
    const f = formatDeal(makeDeal({ verdict: { flags: ['low_data'] } }), 'uk');
    expect(f.caption).toBe(
      [
        '<b>Hyundai Accent 2008</b>',
        '💵 $5\u00a0000 · 180 тис. км',
        'Бензин 1.4 · механіка',
        '💰 ≈ +$900 до ремонту',
        'ринок ≈ $5\u00a0900 (34 схожих)',
        '⚠️ оцінка приблизна (роки ±2) — звір «Схожі»',
        'Харків · AUTO.RIA',
      ].join('\n'),
    );
  });

  it('handles missing data: no mileage, no market, no profit, no photo, no city', () => {
    const f = formatDeal(
      makeDeal({
        listing: { mileageKkm: null, photos: [], city: null, source: 'olx', id: 'olx:123' },
        price: { marketPriceUsd: null, sampleSize: 0, method: 'none', profitBeforeRepairUsd: null },
      }),
      'ru',
    );
    expect(f.photoUrl).toBeNull();
    expect(f.caption).toBe(
      [
        '<b>Hyundai Accent 2008</b>',
        '💵 $5\u00a0000 · пробег не указан',
        'Бензин 1.4 · механика',
        'рынок: нет оценки',
        'OLX',
      ].join('\n'),
    );
  });

  it('shows a negative estimate as a loss, not "+$-300"', () => {
    const f = formatDeal(makeDeal({ price: { profitBeforeRepairUsd: -300 } }), 'uk');
    expect(f.caption).toContain('💰 ≈ −$300 до ремонту');
  });

  it('escapes HTML in listing text', () => {
    const f = formatDeal(
      makeDeal({ listing: { title: 'BMW <b>X5</b> & "Co"', city: '<Kharkiv>' } }),
      'ru',
    );
    expect(f.caption).toContain('<b>BMW &lt;b&gt;X5&lt;/b&gt; &amp; &quot;Co&quot; 2008</b>');
    expect(f.caption).toContain('&lt;Kharkiv&gt; · AUTO.RIA');
    // Only our own <b> tag survives.
    expect(f.caption.match(/<\/?b>/g)).toEqual(['<b>', '</b>']);
  });

  it('keeps the caption within 1024 characters even with a hostile title', () => {
    for (const lang of ['ru', 'uk'] as const) {
      const f = formatDeal(
        makeDeal({
          listing: { title: '&<>'.repeat(2000), city: '&'.repeat(500) },
          verdict: { flags: ['possible_repair', 'low_data', 'bargain_hint'] },
        }),
        lang,
      );
      expect(f.caption.length).toBeLessThanOrEqual(CAPTION_MAX);
      expect(f.caption.startsWith('<b>')).toBe(true);
      expect(f.caption.endsWith('AUTO.RIA')).toBe(true);
      // No entity is cut in half.
      expect(f.caption).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);
    }
  });

  it('builds title from make/model when the site title is empty', () => {
    expect(
      dealTitle(makeDeal({ listing: { title: '', make: 'skoda', model: 'octavia-a5' } })),
    ).toBe('Skoda Octavia-A5 2008');
    expect(dealTitle(makeDeal({ listing: { title: 'Hyundai Accent' } }))).toBe(
      'Hyundai Accent 2008',
    );
  });
});

describe('deal keyboard', () => {
  it('has Open url + fav/ni/rs buttons within 64 bytes', () => {
    const kb = buildDealKeyboard(makeDeal().listing, 'uk');
    const flat = kb.inline_keyboard.flat();
    expect(flat.map((b) => b.text)).toEqual([
      '🔗 Відкрити',
      '📊 Схожі',
      '⭐ В обране',
      '👎 Не цікаво',
      '🚫 Перекуп',
    ]);
    expect(flat[0]).toMatchObject({
      url: 'https://auto.ria.com/uk/auto_hyundai_accent_40155329.html',
    });
    expect(flat[1]).toMatchObject({ url: 'https://auto.ria.com/uk/car/hyundai/accent/' });
    const data = callbackData(kb);
    expect(data).toEqual(['fav:autoria:40155329', 'ni:autoria:40155329', 'rs:autoria:40155329']);
    for (const d of data) expect(byteLength(d)).toBeLessThanOrEqual(CALLBACK_DATA_MAX_BYTES);
  });

  it('drops callback buttons when the id is too long for callback_data', () => {
    const kb = buildDealKeyboard(
      { id: `olx:${'9'.repeat(70)}`, url: 'https://www.olx.ua/x' },
      'ru',
    );
    expect(kb.inline_keyboard).toEqual([[{ text: '🔗 Открыть', url: 'https://www.olx.ua/x' }]]);
  });

  it('marks the pressed button and keeps earlier marks', () => {
    const kb = buildDealKeyboard(makeDeal().listing, 'ru');
    const once = markKeyboard(kb, 'fav:autoria:40155329', 'ru');
    const twice = markKeyboard(once, 'rs:autoria:40155329', 'ru');
    expect(twice.inline_keyboard.flat().map((b) => b.text)).toEqual([
      '🔗 Открыть',
      '📊 Похожие',
      '⭐ В избранном ✓',
      '👎 Не интересно',
      '🚫 Перекуп ✓',
    ]);
    expect(callbackData(twice)).toEqual(callbackData(kb));
    // Input is not mutated.
    expect(kb.inline_keyboard.flat()[2]?.text).toBe('⭐ В избранное');
  });
});

describe('helpers', () => {
  it('escapeHtml', () => {
    expect(escapeHtml('a & b < c > "d"')).toBe('a &amp; b &lt; c &gt; &quot;d&quot;');
  });
  it('truncate counts code points and adds an ellipsis', () => {
    expect(truncate('abcdef', 10)).toBe('abcdef');
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('🚗🚗🚗🚗', 3)).toBe('🚗🚗…');
  });
});

describe('specs line', () => {
  it('shows fuel, engine, gearbox and body; raw text for unknown values', () => {
    const deal = makeDeal();
    deal.listing = { ...deal.listing, fuel: 'diesel', engineL: 1.5, gearbox: 'manual', bodyType: 'wagon' };
    expect(formatDeal(deal, 'ru').caption).toContain('Дизель 1.5 · механика · универсал');
    expect(formatDeal(deal, 'uk').caption).toContain('Дизель 1.5 · механіка · універсал');
    deal.listing = { ...deal.listing, fuel: 'газ метан', engineL: null, gearbox: null, bodyType: undefined };
    expect(formatDeal(deal, 'ru').caption).toContain('газ метан');
  });
});
