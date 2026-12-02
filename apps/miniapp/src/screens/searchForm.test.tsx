import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MockApiClient } from '../api/mock';
import {
  PRICE_MAX,
  YEAR_MAX,
  YEAR_MIN,
  draftFromSearch,
  inputFromDraft,
  validateSearch,
} from '../lib/searchForm';
import { NOW, renderApp } from '../test/utils';

describe('validateSearch (zod)', () => {
  const base = inputFromDraft(draftFromSearch(null, 800), 'Любые марки');

  it('accepts a default draft and drops "no limit" values', () => {
    const res = validateSearch(base);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.yearFrom).toBeUndefined();
      expect(res.value.priceTo).toBeUndefined();
      expect(res.value.minProfitUsd).toBe(800);
    }
  });

  it('rejects year and price ranges where from > to', () => {
    const res = validateSearch({ ...base, yearFrom: 2012, yearTo: 2008, priceFrom: 6000, priceTo: 4000 });
    expect(res).toEqual({
      ok: false,
      errors: ['app.searchForm.error.yearRange', 'app.searchForm.error.priceRange'],
    });
  });

  it('rejects a too long name and a negative min profit', () => {
    const res = validateSearch({ ...base, name: 'x'.repeat(65), minProfitUsd: -1 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors).toContain('app.searchForm.error.name');
      expect(res.errors).toContain('app.searchForm.error.invalid');
    }
  });

  it('opens an old search with a price above the new $12k cap as "no limit"', () => {
    const d = draftFromSearch(
      { id: 'x', ownerUserId: 1, enabled: true, name: 'Accent', makes: [{ make: 'hyundai', models: ['accent'] }], priceTo: 15000, minProfitUsd: 800 },
      800,
    );
    expect(d.priceTo).toBe(PRICE_MAX);
    expect(inputFromDraft(d, 'x').priceTo).toBeUndefined();
    expect(inputFromDraft(d, 'x').makes).toEqual([{ make: 'hyundai', models: ['accent'] }]);
  });

  it('maps slider extremes back to undefined', () => {
    const d = draftFromSearch(null, 800);
    expect(d.yearFrom).toBe(YEAR_MIN);
    expect(d.yearTo).toBe(YEAR_MAX);
    expect(d.priceTo).toBe(PRICE_MAX);
    const input = inputFromDraft({ ...d, yearFrom: 2005, priceTo: 5000 }, 'x');
    expect(input).toMatchObject({ yearFrom: 2005, priceTo: 5000, name: 'x' });
    expect(input.yearTo).toBeUndefined();
  });
});

describe('Search form screen', () => {
  function yearSliders() {
    const years = screen.getByTestId('years');
    const [from, to] = within(years).getAllByRole('slider');
    return { from: from!, to: to! };
  }

  it('shows a validation error and does not save', async () => {
    const api = new MockApiClient({ now: NOW });
    const create = vi.spyOn(api, 'createSearch');
    const { bridge } = renderApp({ api, tab: 'searches', stack: [{ name: 'searchForm', searchId: null }] });
    await screen.findByRole('heading', { name: 'Новый поиск' });
    const { from, to } = yearSliders();
    fireEvent.change(from, { target: { value: '2015' } });
    fireEvent.change(to, { target: { value: '2010' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByText('Год «от» больше, чем «до»')).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    expect(bridge.notify).toHaveBeenCalledWith('error');
  });

  it('creates a search from chips and sliders, then returns to the list', async () => {
    const api = new MockApiClient({ now: NOW });
    const create = vi.spyOn(api, 'createSearch');
    renderApp({ api, tab: 'searches', stack: [{ name: 'searchForm', searchId: null }] });
    await screen.findByRole('heading', { name: 'Новый поиск' });

    fireEvent.click(screen.getByRole('button', { name: 'Daewoo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Lanos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Механика' }));
    const { from } = yearSliders();
    fireEvent.change(from, { target: { value: '2006' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    const input = create.mock.calls[0]![0];
    expect(input).toMatchObject({
      name: 'Daewoo Lanos',
      makes: [{ make: 'daewoo', models: ['lanos'] }],
      gearbox: ['manual'],
      yearFrom: 2006,
      minProfitUsd: 800,
      enabled: true,
    });
    expect(input.yearTo).toBeUndefined();
    await waitFor(() => expect(screen.getAllByTestId('search-card')).toHaveLength(4));
  });

  it('offers every make from the base and finds one by name', async () => {
    const api = new MockApiClient({ now: NOW });
    const create = vi.spyOn(api, 'createSearch');
    renderApp({ api, tab: 'searches', stack: [{ name: 'searchForm', searchId: null }] });
    await screen.findByRole('heading', { name: 'Новый поиск' });

    fireEvent.click(await screen.findByRole('button', { name: /^Все марки/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Найти марку' }), { target: { value: 'маз' } });
    expect(screen.queryByRole('button', { name: 'Hyundai' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Найти марку' }), { target: { value: 'mazda' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mazda' }));
    fireEvent.click(await screen.findByRole('button', { name: 'CX-5' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0]![0].makes).toEqual([{ make: 'mazda', models: ['cx-5'] }]);
  });

  it('keeps an existing Accent search unchanged when it is opened and saved', async () => {
    const api = new MockApiClient({ now: NOW });
    const update = vi.spyOn(api, 'updateSearch');
    const before = (await api.listSearches()).find((s) => s.id === 's1')!;
    renderApp({ api, tab: 'searches', stack: [{ name: 'searchForm', searchId: 's1' }] });
    await screen.findByRole('heading', { name: 'Изменить поиск' });
    expect((await screen.findByRole('button', { name: 'Accent' })).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const { id: _id, ownerUserId: _owner, ...input } = before;
    expect(update.mock.calls[0]![1]).toEqual(input);
  });

  it('still opens the form when the catalog request fails', async () => {
    const api = new MockApiClient({ now: NOW });
    vi.spyOn(api, 'getCatalog').mockRejectedValue(new Error('down'));
    renderApp({ api, tab: 'searches', stack: [{ name: 'searchForm', searchId: null }] });
    await screen.findByRole('heading', { name: 'Новый поиск' });
    expect(screen.getByRole('button', { name: 'Hyundai' })).toBeTruthy();
  });

  it('edits and deletes an existing search with a confirm tap', async () => {
    const api = new MockApiClient({ now: NOW });
    renderApp({ api, tab: 'searches', stack: [{ name: 'searchForm', searchId: 's2' }] });
    await screen.findByRole('heading', { name: 'Изменить поиск' });
    expect(screen.getByRole('button', { name: 'Daewoo' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Удалить поиск' }));
    fireEvent.click(screen.getByRole('button', { name: 'Нажмите ещё раз, чтобы удалить' }));
    await waitFor(async () => expect((await api.listSearches()).map((s) => s.id)).toEqual(['s1', 's3']));
  });
});
