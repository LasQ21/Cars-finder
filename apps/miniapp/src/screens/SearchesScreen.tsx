import type { SearchParams } from '@cars/shared/contracts';
import { formatUsd } from '@cars/shared/i18n';
import { useApi } from '../api';
import { Toggle } from '../components/controls';
import { Header } from '../components/layout';
import { AsyncView, EmptyState } from '../components/states';
import { useI18n, type TFn } from '../i18n/I18nProvider';
import { makeLabel, modelLabel } from '../lib/catalog';
import { fuelLabel, gearboxLabel } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useNav } from '../nav/Navigation';
import { useTelegram } from '../telegram/TelegramProvider';

export function makesSummary(t: TFn, makes: SearchParams['makes']): string {
  if (makes.length === 0) return t('app.searches.anyMake');
  return makes
    .map((m) =>
      m.models.length === 0
        ? makeLabel(m.make)
        : `${makeLabel(m.make)} ${m.models.map((x) => modelLabel(m.make, x)).join('/')}`,
    )
    .join(', ');
}

export function searchSummary(t: TFn, s: SearchParams): string {
  const parts: string[] = [];
  if (s.yearFrom !== undefined && s.yearTo !== undefined)
    parts.push(t('app.searches.summary.years', { from: s.yearFrom, to: s.yearTo }));
  else if (s.yearFrom !== undefined) parts.push(t('app.searches.summary.yearFrom', { from: s.yearFrom }));
  else if (s.yearTo !== undefined) parts.push(t('app.searches.summary.yearTo', { to: s.yearTo }));
  if (s.priceTo !== undefined) parts.push(t('app.searches.summary.price', { amount: formatUsd(s.priceTo) }));
  if (s.mileageToKkm !== undefined)
    parts.push(t('app.searches.summary.mileage', { value: s.mileageToKkm }));
  if (s.gearbox?.length) parts.push(s.gearbox.map((g) => gearboxLabel(t, g)).join('/'));
  if (s.fuel?.length) parts.push(s.fuel.map((f) => fuelLabel(t, f)).join('/'));
  parts.push(t('app.searches.summary.minProfit', { amount: formatUsd(s.minProfitUsd) }));
  return parts.join(' · ');
}

export function SearchesScreen() {
  const api = useApi();
  const tg = useTelegram();
  const { t } = useI18n();
  const nav = useNav();
  const { state, reload, setData } = useAsync(() => api.listSearches(), [], nav.revision);

  const setEnabled = async (s: SearchParams, enabled: boolean) => {
    const apply = (v: boolean) =>
      setData((list) => list.map((x) => (x.id === s.id ? { ...x, enabled: v } : x)));
    apply(enabled);
    try {
      const { id: _id, ownerUserId: _owner, ...input } = s;
      await api.updateSearch(s.id, { ...input, enabled });
    } catch {
      apply(!enabled);
      tg.notify('error');
    }
  };

  const addButton = (
    <button
      type="button"
      className="btn btn-primary btn-block"
      onClick={() => {
        tg.impact('light');
        nav.push({ name: 'searchForm', searchId: null });
      }}
    >
      {t('app.searches.add')}
    </button>
  );

  return (
    <div className="screen">
      <Header title={t('app.searches.title')} />
      <AsyncView
        state={state}
        onRetry={reload}
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState icon="🔎" title={t('app.searches.empty')} hint={t('app.searches.emptyHint')} action={addButton} />
        }
      >
        {(list) => (
          <div className="list">
            {list.map((s) => (
              <article key={s.id} className={`card search-card${s.enabled ? '' : ' card-off'}`} data-testid="search-card">
                <button
                  type="button"
                  className="card-tap card-body"
                  onClick={() => nav.push({ name: 'searchForm', searchId: s.id })}
                >
                  <h3 className="card-title">{s.name || makesSummary(t, s.makes)}</h3>
                  <div>{makesSummary(t, s.makes)}</div>
                  <div className="muted">{searchSummary(t, s)}</div>
                </button>
                <div className="search-toggle">
                  <Toggle
                    checked={s.enabled}
                    ariaLabel={`${t('app.searches.toggle')}: ${s.name}`}
                    label={s.enabled ? t('app.common.on') : t('app.common.off')}
                    onChange={(v) => void setEnabled(s, v)}
                  />
                </div>
              </article>
            ))}
            {addButton}
          </div>
        )}
      </AsyncView>
    </div>
  );
}
