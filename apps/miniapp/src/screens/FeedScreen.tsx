import { useRef, useState } from 'react';
import type { DealsQuery } from '@cars/shared/contracts';
import { useApi } from '../api';
import { Chip } from '../components/controls';
import { DealCard } from '../components/deal';
import { Header } from '../components/layout';
import { AsyncView, EmptyState } from '../components/states';
import { useI18n } from '../i18n/I18nProvider';
import { useAsync } from '../lib/useAsync';
import { useNav } from '../nav/Navigation';
import { useTelegram } from '../telegram/TelegramProvider';
import { useToggleFavorite } from './useToggleFavorite';

const PAGE = 20;
type Sort = DealsQuery['sort'];

export function FeedScreen() {
  const api = useApi();
  const tg = useTelegram();
  const { t } = useI18n();
  const nav = useNav();
  const toggleFavorite = useToggleFavorite();
  const [sort, setSort] = useState<Sort>('fresh');
  const [loadingMore, setLoadingMore] = useState(false);
  const loaded = useRef(PAGE);

  const { state, reload, setData } = useAsync(
    // A silent refresh re-fetches everything already shown (capped by API max).
    () => api.getDeals({ sort, limit: Math.min(50, Math.max(PAGE, loaded.current)) }),
    [sort],
    nav.revision,
  );
  if (state.status === 'success') loaded.current = state.data.items.length;

  const changeSort = (next: Sort) => {
    if (next === sort) return;
    loaded.current = PAGE;
    setSort(next);
  };

  const loadMore = async (cursor: string) => {
    setLoadingMore(true);
    try {
      const page = await api.getDeals({ sort, cursor, limit: PAGE });
      setData((prev) => ({ items: [...prev.items, ...page.items], nextCursor: page.nextCursor }));
    } catch {
      tg.notify('error');
    } finally {
      setLoadingMore(false);
    }
  };

  const setFavorite = (listingId: string, value: boolean) =>
    setData((prev) => ({
      ...prev,
      items: prev.items.map((d) => (d.listing.id === listingId ? { ...d, favorite: value } : d)),
    }));

  return (
    <div className="screen">
      <Header title={t('app.feed.title')} />
      <div className="chips chips-sticky" role="group">
        <Chip selected={sort === 'fresh'} onClick={() => changeSort('fresh')}>
          {t('app.feed.sort.fresh')}
        </Chip>
        <Chip selected={sort === 'profit'} onClick={() => changeSort('profit')}>
          {t('app.feed.sort.profit')}
        </Chip>
      </div>
      <AsyncView
        state={state}
        onRetry={reload}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState icon="🚗" title={t('app.feed.empty')} hint={t('app.feed.emptyHint')} />}
      >
        {(data) => (
          <div className="list">
            {data.items.map((deal) => (
              <DealCard
                key={deal.listing.id}
                deal={deal}
                onOpen={() => {
                  tg.impact('light');
                  nav.push({ name: 'deal', listingId: deal.listing.id });
                }}
                onToggleFavorite={() =>
                  void toggleFavorite(deal.listing.id, deal.favorite, (v) =>
                    setFavorite(deal.listing.id, v),
                  )
                }
              />
            ))}
            {data.nextCursor && (
              <button
                type="button"
                className="btn btn-secondary btn-block"
                disabled={loadingMore}
                onClick={() => void loadMore(data.nextCursor!)}
              >
                {loadingMore ? t('app.state.loading') : t('app.feed.loadMore')}
              </button>
            )}
          </div>
        )}
      </AsyncView>
    </div>
  );
}
