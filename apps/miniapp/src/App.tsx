import { useEffect } from 'react';
import type { Lang } from '@cars/shared/contracts';
import { ApiProvider, useApi, type ApiClient } from './api';
import { BottomNav } from './components/layout';
import { I18nProvider, useI18n } from './i18n/I18nProvider';
import { NavigationProvider, useNav, type Route, type Tab } from './nav/Navigation';
import { DealScreen } from './screens/DealScreen';
import { FavoriteScreen } from './screens/FavoriteScreen';
import { FavoritesScreen } from './screens/FavoritesScreen';
import { FeedScreen } from './screens/FeedScreen';
import { SearchFormScreen } from './screens/SearchFormScreen';
import { SearchesScreen } from './screens/SearchesScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import type { TgBridge } from './telegram/bridge';
import { FallbackMainButton, TelegramProvider } from './telegram/TelegramProvider';

export interface AppProps {
  api: ApiClient;
  bridge: TgBridge;
  initialLang: Lang;
  initialTab?: Tab;
  initialStack?: Route[];
  /** Apply the language stored in server settings on start (off in isolated tests). */
  syncLangFromServer?: boolean;
}

export function App({ api, bridge, initialLang, initialTab, initialStack, syncLangFromServer = true }: AppProps) {
  return (
    <TelegramProvider bridge={bridge}>
      <I18nProvider initialLang={initialLang}>
        <ApiProvider client={api}>
          <NavigationProvider initialTab={initialTab} initialStack={initialStack}>
            <Shell syncLang={syncLangFromServer} />
          </NavigationProvider>
        </ApiProvider>
      </I18nProvider>
    </TelegramProvider>
  );
}

function TabRoot({ tab }: { tab: Tab }) {
  switch (tab) {
    case 'feed':
      return <FeedScreen />;
    case 'favorites':
      return <FavoritesScreen />;
    case 'searches':
      return <SearchesScreen />;
    case 'settings':
      return <SettingsScreen />;
  }
}

function RouteScreen({ route }: { route: Route }) {
  switch (route.name) {
    case 'deal':
      return <DealScreen listingId={route.listingId} />;
    case 'favorite':
      return <FavoriteScreen listingId={route.listingId} />;
    case 'searchForm':
      return <SearchFormScreen searchId={route.searchId} />;
  }
}

function Shell({ syncLang }: { syncLang: boolean }) {
  const api = useApi();
  const { setLang } = useI18n();
  const { tab, stack } = useNav();
  const top = stack[stack.length - 1];

  useEffect(() => {
    if (!syncLang) return;
    api.getSettings().then(
      (s) => setLang(s.lang),
      () => {
        // offline: keep the detected language
      },
    );
  }, [api, setLang, syncLang]);

  return (
    <div className={`app${top ? '' : ' app-with-nav'}`}>
      {/* The tab root stays mounted under nested screens to keep its data and scroll. */}
      <main hidden={top !== undefined}>
        <TabRoot key={tab} tab={tab} />
      </main>
      {top && (
        <main key={stack.length}>
          <RouteScreen route={top} />
        </main>
      )}
      {!top && <BottomNav />}
      <FallbackMainButton />
    </div>
  );
}
