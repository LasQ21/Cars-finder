import { useCallback } from 'react';
import { useApi } from '../api';
import { useTelegram } from '../telegram/TelegramProvider';

/**
 * Adds/removes a deal from favorites. `apply` is called optimistically with the
 * new value and again with the old one if the request fails.
 */
export function useToggleFavorite() {
  const api = useApi();
  const tg = useTelegram();
  return useCallback(
    async (listingId: string, current: boolean, apply: (value: boolean) => void) => {
      apply(!current);
      try {
        if (current) await api.removeFavorite(listingId);
        else await api.updateFavorite(listingId, { status: 'new' });
        tg.notify('success');
      } catch {
        apply(current);
        tg.notify('error');
      }
    },
    [api, tg],
  );
}
