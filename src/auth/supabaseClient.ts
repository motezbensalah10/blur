import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { authStorage } from './authStorage';

interface SupabaseConfig {
  url: string;
  anonKey: string;
}

function readEnv(name: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_ANON_KEY'): string {
  const raw = import.meta.env[name];
  return typeof raw === 'string' ? raw.trim() : '';
}

function isPlaceholder(value: string): boolean {
  return (
    value.length === 0 ||
    value.startsWith('your-') ||
    value.includes('your-project')
  );
}

function isValidSupabaseUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    const isLocal =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    return parsed.protocol === 'https:' || isLocal;
  } catch {
    return false;
  }
}

function readConfig(): SupabaseConfig | null {
  const url = readEnv('VITE_SUPABASE_URL');
  const anonKey = readEnv('VITE_SUPABASE_ANON_KEY');

  if (isPlaceholder(url) || isPlaceholder(anonKey)) return null;

  if (!isValidSupabaseUrl(url)) {
    console.warn(
      `[auth] Ignoring invalid VITE_SUPABASE_URL: "${url}". Running without online accounts.`,
    );
    return null;
  }

  return { url, anonKey };
}

const config = readConfig();

// Online accounts are optional. With placeholder/missing env vars the game
// boots into local guest mode instead of failing at startup.
export const isSupabaseConfigured = config !== null;

export const isGoogleAuthEnabled =
  isSupabaseConfigured && import.meta.env.VITE_ENABLE_GOOGLE_AUTH === 'true';

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!config) {
    throw new Error(
      '[auth] Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env, then restart the dev server.',
    );
  }

  if (!client) {
    client = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
        storageKey: 'tazblur.auth',
        storage: authStorage,
      },
    });
  }

  return client;
}
