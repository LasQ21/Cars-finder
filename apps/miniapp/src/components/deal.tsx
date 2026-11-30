import { useState } from 'react';
import type { DealDto, FlagReason } from '@cars/shared/contracts';
import { formatUsd } from '@cars/shared/i18n';
import { useI18n } from '../i18n/I18nProvider';
import { useTelegram } from '../telegram/TelegramProvider';
import { carName, relativeTime, signedUsd, specLine, usd } from '../lib/format';

export function Photo({ src, alt, className }: { src: string | undefined; alt: string; className?: string }) {
  const { t } = useI18n();
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className={`photo photo-empty ${className ?? ''}`} role="img" aria-label={alt}>
        {t('app.deal.noPhoto')}
      </div>
    );
  }
  return (
    <img
      className={`photo ${className ?? ''}`}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
    />
  );
}

/** "≈ +$900 до ремонта" in a green (or red if negative) pill. */
export function ProfitBadge({ amount }: { amount: number | null }) {
  const { t } = useI18n();
  if (amount === null) return <span className="profit profit-unknown">{t('app.money.unknown')}</span>;
  return (
    <span className={`profit ${amount >= 0 ? 'profit-plus' : 'profit-minus'}`}>
      {t('app.money.beforeRepair', { amount: signedUsd(amount) })}
    </span>
  );
}

export function Flags({ flags }: { flags: FlagReason[] }) {
  const { t } = useI18n();
  if (flags.length === 0) return null;
  return (
    <div className="flags">
      {flags.map((f) => (
        <span key={f} className={`flag flag-${f}`}>
          {t(`app.flag.${f}`)}
        </span>
      ))}
    </div>
  );
}

export function MarketLine({ deal }: { deal: DealDto }) {
  const { t } = useI18n();
  const { marketPriceUsd, sampleSize } = deal.price;
  if (marketPriceUsd === null) return null;
  return (
    <div className="muted">
      {t('app.market.short', { amount: formatUsd(marketPriceUsd), count: sampleSize })}
    </div>
  );
}

export function FavoriteStar({
  active,
  onToggle,
}: {
  active: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const tg = useTelegram();
  return (
    <button
      type="button"
      className={`star${active ? ' star-on' : ''}`}
      aria-pressed={active}
      aria-label={active ? t('app.feed.removeFavorite') : t('app.feed.addFavorite')}
      onClick={(e) => {
        e.stopPropagation();
        tg.impact('medium');
        onToggle();
      }}
    >
      {active ? '★' : '☆'}
    </button>
  );
}

export function DealCard({
  deal,
  onOpen,
  onToggleFavorite,
}: {
  deal: DealDto;
  onOpen: () => void;
  onToggleFavorite: () => void;
}) {
  const { t } = useI18n();
  const l = deal.listing;
  const name = carName(l);
  return (
    <article className="card deal-card" data-testid="deal-card">
      <button type="button" className="card-tap" onClick={onOpen} aria-label={`${name} ${l.year}`}>
        <Photo src={l.photos[0]} alt={`${name} ${l.year}`} className="card-photo" />
        <div className="card-body">
          <div className="card-title-row">
            <h3 className="card-title">
              {name} <span className="card-year">{l.year}</span>
            </h3>
            <span className="card-price">{usd(l.priceUsd)}</span>
          </div>
          <div className="muted">{specLine(t, l)}</div>
          <ProfitBadge amount={deal.price.profitBeforeRepairUsd} />
          <MarketLine deal={deal} />
          <Flags flags={deal.verdict.flags} />
          <div className="card-meta muted">
            {[l.city, relativeTime(t, deal.notifiedAt)].filter(Boolean).join(' · ')}
          </div>
        </div>
      </button>
      <FavoriteStar active={deal.favorite} onToggle={onToggleFavorite} />
    </article>
  );
}
