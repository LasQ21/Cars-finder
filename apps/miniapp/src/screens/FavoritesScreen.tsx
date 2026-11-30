import { useState } from 'react';
import type { FavoriteDto, FavoriteStatus } from '@cars/shared/contracts';
import { useApi } from '../api';
import { Chip } from '../components/controls';
import { Photo } from '../components/deal';
import { Header } from '../components/layout';
import { AsyncView, EmptyState } from '../components/states';
import { useI18n } from '../i18n/I18nProvider';
import { carName, signedUsd, usd } from '../lib/format';
import { favoriteProfit } from '../lib/profit';
import { useAsync } from '../lib/useAsync';
import { useNav } from '../nav/Navigation';

type Filter = 'all' | 'active' | 'done';
const DONE: FavoriteStatus[] = ['rejected', 'sold'];

export function FavoritesScreen() {
  const api = useApi();
  const { t } = useI18n();
  const nav = useNav();
  const [filter, setFilter] = useState<Filter>('all');
  const { state, reload } = useAsync(() => api.listFavorites(), [], nav.revision);

  const visible = (list: FavoriteDto[]) =>
    list.filter((f) =>
      filter === 'all' ? true : filter === 'done' ? DONE.includes(f.status) : !DONE.includes(f.status),
    );

  return (
    <div className="screen">
      <Header title={t('app.favorites.title')} />
      <AsyncView
        state={state}
        onRetry={reload}
        isEmpty={(list) => list.length === 0}
        empty={<EmptyState icon="☆" title={t('app.favorites.empty')} hint={t('app.favorites.emptyHint')} />}
      >
        {(list) => (
          <>
            <div className="chips chips-sticky" role="group">
              {(['all', 'active', 'done'] as const).map((f) => (
                <Chip key={f} selected={filter === f} onClick={() => setFilter(f)}>
                  {t(`app.favorites.filter.${f}`)}
                </Chip>
              ))}
            </div>
            <div className="list">
              {visible(list).map((f) => (
                <FavoriteRow
                  key={f.deal.listing.id}
                  fav={f}
                  onOpen={() => nav.push({ name: 'favorite', listingId: f.deal.listing.id })}
                />
              ))}
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}

function FavoriteRow({ fav, onOpen }: { fav: FavoriteDto; onOpen: () => void }) {
  const { t } = useI18n();
  const l = fav.deal.listing;
  const p = favoriteProfit(fav.deal, fav);
  let money: string;
  if (p.realUsd !== null) money = t('app.money.real', { amount: signedUsd(p.realUsd) });
  else if (p.netUsd !== null) money = t('app.money.net', { amount: signedUsd(p.netUsd) });
  else if (p.beforeRepairUsd !== null)
    money = t('app.money.beforeRepair', { amount: signedUsd(p.beforeRepairUsd) });
  else money = t('app.money.unknown');
  const amount = p.realUsd ?? p.netUsd ?? p.beforeRepairUsd;

  return (
    <article className="card fav-card" data-testid="favorite-card">
      <button type="button" className="card-tap fav-row" onClick={onOpen}>
        <Photo src={l.photos[0]} alt={carName(l)} className="fav-thumb" />
        <div className="fav-info">
          <h3 className="card-title">
            {carName(l)} <span className="card-year">{l.year}</span>
          </h3>
          <div className="fav-line">
            <span className={`status status-${fav.status}`}>{t(`app.status.${fav.status}`)}</span>
            <span className="muted">{usd(fav.buyPriceUsd ?? l.priceUsd)}</span>
          </div>
          <div className={`profit ${amount !== null && amount < 0 ? 'profit-minus' : 'profit-plus'}`}>{money}</div>
        </div>
      </button>
    </article>
  );
}
