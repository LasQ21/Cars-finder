/** Runtime configuration read from Vite env. One flag switches mocks on/off. */
export interface AppConfig {
  useMocks: boolean;
  apiUrl: string;
}

export function readConfig(env: Partial<ImportMetaEnv> = import.meta.env): AppConfig {
  return {
    useMocks: env.VITE_USE_MOCKS !== 'false',
    apiUrl: (env.VITE_API_URL ?? '').replace(/\/+$/, ''),
  };
}
