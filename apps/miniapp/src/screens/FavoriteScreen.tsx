import { useState } from 'react';
import { FavoriteStatusSchema, type FavoriteDto, type FavoriteStatus, type FavoriteUpdate } from '@cars/shared/contracts';
import { useApi } from '../api';
import { Chip, MoneyField, Section } from '../components/controls';
import { Flags, Photo } from '../components/deal';
import { Header } from '../components/layout';
import { AsyncView, EmptyState } from '../components/states';
import { useI18n } from '../i18n/I18nProvider';
import { carName, signedUsd, specLine, usd } from '../lib/format';
import { favoriteProfit } from '../lib/profit';
import { useAsync } from '../lib/useAsync';
import { useNav } from '../nav/Navigation';
import { useMainButton, useTelegram } from '../telegram/TelegramProvider';

const STATUSES: FavoriteStatus[] = FavoriteStatusSchema.options;
const BOUGHT_OR_LATER: FavoriteStatus[] = ['bought', 'sold'];

type Draft = Required<Omit<FavoriteUpdate, 'note'>> & { note: string };

function draftOf(f: FavoriteDto): Draft {
  return {
    status: f.status,
    note: f.note,
    repairEstimateUsd: f.repairEstimateUsd,
    buyPriceUsd: f.buyPriceUsd,
    repairActualUsd: f.repairActualUsd,
    sellPriceUsd: f.sellPriceUsd,
  };
}

export function FavoriteScreen({ listingId }: { listingId: string }) {
  const api = useApi();
  const { t } = useI18n();
  const { state, reload } = useAsync(
    async () => (await api.listFavorites()).find((f) => f.deal.listing.id === listingId) ?? null,
    [listingId],
  );
  return (
    <div className="screen">
      <Header title={t('app.favorite.title')} nested />
      <AsyncView
        state={state}
        onRetry={reload}
        isEmpty={(f) => f === null}
        empty={<EmptyState icon="☆" title={t('app.favorite.notFound')} />}
      >
        {(fav) => (fav ? <FavoriteEditor fav={fav} /> : null)}
      </AsyncView>
    </div>
  );
}

export function FavoriteEditor({ fav }: { fav: FavoriteDto }) {
  const api = useApi();
  const tg = useTelegram();
  const { t } = useI18n();
  const nav = useNav();
  const [saved, setSaved] = useState<Draft>(() => draftOf(fav));
  const [draft, setDraft] = useState<Draft>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const l = fav.deal.listing;
  const p = favoriteProfit(fav.deal, draft);
  const showBuy = BOUGHT_OR_LATER.includes(draft.status) || draft.buyPriceUsd !== null || draft.repairActualUsd !== null;
  const showSell = draft.status === 'sold' || draft.sellPriceUsd !== null;

  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError(false);
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.updateFavorite(l.id, draft);
      const next = draftOf(res);
      setSaved(next);
      setDraft(next);
      tg.notify('success');
    } catch {
      setError(true);
      tg.notify('error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await api.removeFavorite(l.id);
      tg.notify('success');
      nav.pop();
    } catch {
      setError(true);
      tg.notify('error');
    }
  };

  useMainButton(
    dirty ? { text: t('app.common.save'), loading: saving, onClick: () => void save() } : null,
  );

  return (
    <div className="form">
      <button
        type="button"
        className="card card-tap fav-row"
        onClick={() => nav.push({ name: 'deal', listingId: l.id })}
        aria-label={t('app.favorite.openDeal')}
      >
        <Photo src={l.photos[0]} alt={carName(l)} className="fav-thumb" />
        <div className="fav-info">
          <h2 className="card-title">
            {carName(l)} <span className="card-year">{l.year}</span>
          </h2>
          <div className="muted">{specLine(t, l)}</div>
          <div className="card-price">{usd(l.priceUsd)}</div>
          <Flags flags={fav.deal.verdict.flags} />
        </div>
      </button>

      <Section title={t('app.favorite.status')}>
        <div className="chips" role="radiogroup">
          {STATUSES.map((s) => (
            <Chip key={s} selected={draft.status === s} onClick={() => set({ status: s })} testId={`status-${s}`}>
              {t(`app.status.${s}`)}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title={t('app.favorite.money')}>
        <div className="summary" data-testid="money-summary">
          <SummaryRow label={t('app.favorite.beforeRepair')} amount={p.beforeRepairUsd} testId="sum-before" />
          {p.netUsd !== null && <SummaryRow label={t('app.favorite.net')} amount={p.netUsd} strong testId="sum-net" />}
          {p.realUsd !== null && (
            <SummaryRow
              label={t('app.favorite.real')}
              hint={t('app.favorite.realHint')}
              amount={p.realUsd}
              strong
              exact
              testId="sum-real"
            />
          )}
        </div>
        <MoneyField
          label={t('app.favorite.repairEstimate')}
          value={draft.repairEstimateUsd}
          onChange={(repairEstimateUsd) => set({ repairEstimateUsd })}
          presets={[0, 200, 500, 1000]}
        />
        {showBuy && (
          <>
            <MoneyField
              label={t('app.favorite.buyPrice')}
              value={draft.buyPriceUsd}
              step={100}
              onChange={(buyPriceUsd) => set({ buyPriceUsd })}
            />
            <MoneyField
              label={t('app.favorite.repairActual')}
              value={draft.repairActualUsd}
              onChange={(repairActualUsd) => set({ repairActualUsd })}
            />
          </>
        )}
        {showSell && (
          <MoneyField
            label={t('app.favorite.sellPrice')}
            value={draft.sellPriceUsd}
            step={100}
            onChange={(sellPriceUsd) => set({ sellPriceUsd })}
          />
        )}
      </Section>

      <Section title={t('app.favorite.note')}>
        <textarea
          className="text-input textarea"
          aria-label={t('app.favorite.note')}
          value={draft.note}
          maxLength={2000}
          rows={3}
          placeholder={t('app.favorite.notePlaceholder')}
          onChange={(e) => set({ note: e.target.value })}
        />
      </Section>

      {error && (
        <div className="form-errors" role="alert">
          {t('app.common.saveError')}
        </div>
      )}

      <button type="button" className="btn btn-outline btn-block" onClick={() => nav.push({ name: 'deal', listingId: l.id })}>
        {t('app.favorite.openDeal')}
      </button>
      <button type="button" className="btn btn-danger btn-block" onClick={() => void remove()}>
        {t('app.favorite.remove')}
      </button>
    </div>
  );
}

function SummaryRow({
  label,
  hint,
  amount,
  strong,
  exact,
  testId,
}: {
  label: string;
  hint?: string;
  amount: number | null;
  strong?: boolean;
  exact?: boolean;
  testId?: string;
}) {
  const { t } = useI18n();
  return (
    <div className={`summary-row${strong ? ' summary-strong' : ''}`}>
      <span>
        {label}
        {hint && <small className="muted summary-hint">{hint}</small>}
      </span>
      <b
        data-testid={testId}
        className={amount === null ? 'muted' : amount >= 0 ? 'text-plus' : 'text-minus'}
      >
        {amount === null ? t('app.money.unknown') : `${exact ? '' : '≈ '}${signedUsd(amount)}`}
      </b>
    </div>
  );
}
