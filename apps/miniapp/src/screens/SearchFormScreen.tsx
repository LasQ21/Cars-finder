import { useMemo, useState } from 'react';
import type { CatalogResponse, SearchParams } from '@cars/shared/contracts';
import type { I18nKey } from '@cars/shared/i18n';
import { ApiError, useApi } from '../api';
import { Chip, RangeSlider, Section, Slider, Toggle } from '../components/controls';
import { Header } from '../components/layout';
import { AsyncView } from '../components/states';
import { useI18n } from '../i18n/I18nProvider';
import { FUELS, GEARBOXES, MODELS_SHOWN, buildFormCatalog, makeLabel, modelLabel } from '../lib/catalog';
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
    const [searches, settings, catalog] = await Promise.all([
      searchId ? api.listSearches() : Promise.resolve([] as SearchParams[]),
      api.getSettings(),
      // The form still works with the hand-picked makes if the catalog is unavailable.
      api.getCatalog().catch(() => [] as CatalogResponse),
    ]);
    const search = searchId ? (searches.find((s) => s.id === searchId) ?? null) : null;
    if (searchId && !search) throw new ApiError('not found', 404);
    return { draft: draftFromSearch(search, settings.minProfitUsd), catalog };
  }, [searchId]);

  return (
    <div className="screen">
      <Header title={searchId ? t('app.searchForm.titleEdit') : t('app.searchForm.titleNew')} nested />
      <AsyncView state={state} onRetry={reload}>
        {({ draft, catalog }) => <SearchForm searchId={searchId} initial={draft} catalog={catalog} />}
      </AsyncView>
    </div>
  );
}

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function SearchForm({
  searchId,
  initial,
  catalog = [],
}: {
  searchId: string | null;
  initial: SearchDraft;
  catalog?: CatalogResponse;
}) {
  const api = useApi();
  const tg = useTelegram();
  const { t } = useI18n();
  const nav = useNav();
  const [draft, setDraft] = useState<SearchDraft>(initial);
  const [errors, setErrors] = useState<I18nKey[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showAllMakes, setShowAllMakes] = useState(false);
  const [makeQuery, setMakeQuery] = useState('');
  const [expandedModels, setExpandedModels] = useState<string[]>([]);
  // Built once from what the search had when opened, so chips don't jump around while tapping.
  const formCatalog = useMemo(() => buildFormCatalog(catalog, initial.makes), [catalog, initial.makes]);

  const update = (patch: Partial<SearchDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors([]);
  };

  const selectedMakes = draft.makes.map((m) => m.make);
  const query = makeQuery.trim().toLowerCase();
  const shownMakes = showAllMakes
    ? formCatalog.all.filter((m) => !query || m.label.toLowerCase().includes(query) || m.key.includes(query))
    : formCatalog.popular;
  const hasMoreMakes = formCatalog.all.length > formCatalog.popular.length;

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
        {showAllMakes && (
          <input
            className="text-input"
            type="search"
            value={makeQuery}
            placeholder={t('app.searchForm.findMake')}
            aria-label={t('app.searchForm.findMake')}
            onChange={(e) => setMakeQuery(e.target.value)}
          />
        )}
        <div className="chips">
          {shownMakes.map((m) => (
            <Chip key={m.key} selected={selectedMakes.includes(m.key)} onClick={() => toggleMake(m.key)}>
              {m.label}
            </Chip>
          ))}
        </div>
        {showAllMakes && shownMakes.length === 0 && <p className="muted">{t('app.searchForm.noMakesFound')}</p>}
        {hasMoreMakes && (
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => {
              setShowAllMakes((v) => !v);
              setMakeQuery('');
            }}
          >
            {showAllMakes
              ? t('app.searchForm.popularMakes')
              : t('app.searchForm.allMakes', { count: formCatalog.all.length })}
          </button>
        )}
        {draft.makes.length === 0 && <p className="muted">{t('app.searchForm.makesHint')}</p>}
        {draft.makes.map((m) => {
          const known = formCatalog.all.find((c) => c.key === m.make)?.models ?? [];
          const allModels = [...known, ...m.models.filter((x) => !known.includes(x))];
          const expanded = expandedModels.includes(m.make);
          const modelKeys = expanded
            ? allModels
            : allModels.filter((x, i) => i < MODELS_SHOWN || m.models.includes(x));
          const hidden = allModels.length - modelKeys.length;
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
                {hidden > 0 && (
                  <button
                    type="button"
                    className="chip"
                    onClick={() => setExpandedModels((list) => [...list, m.make])}
                  >
                    {t('app.searchForm.moreModels', { count: hidden })}
                  </button>
                )}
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
