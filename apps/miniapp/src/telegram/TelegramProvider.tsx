import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { MainButtonParams, TgBridge } from './bridge';

interface TgContextValue {
  bridge: TgBridge;
  main: MainButtonParams | null;
  setMain: (params: MainButtonParams | null) => void;
}

const TgContext = createContext<TgContextValue | null>(null);

export function TelegramProvider({ bridge, children }: { bridge: TgBridge; children: ReactNode }) {
  const [main, setMainState] = useState<MainButtonParams | null>(null);
  const value: TgContextValue = {
    bridge,
    main,
    setMain: (params) => {
      bridge.setMainButton(params);
      setMainState(params);
    },
  };
  return <TgContext.Provider value={value}>{children}</TgContext.Provider>;
}

function useTgContext(): TgContextValue {
  const ctx = useContext(TgContext);
  if (!ctx) throw new Error('useTelegram outside TelegramProvider');
  return ctx;
}

export function useTelegram(): TgBridge {
  return useTgContext().bridge;
}

/**
 * Shows Telegram's MainButton while the calling screen is mounted (or an
 * in-page button outside Telegram). Pass null to hide it.
 */
export function useMainButton(
  params: { text: string; enabled?: boolean; loading?: boolean; onClick: () => void } | null,
): void {
  const { setMain } = useTgContext();
  const onClickRef = useRef<() => void>(() => {});
  onClickRef.current = params?.onClick ?? (() => {});
  const visible = params !== null;
  const text = params?.text ?? '';
  const enabled = params?.enabled ?? true;
  const loading = params?.loading ?? false;

  useEffect(() => {
    if (!visible) {
      setMain(null);
      return;
    }
    setMain({ text, enabled, loading, onClick: () => onClickRef.current() });
    return () => setMain(null);
    // setMain is recreated each render but is behaviourally stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, text, enabled, loading]);
}

/** In-page stand-in for MainButton when running outside Telegram. */
export function FallbackMainButton() {
  const { bridge, main } = useTgContext();
  if (bridge.inTelegram || !main) return null;
  return (
    <div className="main-button-bar">
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={!main.enabled || main.loading}
        aria-busy={main.loading}
        onClick={main.onClick}
      >
        {main.loading ? '…' : main.text}
      </button>
    </div>
  );
}
