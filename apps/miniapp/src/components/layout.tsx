import type { ReactNode } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { TABS, useNav, type Tab } from '../nav/Navigation';
import { useTelegram } from '../telegram/TelegramProvider';

/**
 * Screen title. Nested screens get an in-page back button only outside
 * Telegram; inside Telegram the native BackButton is used.
 */
export function Header({ title, nested = false, right }: { title: string; nested?: boolean; right?: ReactNode }) {
  const { t } = useI18n();
  const tg = useTelegram();
  const { pop } = useNav();
  return (
    <header className="header">
      {nested && !tg.inTelegram && (
        <button type="button" className="btn btn-ghost header-back" onClick={pop}>
          ‹ {t('app.back')}
        </button>
      )}
      <h1 className="header-title">{title}</h1>
      {right}
    </header>
  );
}

const TAB_ICONS: Record<Tab, string> = {
  feed: '🚗',
  favorites: '★',
  searches: '🔎',
  settings: '⚙️',
};

const TAB_KEYS = {
  feed: 'app.nav.feed',
  favorites: 'app.nav.favorites',
  searches: 'app.nav.searches',
  settings: 'app.nav.settings',
} as const;

export function BottomNav() {
  const { t } = useI18n();
  const tg = useTelegram();
  const { tab, setTab } = useNav();
  return (
    <nav className="bottom-nav">
      {TABS.map((key) => (
        <button
          key={key}
          type="button"
          className={`bottom-nav-item${tab === key ? ' active' : ''}`}
          aria-current={tab === key ? 'page' : undefined}
          onClick={() => {
            tg.selection();
            setTab(key);
          }}
        >
          <span className="bottom-nav-icon" aria-hidden="true">
            {TAB_ICONS[key]}
          </span>
          <span className="bottom-nav-label">{t(TAB_KEYS[key])}</span>
        </button>
      ))}
    </nav>
  );
}
