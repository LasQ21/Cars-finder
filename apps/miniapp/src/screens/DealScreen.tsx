import { useState } from 'react';
import type { DealDto } from '@cars/shared/contracts';
import { isNotFound, useApi } from '../api';
import { Section } from '../components/controls';
import { Flags, Photo, ProfitBadge } from '../components/deal';
import { Header } from '../components/layout';
import { AsyncView, ErrorState, Loading } from '../components/states';
import { useI18n } from '../i18n/I18nProvider';
import { carName, fuelLabel, gearboxLabel, usd } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useTelegram } from '../telegram/TelegramProvider';
import { useToggleFavorite } from './useToggleFavorite';

export function DealScreen({ listingId }: { listingId: string }) {
  const api = useApi();
  const { t } = useI18n();
  const { state, reload, setData } = useAsync(() => api.getDeal(listingId), [listingId]);
  return (
    <div className="screen">
      <Header title={t('app.deal.title')} nested />
      <AsyncView
        state={state}
        onRetry={reload}
        errorTitle={(e) => (isNotFound(e) ? t('app.deal.notFound') : undefined)}
      >
        {(deal) => <DealBody deal={deal} onFavoriteChange={(favorite) => setData((d) => ({ ...d, favorite }))} />}
      </AsyncView>
    </div>
  );
}

function DealBody({ deal, onFavoriteChange }: { deal: DealDto; onFavoriteChange: (v: boolean) => void }) {
  const { t } = useI18n();
  const tg = useTelegram();
  const toggleFavorite = useToggleFavorite();
  const l = deal.listing;
  const name = `${carName(l)} ${l.year}`;

  const specs: [string, string][] = [
    [t('app.deal.spec.year'), String(l.year)],
    ...(l.mileageKkm !== null
      ? [[t('app.deal.spec.mileage'), t('app.mileage', { value: l.mileageKkm })] as [string, string]]
      : []),
    ...(l.engineL !== null
      ? [[t('app.deal.spec.engine'), t('app.engine', { value: l.engineL })] as [string, string]]
      : []),
    ...(l.fuel ? [[t('app.deal.spec.fuel'), fuelLabel(t, l.fuel)] as [string, string]] : []),
    ...(l.gearbox ? [[t('app.deal.spec.gearbox'), gearboxLabel(t, l.gearbox)] as [string, string]] : []),
    ...(l.city ? [[t('app.deal.spec.city'), l.city] as [string, string]] : []),
    ...(l.vin ? [[t('app.deal.spec.vin'), l.vin] as [string, string]] : []),
  ];

  return (
    <>
      <Gallery photos={l.photos} alt={name} />
      <div className="deal-head">
        <h2 className="deal-title">{name}</h2>
        <div className="deal-sub muted">{l.title}</div>
        <div className="deal-price">{usd(l.priceUsd)}</div>
        <ProfitBadge amount={deal.price.profitBeforeRepairUsd} />
        <Flags flags={deal.verdict.flags} />
      </div>

      <div className="actions">
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => {
            tg.impact('medium');
            tg.openLink(l.url);
          }}
        >
          {t('app.deal.openSite', { site: t(`app.source.${l.source}`) })}
        </button>
        <button
          type="button"
          className={`btn btn-block ${deal.favorite ? 'btn-secondary' : 'btn-outline'}`}
          aria-pressed={deal.favorite}
          onClick={() => void toggleFavorite(l.id, deal.favorite, onFavoriteChange)}
        >
          {deal.favorite ? t('app.deal.inFavorites') : t('app.deal.addFavorite')}
        </button>
      </div>

      <MarketSection deal={deal} />

      <Section title={t('app.deal.specs')}>
        <dl className="specs">
          {specs.map(([k, v]) => (
            <div key={k} className="spec-row">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </Section>

      {l.badges.length > 0 && (
        <Section title={t('app.deal.badges')}>
          <div className="flags">
            {l.badges.map((b) => (
              <span key={b} className="flag">
                {b}
              </span>
            ))}
          </div>
        </Section>
      )}

      <Section title={t('app.deal.description')}>
        <p className="description">{l.description.trim() || t('app.deal.noDescription')}</p>
      </Section>
    </>
  );
}

function Gallery({ photos, alt }: { photos: string[]; alt: string }) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  if (photos.length === 0) return <Photo src={undefined} alt={alt} className="gallery-single" />;
  return (
    <div className="gallery">
      <div
        className="gallery-track"
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
      >
        {photos.map((src, i) => (
          <Photo key={i} src={src} alt={`${alt} ${i + 1}`} className="gallery-photo" />
        ))}
      </div>
      {photos.length > 1 && (
        <span className="gallery-counter">
          {t('app.deal.photoCounter', { n: Math.min(index + 1, photos.length), total: photos.length })}
        </span>
      )}
    </div>
  );
}

function MarketSection({ deal }: { deal: DealDto }) {
  const api = useApi();
  const { t } = useI18n();
  const { make, model, year } = deal.listing;
  const { state, reload } = useAsync(() => api.getMarket({ make, model, year }), [make, model, year]);
  const method = deal.price.method;

  let body;
  if (state.status === 'loading') body = <Loading />;
  else if (state.status === 'error') body = <ErrorState onRetry={reload} />;
  else if (state.data.medianUsd === null) body = <p className="muted">{t('app.deal.market.none')}</p>;
  else {
    const m = state.data;
    const max = Math.max(...m.history.map((h) => h.medianUsd), 1);
    const min = Math.min(...m.history.map((h) => h.medianUsd), max);
    body = (
      <>
        <div className="market-row">
          <span className="muted">{t('app.deal.market.median')}</span>
          <b className="market-median">{usd(m.medianUsd!)}</b>
        </div>
        <div className="muted">
          {t('app.deal.market.sample', { count: deal.price.sampleSize })} ·{' '}
          {t(`app.deal.market.method.${method}`)}
        </div>
        <div className="muted">{t('app.deal.market.active', { count: m.activeListings })}</div>
        {m.history.length > 1 && (
          <figure className="market-chart">
            <figcaption className="muted">{t('app.deal.market.history')}</figcaption>
            <div className="bars">
              {m.history.map((h) => (
                <div
                  key={h.week}
                  className="bar"
                  title={`${h.week}: ${usd(h.medianUsd)}`}
                  style={{ height: `${30 + (70 * (h.medianUsd - min)) / Math.max(1, max - min)}%` }}
                />
              ))}
            </div>
          </figure>
        )}
      </>
    );
  }
  return <Section title={t('app.deal.market')}>{body}</Section>;
}
