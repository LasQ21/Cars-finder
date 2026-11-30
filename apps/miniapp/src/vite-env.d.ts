/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "false" switches the app to the real HTTP API; anything else (or unset) uses mocks. */
  readonly VITE_USE_MOCKS?: string;
  /** Worker base URL, e.g. https://cars-finder.example.workers.dev */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
