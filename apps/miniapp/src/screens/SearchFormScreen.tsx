import { useState } from 'react';
import type { SearchParams } from '@cars/shared/contracts';
import type { I18nKey } from '@cars/shared/i18n';
import { ApiError, useApi } from '../api';
import { Chip, RangeSlider, Section, Slider, Toggle } from '../components/controls';
import { Header } from '../components/layout';
import { AsyncView } from '../components/states';
import { useI18n } from '../i18n/I18nProvider';
import { CATALOG, FUELS, GEARBOXES, makeLabel, modelLabel } from '../lib/catalog';
import { fuelLabel, gearboxLabel, usd } from '../lib/format';
import {
  MILEAGE_MAX,
  MILEAGE_MIN,
  MILEAGE_STEP,
  PRICE_MAX,
  PRICE_MIN,
  PRICE_STEP,
  PROFIT_MAX,
  PROFIT_MIN,
  PROFIT_STEP,
  YEAR_MAX,
  YEAR_MIN,
  draftFromSearch,
  inputFromDraft,
  validateSearch,
  type SearchDraft,
} from '../lib/searchForm';
import { useAsync } from '../lib/useAsync';
import { useNav } from '../nav/Navigation';
import { useMainButton, useTelegram } from '../telegram/TelegramProvider';
import { makesSummary } from './SearchesScreen';

export function SearchFormScreen({ searchId }: { searchId: string | null }) {
  const api = useApi();
  const { t } = useI18n();
  const { state, reload } = useAsync(async () => {
    const [searches, settings] = await Promise.all([
      searchId ? api.listSearches() : Promise.resolve([] as SearchParams[]),
      api.getSettings(),
    ]);
    const search = searchId ? (searches.find((s) => s.id === searchId) ?? null) : null;
    if (searchId && !search) throw new ApiError('not found', 404);
    return draftFromSearch(search, settings.minProfitUsd);
  }, [searchId]);

  return (
    <div className="screen">
      <Header title={searchId ? t('app.searchForm.titleEdit') : t('app.searchForm.titleNew')} nested />
      <AsyncView state={state} onRetry={reload}>
        {(initial) => <SearchForm searchId={searchId} initial={initial} />}
      </AsyncView>
    </div>
  );
}

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function SearchForm({ searchId, initial }: { searchId: string | null; initial: SearchDraft }) {
  const api = useApi();
  const tg = useTelegram();
  const { t } = useI18n();
  const nav = useNav();
  const [draft, setDraft] = useState<SearchDraft>(initial);
  const [errors, setErrors] = useState<I18nKey[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const update = (patch: Partial<SearchDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors([]);
  };

  const selectedMakes = draft.makes.map((m) => m.make);
  // Makes stored on the server but missing from the catalog still get a chip.
  const makeKeys = [...CATALOG.map((m) => m.key), ...selectedMakes.filter((k) => !CATALOG.some((c) => c.key === k))];

  const toggleMake = (make: string) =>
    update({
      makes: selectedMakes.includes(make)
        ? draft.makes.filter((m) => m.make !== make)
        : [...draft.makes, { make, models: [] }],
    });

  const setModels = (make: string, models: string[]) =>
    update({ makes: draft.makes.map((m) => (m.make === make ? { ...m, models } : m)) });

  const save = async () => {
    const result = validateSearch(inputFromDraft(draft, makesSummary(t, draft.makes)));
    if (!result.ok) {
      setErrors(result.errors);
      tg.notify('error');
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    try {
      if (searchId) await api.updateSearch(searchId, result.value);
      else await api.createSearch(result.value);
      tg.notify('success');
      nav.pop();
    } catch {
      setSaveFailed(true);
      tg.notify('error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!searchId) return;
    if (!confirmDelete) {
      tg.notify('warning');
      setConfirmDelete(true);
      return;
    }
    try {
      await api.deleteSearch(searchId);
      tg.notify('success');
      nav.pop();
    } catch {
      setSaveFailed(true);
      tg.notify('error');
    }
  };

  useMainButton({ text: t('app.common.save'), loading: saving, onClick: () => void save() });

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {errors.length > 0 && (
        <div className="form-errors" role="alert">
          {errors.map((k) => (
            <div key={k}>{t(k)}</div>
          ))}
        </div>
      )}

      <Section title={t('app.searchForm.makes')}>
        <div className="chips">
          {makeKeys.map((k) => (
            <Chip key={k} selected={selectedMakes.includes(k)} onClick={() => toggleMake(k)}>
              {makeLabel(k)}
            </Chip>
          ))}
        </div>
        {draft.makes.length === 0 && <p className="muted">{t('app.searchForm.makesHint')}</p>}
        {draft.makes.map((m) => {
          const catalogModels = CATALOG.find((c) => c.key === m.make)?.models.map((x) => x.key) ?? [];
          const modelKeys = [...catalogModels, ...m.models.filter((x) => !catalogModels.includes(x))];
          return (
            <div key={m.make} className="sub-chips">
              <div className="field-label">{t('app.searchForm.models', { make: makeLabel(m.make) })}</div>
              <div className="chips">
                <Chip selected={m.models.length === 0} onClick={() => setModels(m.make, [])}>
                  {t('app.searchForm.anyModel')}
                </Chip>
                {modelKeys.map((x) => (
                  <Chip key={x} selected={m.models.includes(x)} onClick={() => setModels(m.make, toggle(m.models, x))}>
                    {modelLabel(m.make, x)}
                  </Chip>
                ))}
              </div>
            </div>
          );
        })}
      </Section>

      <Section>
        <RangeSlider
          testId="years"
          label={t('app.searchForm.years')}
          from={draft.yearFrom}
          to={draft.yearTo}
          min={YEAR_MIN}
          max={YEAR_MAX}
          step={1}
          onChange={(yearFrom, yearTo) => update({ yearFrom, yearTo })}
        />
        <RangeSlider
          testId="price"
          label={t('app.searchForm.price')}
          from={draft.priceFrom}
          to={draft.priceTo}
          min={PRICE_MIN}
          max={PRICE_MAX}
          step={PRICE_STEP}
          format={usd}
          onChange={(priceFrom, priceTo) => update({ priceFrom, priceTo })}
        />
        <Slider
          label={t('app.searchForm.mileage')}
          value={draft.mileageTo}
          min={MILEAGE_MIN}
          max={MILEAGE_MAX}
          step={MILEAGE_STEP}
          format={(v) => (v >= MILEAGE_MAX ? t('app.common.any') : t('app.mileage', { value: v }))}
          onChange={(mileageTo) => update({ mileageTo })}
        />
      </Section>

      <Section title={t('app.searchForm.gearbox')}>
        <div className="chips">
          <Chip selected={draft.gearbox.length === 0} onClick={() => update({ gearbox: [] })}>
            {t('app.searchForm.anyChip')}
          </Chip>
          {GEARBOXES.map((g) => (
            <Chip key={g} selected={draft.gearbox.includes(g)} onClick={() => update({ gearbox: toggle(draft.gearbox, g) })}>
              {gearboxLabel(t, g)}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title={t('app.searchForm.fuel')}>
        <div className="chips">
          <Chip selected={draft.fuel.length === 0} onClick={() => update({ fuel: [] })}>
            {t('app.searchForm.anyChip')}
          </Chip>
          {FUELS.map((f) => (
            <Chip key={f} selected={draft.fuel.includes(f)} onClick={() => update({ fuel: toggle(draft.fuel, f) })}>
              {fuelLabel(t, f)}
            </Chip>
          ))}
        </div>
      </Section>

      <Section>
        <Slider
          label={t('app.searchForm.minProfit')}
          value={draft.minProfitUsd}
          min={PROFIT_MIN}
          max={PROFIT_MAX}
          step={PROFIT_STEP}
          format={(v) => `+${usd(v)}`}
          onChange={(minProfitUsd) => update({ minProfitUsd })}
        />
      </Section>

      <Section>
        <label className="field-label" htmlFor="search-name">
          {t('app.searchForm.name')}
        </label>
        <input
          id="search-name"
          className="text-input"
          value={draft.name}
          maxLength={64}
          placeholder={t('app.searchForm.namePlaceholder')}
          onChange={(e) => update({ name: e.target.value })}
        />
        <Toggle
          checked={draft.enabled}
          label={t('app.searchForm.enabled')}
          onChange={(enabled) => update({ enabled })}
        />
      </Section>

      {saveFailed && (
        <div className="form-errors" role="alert">
          {t('app.common.saveError')}
        </div>
      )}

      {searchId && (
        <button type="button" className="btn btn-danger btn-block" onClick={() => void remove()}>
          {confirmDelete ? t('app.searchForm.deleteConfirm') : t('app.searchForm.delete')}
        </button>
      )}
    </form>
  );
}
