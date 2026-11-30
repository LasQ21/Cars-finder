import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MockApiClient } from '../api/mock';
import { NOW, renderApp } from '../test/utils';

describe('Feed', () => {
  it('renders deal cards from mocks with profit and flags', async () => {
    renderApp();
    const cards = await screen.findAllByTestId('deal-card');
    expect(cards).toHaveLength(8);
    // fresh first: the Accent posted 4 minutes ago
    expect(within(cards[0]!).getByText('Hyundai Accent')).toBeTruthy();
    expect(within(cards[0]!).getByText('≈ +$900 до ремонта')).toBeTruthy();
    expect(within(cards[0]!).getByText('$4 300')).toBeTruthy();
    expect(screen.getAllByText('⚠️ возможен ремонт').length).toBeGreaterThan(0);
  });

  it('sorts by profit', async () => {
    renderApp();
    await screen.findAllByTestId('deal-card');
    fireEvent.click(screen.getByRole('button', { name: 'По заработку' }));
    await waitFor(() => {
      const first = screen.getAllByTestId('deal-card')[0]!;
      expect(within(first).getByText('Chevrolet Aveo')).toBeTruthy();
      expect(within(first).getByText('≈ +$1 400 до ремонта')).toBeTruthy();
    });
  });

  it('shows the empty state', async () => {
    renderApp({ scenario: 'empty' });
    expect(await screen.findByText('Пока нет находок')).toBeTruthy();
  });

  it('shows the error state and retries', async () => {
    const api = new MockApiClient({ scenario: 'error', now: NOW });
    const spy = vi.spyOn(api, 'getDeals');
    renderApp({ api });
    expect(await screen.findByTestId('error-state')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });

  it('toggles favorite from the card', async () => {
    const { api, bridge } = renderApp();
    const cards = await screen.findAllByTestId('deal-card');
    const lanos2012 = cards.find((c) => within(c).queryByText('$3 950'))!;
    fireEvent.click(within(lanos2012).getByRole('button', { name: 'В избранное' }));
    await waitFor(() => expect(bridge.notify).toHaveBeenCalledWith('success'));
    const favs = await api.listFavorites();
    expect(favs.some((f) => f.deal.listing.externalId === '38906502')).toBe(true);
  });

  it('opens deal details and goes back', async () => {
    const { bridge } = renderApp();
    const cards = await screen.findAllByTestId('deal-card');
    fireEvent.click(within(cards[0]!).getByRole('button', { name: 'Hyundai Accent 2008' }));
    expect(await screen.findByRole('heading', { name: 'Hyundai Accent 2008' })).toBeTruthy();
    // Telegram BackButton is requested for nested screens
    expect(bridge.setBackButton).toHaveBeenLastCalledWith(expect.any(Function));
    fireEvent.click(screen.getByRole('button', { name: /Назад/ }));
    await waitFor(() => expect(screen.getAllByTestId('deal-card')).toHaveLength(8));
    expect(bridge.setBackButton).toHaveBeenLastCalledWith(null);
  });
});

describe('Deal details', () => {
  it('renders gallery, market and actions', async () => {
    const { bridge } = renderApp({ stack: [{ name: 'deal', listingId: 'autoria:38912201' }] });
    expect(await screen.findByRole('heading', { name: 'Hyundai Accent 2008' })).toBeTruthy();
    expect(screen.getByText('1 / 3')).toBeTruthy();
    expect(screen.getByText(/Один владелец/)).toBeTruthy();
    expect(await screen.findByText('$5 350')).toBeTruthy();
    expect(screen.getByText(/Посчитано по 34 похожим/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть на AUTO.RIA' }));
    expect(bridge.openLink).toHaveBeenCalledWith(expect.stringContaining('auto.ria.com'));
    fireEvent.click(screen.getByRole('button', { name: '★ В избранном' }));
    expect(await screen.findByRole('button', { name: '☆ В избранное' })).toBeTruthy();
  });

  it('shows not found', async () => {
    renderApp({ stack: [{ name: 'deal', listingId: 'autoria:missing' }] });
    expect(await screen.findByText('Объявление не найдено')).toBeTruthy();
  });
});

describe('Searches', () => {
  it('lists searches and toggles one', async () => {
    const { api } = renderApp({ tab: 'searches' });
    const cards = await screen.findAllByTestId('search-card');
    expect(cards).toHaveLength(3);
    expect(within(cards[0]!).getByText('Hyundai Accent, Chevrolet Aveo')).toBeTruthy();
    const toggle = within(cards[0]!).getByRole('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(async () => expect((await api.listSearches())[0]!.enabled).toBe(false));
  });

  it('shows the empty state with a create button', async () => {
    renderApp({ tab: 'searches', scenario: 'empty' });
    expect(await screen.findByText('Поисков пока нет')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '+ Новый поиск' }));
    expect(await screen.findByRole('heading', { name: 'Новый поиск' })).toBeTruthy();
  });

  it('shows the error state', async () => {
    renderApp({ tab: 'searches', scenario: 'error' });
    expect(await screen.findByTestId('error-state')).toBeTruthy();
  });
});

describe('Favorites', () => {
  it('lists favorites with statuses and money', async () => {
    renderApp({ tab: 'favorites' });
    const cards = await screen.findAllByTestId('favorite-card');
    expect(cards).toHaveLength(3);
    expect(screen.getByText('Звонил')).toBeTruthy();
    // Accent: +$900 before repair, $250 repair estimate
    expect(screen.getByText('чистыми ≈ +$650')).toBeTruthy();
    // Lanos sold: 4050 - 2900 - 120
    expect(screen.getByText('заработал +$1 030')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Закрытые' }));
    expect(screen.getAllByTestId('favorite-card')).toHaveLength(1);
  });

  it('shows the empty state', async () => {
    renderApp({ tab: 'favorites', scenario: 'empty' });
    expect(await screen.findByText('В избранном пусто')).toBeTruthy();
  });

  it('shows not found for a missing favorite', async () => {
    renderApp({ stack: [{ name: 'favorite', listingId: 'autoria:38905233' }] });
    expect(await screen.findByText('Авто нет в избранном')).toBeTruthy();
  });
});

describe('Settings', () => {
  it('renders current settings and saves changes', async () => {
    const { api } = renderApp({ tab: 'settings' });
    expect(await screen.findByText('$150')).toBeTruthy();
    expect(screen.getByText('+$800')).toBeTruthy();
    expect(screen.getByText('23:00')).toBeTruthy();
    expect(screen.getByText('07:00')).toBeTruthy();
    // no save button until something changes
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Базовые расходы'), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(async () => expect((await api.getSettings()).baseCostsUsd).toBe(200));
  });

  it('shows the error state', async () => {
    renderApp({ tab: 'settings', scenario: 'error' });
    expect(await screen.findByTestId('error-state')).toBeTruthy();
  });
});
