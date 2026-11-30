import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';

export type AsyncState<T> =
  | { status: 'loading'; data: undefined; error: undefined }
  | { status: 'error'; data: undefined; error: unknown }
  | { status: 'success'; data: T; error: undefined };

export interface AsyncResult<T> {
  state: AsyncState<T>;
  reload: () => void;
  /** Local (optimistic) update of loaded data. */
  setData: (update: (prev: T) => T) => void;
}

/**
 * Loads data on mount and when `deps` change (showing the loading state).
 * When `silentKey` changes, data is refetched in the background and swapped in
 * on success, so lists keep their content and scroll position.
 */
export function useAsync<T>(
  load: () => Promise<T>,
  deps: DependencyList,
  silentKey: unknown = null,
): AsyncResult<T> {
  const [state, setState] = useState<AsyncState<T>>({
    status: 'loading',
    data: undefined,
    error: undefined,
  });
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const firstSilent = useRef(true);

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading', data: undefined, error: undefined });
    loadRef.current().then(
      (data) => alive && setState({ status: 'success', data, error: undefined }),
      (error: unknown) => alive && setState({ status: 'error', data: undefined, error }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  useEffect(() => {
    if (firstSilent.current) {
      firstSilent.current = false;
      return;
    }
    let alive = true;
    loadRef.current().then(
      (data) => alive && setState({ status: 'success', data, error: undefined }),
      () => {
        // keep showing the previous data; the next explicit reload will surface errors
      },
    );
    return () => {
      alive = false;
    };
  }, [silentKey]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const setData = useCallback((update: (prev: T) => T) => {
    setState((s) => (s.status === 'success' ? { ...s, data: update(s.data) } : s));
  }, []);
  return { state, reload, setData };
}
