import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/utils';

/** Text with NBSP thousands separators normalized to spaces. */
const text = (testId: string) => screen.getByTestId(testId).textContent!.replace(/\s/g, ' ');

const ACCENT = 'autoria:38912201';

describe('Favorite editor', () => {
  it('computes "net" from the repair estimate and saves it', async () => {
    const { api, bridge } = renderApp({ tab: 'favorites', stack: [{ name: 'favorite', listingId: ACCENT }] });
    // mock: +$900 before repair, $250 estimate
    await screen.findByTestId('sum-before');
    expect(text('sum-before')).toBe('≈ +$900');
    expect(text('sum-net')).toBe('≈ +$650');

    fireEvent.change(screen.getByLabelText('Ремонт (оценка)'), { target: { value: '400' } });
    expect(text('sum-net')).toBe('≈ +$500');

    // preset chip and +/- buttons, no typing needed
    fireEvent.click(screen.getByRole('button', { name: '$200' }));
    expect(text('sum-net')).toBe('≈ +$700');
    fireEvent.click(screen.getByRole('button', { name: 'Ремонт (оценка): Больше' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ремонт (оценка): Больше' }));
    expect(text('sum-net')).toBe('≈ +$600');

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(bridge.notify).toHaveBeenCalledWith('success'));
    const fav = (await api.listFavorites()).find((f) => f.deal.listing.id === ACCENT)!;
    expect(fav.repairEstimateUsd).toBe(300);
  });

  it('walks the status pipeline and shows the real profit after the sale', async () => {
    const { api } = renderApp({ tab: 'favorites', stack: [{ name: 'favorite', listingId: ACCENT }] });
    await screen.findByTestId('sum-before');
    expect(screen.queryByLabelText('Купил за')).toBeNull();

    fireEvent.click(screen.getByTestId('status-bought'));
    fireEvent.change(screen.getByLabelText('Купил за'), { target: { value: '4000' } });
    fireEvent.change(screen.getByLabelText('Ремонт (факт)'), { target: { value: '300' } });
    // bought $300 cheaper than asked -> before repair +1200, net = 1200 - 300 (actual)
    expect(text('sum-before')).toBe('≈ +$1 200');
    expect(text('sum-net')).toBe('≈ +$900');
    expect(screen.queryByTestId('sum-real')).toBeNull();

    fireEvent.click(screen.getByTestId('status-sold'));
    fireEvent.change(screen.getByLabelText('Продал за'), { target: { value: '5400' } });
    expect(text('sum-real')).toBe('+$1 100');

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(async () => {
      const fav = (await api.listFavorites()).find((f) => f.deal.listing.id === ACCENT)!;
      expect(fav).toMatchObject({ status: 'sold', buyPriceUsd: 4000, repairActualUsd: 300, sellPriceUsd: 5400 });
    });
  });

  it('removes from favorites and returns to the list', async () => {
    renderApp({ tab: 'favorites', stack: [{ name: 'favorite', listingId: ACCENT }] });
    await screen.findByTestId('sum-before');
    fireEvent.click(screen.getByRole('button', { name: 'Убрать из избранного' }));
    await waitFor(() => expect(screen.getAllByTestId('favorite-card')).toHaveLength(2));
  });
});
