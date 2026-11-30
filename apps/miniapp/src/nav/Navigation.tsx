import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTelegram } from '../telegram/TelegramProvider';

export type Tab = 'feed' | 'favorites' | 'searches' | 'settings';
export const TABS: Tab[] = ['feed', 'favorites', 'searches', 'settings'];

export type Route =
  | { name: 'deal'; listingId: string }
  | { name: 'favorite'; listingId: string }
  | { name: 'searchForm'; searchId: string | null };

interface NavValue {
  tab: Tab;
  /** Nested screens above the current tab root; empty = tab root is visible. */
  stack: Route[];
  /** Increments whenever a nested screen is closed, so tab roots can refresh silently. */
  revision: number;
  setTab: (tab: Tab) => void;
  push: (route: Route) => void;
  pop: () => void;
}

const NavContext = createContext<NavValue | null>(null);

/** Tiny stack navigator: one root per tab plus a stack of nested screens. */
export function NavigationProvider({
  initialTab = 'feed',
  initialStack = [],
  children,
}: {
  initialTab?: Tab;
  initialStack?: Route[];
  children: ReactNode;
}) {
  const bridge = useTelegram();
  const [tab, setTabState] = useState<Tab>(initialTab);
  const [stack, setStack] = useState<Route[]>(initialStack);
  const [revision, setRevision] = useState(0);

  const rootScroll = useRef(0);
  const push = useCallback((route: Route) => {
    setStack((s) => {
      if (s.length === 0) rootScroll.current = window.scrollY;
      return [...s, route];
    });
  }, []);
  const pop = useCallback(() => {
    setStack((s) => s.slice(0, -1));
    setRevision((r) => r + 1);
  }, []);
  const setTab = useCallback(
    (next: Tab) => {
      setTabState(next);
      setStack([]);
      setRevision((r) => r + 1);
    },
    [],
  );

  const depth = stack.length;
  useEffect(() => {
    bridge.setBackButton(depth > 0 ? pop : null);
  }, [bridge, depth, pop]);

  // Nested screens open at the top; going back restores the tab root's scroll.
  useLayoutEffect(() => {
    window.scrollTo(0, depth === 0 ? rootScroll.current : 0);
  }, [depth]);
  useLayoutEffect(() => {
    rootScroll.current = 0;
    window.scrollTo(0, 0);
  }, [tab]);

  const value = useMemo(
    () => ({ tab, stack, revision, setTab, push, pop }),
    [tab, stack, revision, setTab, push, pop],
  );
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export function useNav(): NavValue {
  const ctx = useContext(NavContext);
  if (!ctx) throw new Error('useNav outside NavigationProvider');
  return ctx;
}
