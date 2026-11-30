import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { dictionaries } from '@cars/shared/i18n';
import { MockApiClient } from '../api/mock';
import { NOW, renderApp } from '../test/utils';
import { detectLang } from './I18nProvider';

describe('language switching', () => {
  it('switches the whole UI to Ukrainian and saves the choice', async () => {
    const api = new MockApiClient({ now: NOW });
    const update = vi.spyOn(api, 'updateSettings');
    renderApp({ api, tab: 'settings' });
    expect(await screen.findByRole('heading', { name: 'Настройки' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Избранное/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Українська' }));

    expect(await screen.findByRole('heading', { name: 'Налаштування' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Обране/ })).toBeTruthy();
    expect(screen.getByText('Базові витрати')).toBeTruthy();
    expect(localStorage.getItem('cf.lang')).toBe('uk');
    await waitFor(() => expect(update).toHaveBeenCalledWith({ lang: 'uk' }));

    fireEvent.click(screen.getByRole('button', { name: 'Русский' }));
    expect(await screen.findByRole('heading', { name: 'Настройки' })).toBeTruthy();
  });

  it('renders the feed in Ukrainian', async () => {
    renderApp({ lang: 'uk' });
    expect((await screen.findAllByText('≈ +$900 до ремонту')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('168 тис. км · Бензин 1.4 л · Механіка').length).toBeGreaterThan(0);
  });
});

describe('detectLang', () => {
  it('defaults to ru, picks uk from Telegram, prefers the stored choice', () => {
    expect(detectLang(null)).toBe('ru');
    expect(detectLang('en')).toBe('ru');
    expect(detectLang('uk')).toBe('uk');
    localStorage.setItem('cf.lang', 'ru');
    expect(detectLang('uk')).toBe('ru');
  });
});

describe('app dictionaries', () => {
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  const appKeys = Object.keys(dictionaries.ru).filter((k) => k.startsWith('app.'));

  it('uk has every app key, non-empty, with the same placeholders', () => {
    expect(appKeys.length).toBeGreaterThan(100);
    for (const key of appKeys) {
      const ru = dictionaries.ru[key as keyof typeof dictionaries.ru];
      const uk = dictionaries.uk[key as keyof typeof dictionaries.uk];
      expect(uk, key).toBeTruthy();
      expect(placeholders(uk), key).toEqual(placeholders(ru));
    }
  });
});
