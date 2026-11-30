import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createApiClient } from './api';
import type { MockScenario } from './api/mock';
import { App } from './App';
import { readConfig } from './config';
import { detectLang } from './i18n/I18nProvider';
import { createTelegramBridge } from './telegram/bridge';
import './styles.css';

const bridge = createTelegramBridge();
const config = readConfig();

// Dev aid in mock mode: ?mock=empty or ?mock=error shows the empty / error states.
const scenarioParam = new URLSearchParams(window.location.search).get('mock');
const scenario: MockScenario =
  scenarioParam === 'empty' || scenarioParam === 'error' ? scenarioParam : 'normal';

const api = createApiClient(config, () => bridge.initDataRaw, scenario);
const initialLang = detectLang(bridge.languageCode);
document.documentElement.lang = initialLang;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App api={api} bridge={bridge} initialLang={initialLang} />
  </StrictMode>,
);
