import {
  backButton,
  hapticFeedback,
  init,
  isTMA,
  mainButton,
  miniApp,
  openLink,
  retrieveLaunchParams,
  retrieveRawInitData,
  themeParams,
  viewport,
} from '@telegram-apps/sdk-react';

export type ImpactStyle = 'light' | 'medium' | 'heavy';
export type NotifyType = 'success' | 'warning' | 'error';

export interface MainButtonParams {
  text: string;
  enabled: boolean;
  loading: boolean;
  onClick: () => void;
}

/**
 * The slice of Telegram we use. The SDK-backed implementation drives the native
 * BackButton/MainButton; the browser fallback is a no-op so the app also runs
 * in a plain browser (dev) and in tests, where the UI renders its own buttons.
 */
export interface TgBridge {
  readonly inTelegram: boolean;
  readonly initDataRaw: string | null;
  readonly languageCode: string | null;
  setBackButton(onClick: (() => void) | null): void;
  setMainButton(params: MainButtonParams | null): void;
  impact(style?: ImpactStyle): void;
  notify(type: NotifyType): void;
  selection(): void;
  openLink(url: string): void;
}

function attempt(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.warn('[telegram]', e);
  }
}

export function createBrowserBridge(languageCode: string | null = null): TgBridge {
  return {
    inTelegram: false,
    initDataRaw: null,
    languageCode,
    setBackButton() {},
    setMainButton() {},
    impact() {},
    notify() {},
    selection() {},
    openLink(url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
  };
}

/** Initializes the SDK; returns the browser fallback when not inside Telegram or if init fails. */
export function createTelegramBridge(): TgBridge {
  const browserLang = typeof navigator !== 'undefined' ? navigator.language : null;
  try {
    if (!isTMA()) return createBrowserBridge(browserLang);
    init();
  } catch (e) {
    console.warn('[telegram] init failed, using browser fallback', e);
    return createBrowserBridge(browserLang);
  }

  attempt(() => {
    themeParams.mountSync();
    themeParams.bindCssVars();
    document.documentElement.dataset.theme = themeParams.isDark() ? 'dark' : 'light';
  });
  attempt(() => {
    miniApp.mountSync();
    miniApp.bindCssVars();
  });
  attempt(() => {
    void viewport
      .mount()
      .then(() => {
        viewport.bindCssVars();
        viewport.expand();
      })
      .catch((e: unknown) => console.warn('[telegram] viewport', e));
  });
  attempt(() => backButton.mount());
  attempt(() => mainButton.mount());

  let initDataRaw: string | null = null;
  let languageCode: string | null = null;
  attempt(() => {
    initDataRaw = retrieveRawInitData() ?? null;
    languageCode = retrieveLaunchParams().tgWebAppData?.user?.language_code ?? null;
  });

  let offBack: (() => void) | null = null;
  let offMain: (() => void) | null = null;

  const bridge: TgBridge = {
    inTelegram: true,
    initDataRaw,
    languageCode,
    setBackButton(onClick) {
      attempt(() => {
        offBack?.();
        offBack = null;
        if (onClick) {
          offBack = backButton.onClick(onClick);
          backButton.show();
        } else {
          backButton.hide();
        }
      });
    },
    setMainButton(params) {
      attempt(() => {
        offMain?.();
        offMain = null;
        if (!params) {
          mainButton.setParams({ isVisible: false, isLoaderVisible: false });
          return;
        }
        offMain = mainButton.onClick(params.onClick);
        mainButton.setParams({
          text: params.text,
          isVisible: true,
          isEnabled: params.enabled && !params.loading,
          isLoaderVisible: params.loading,
        });
      });
    },
    impact(style = 'light') {
      attempt(() => {
        if (hapticFeedback.impactOccurred.isAvailable()) hapticFeedback.impactOccurred(style);
      });
    },
    notify(type) {
      attempt(() => {
        if (hapticFeedback.notificationOccurred.isAvailable())
          hapticFeedback.notificationOccurred(type);
      });
    },
    selection() {
      attempt(() => {
        if (hapticFeedback.selectionChanged.isAvailable()) hapticFeedback.selectionChanged();
      });
    },
    openLink(url) {
      attempt(() => {
        if (openLink.isAvailable()) openLink(url);
        else window.open(url, '_blank', 'noopener,noreferrer');
      });
    },
  };

  attempt(() => miniApp.ready());
  return bridge;
}
