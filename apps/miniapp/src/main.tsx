import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { t } from '@cars/shared/i18n';

function App() {
  return <h1>{t('ru', 'common.appName')}</h1>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
