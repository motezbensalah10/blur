/// <reference types="vite/client" />

// Typed Vite environment variables. Add every VITE_* key you read here so
// TypeScript catches typos and missing variables at build time.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_ENABLE_GOOGLE_AUTH?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
