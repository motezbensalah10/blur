/// <reference types="vite/client" />

// Typed Vite environment variables. Add every VITE_* key you read here so
// TypeScript catches typos and missing variables at build time.
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_DISABLE_ACCOUNTS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
