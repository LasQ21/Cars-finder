import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { t as translate, type I18nKey } from '@cars/shared/i18n';
import type { Lang } from '@cars/shared/contracts';

const STORAGE_KEY = 'cf.lang';

export type TFn = (key: I18nKey, vars?: Record<string, string | number>) => string;

interface I18nValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: TFn;
}

const I18nContext = createContext<I18nValue | null>(null);

/** Stored choice first, then Telegram/browser language (uk -> uk), otherwise ru. */
export function detectLang(languageCode: string | null): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'ru' || stored === 'uk') return stored;
  } catch {
    // storage may be unavailable in some webviews
  }
  return languageCode?.toLowerCase().startsWith('uk') ? 'uk' : 'ru';
}

export function I18nProvider({ initialLang, children }: { initialLang: Lang; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
    document.documentElement.lang = next;
  }, []);
  const value = useMemo<I18nValue>(
    () => ({ lang, setLang, t: (key, vars) => translate(lang, key, vars) }),
    [lang, setLang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}
