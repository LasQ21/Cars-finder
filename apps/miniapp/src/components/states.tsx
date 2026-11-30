import type { ReactNode } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import type { AsyncState } from '../lib/useAsync';

export function Loading() {
  const { t } = useI18n();
  return (
    <div className="state" role="status" aria-live="polite">
      <div className="spinner" aria-hidden="true" />
      <div className="state-hint">{t('app.state.loading')}</div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon: string;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="state" data-testid="empty-state">
      <div className="state-icon" aria-hidden="true">
        {icon}
      </div>
      <div className="state-title">{title}</div>
      {hint && <div className="state-hint">{hint}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ onRetry, title }: { onRetry?: () => void; title?: string }) {
  const { t } = useI18n();
  return (
    <div className="state" role="alert" data-testid="error-state">
      <div className="state-icon" aria-hidden="true">
        ⚠️
      </div>
      <div className="state-title">{title ?? t('app.state.error')}</div>
      <div className="state-hint">{t('app.state.errorHint')}</div>
      {onRetry && (
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          {t('app.state.retry')}
        </button>
      )}
    </div>
  );
}

/** Renders loading / error / empty / content for an async state. */
export function AsyncView<T>({
  state,
  onRetry,
  isEmpty,
  empty,
  errorTitle,
  children,
}: {
  state: AsyncState<T>;
  onRetry: () => void;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  errorTitle?: (error: unknown) => string | undefined;
  children: (data: T) => ReactNode;
}) {
  if (state.status === 'loading') return <Loading />;
  if (state.status === 'error')
    return <ErrorState onRetry={onRetry} title={errorTitle?.(state.error)} />;
  if (isEmpty?.(state.data) && empty) return <>{empty}</>;
  return <>{children(state.data)}</>;
}
