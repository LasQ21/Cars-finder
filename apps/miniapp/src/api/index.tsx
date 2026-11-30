import { createContext, useContext, type ReactNode } from 'react';
import type { AppConfig } from '../config';
import type { ApiClient } from './client';
import { HttpApiClient } from './http';
import { MockApiClient, type MockScenario } from './mock';

export * from './client';
export { HttpApiClient } from './http';
export { MockApiClient } from './mock';

export function createApiClient(
  config: AppConfig,
  getInitData: () => string | null,
  mockScenario: MockScenario = 'normal',
): ApiClient {
  if (config.useMocks) return new MockApiClient({ delayMs: 350, scenario: mockScenario });
  return new HttpApiClient({ baseUrl: config.apiUrl, getInitData });
}

const ApiContext = createContext<ApiClient | null>(null);

export function ApiProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (!client) throw new Error('useApi outside ApiProvider');
  return client;
}
