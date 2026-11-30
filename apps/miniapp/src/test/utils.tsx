import { render } from '@testing-library/react';
import { vi } from 'vitest';
import type { Lang } from '@cars/shared/contracts';
import { MockApiClient, type MockScenario } from '../api/mock';
import type { ApiClient } from '../api/client';
import { App } from '../App';
import type { Route, Tab } from '../nav/Navigation';
import type { TgBridge } from '../telegram/bridge';

/** Browser-like bridge (no native buttons) with spies on every call. */
export function fakeBridge(): TgBridge {
  return {
    inTelegram: false,
    initDataRaw: null,
    languageCode: null,
    setBackButton: vi.fn(),
    setMainButton: vi.fn(),
    impact: vi.fn(),
    notify: vi.fn(),
    selection: vi.fn(),
    openLink: vi.fn(),
  };
}

export const NOW = new Date('2026-11-30T12:00:00Z');

export function renderApp(
  opts: {
    tab?: Tab;
    stack?: Route[];
    scenario?: MockScenario;
    api?: ApiClient;
    lang?: Lang;
    bridge?: TgBridge;
  } = {},
) {
  const api = opts.api ?? new MockApiClient({ scenario: opts.scenario ?? 'normal', now: NOW });
  const bridge = opts.bridge ?? fakeBridge();
  const result = render(
    <App
      api={api}
      bridge={bridge}
      initialLang={opts.lang ?? 'ru'}
      initialTab={opts.tab}
      initialStack={opts.stack}
      syncLangFromServer={false}
    />,
  );
  return { ...result, api, bridge };
}
