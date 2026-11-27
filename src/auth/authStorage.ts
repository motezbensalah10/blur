// "Remember me" is implemented as a storage switch. Supabase reads/writes the
// session through this adapter, so unchecked sessions live only in
// sessionStorage and disappear when the browser/Electron window closes.

const REMEMBER_KEY = 'tazblur.remember';
const AUTH_KEYS = [
  'tazblur.auth',
  'tazblur.auth-user',
  'tazblur.auth-code-verifier',
];

export interface AuthStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function setRemember(remember: boolean): void {
  try {
    localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
  } catch {
    // Private mode / quota. Remember-me simply falls back to its default.
  }
}

export function isRemembered(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) !== '0';
  } catch {
    return true;
  }
}

function activeStorage(): Storage {
  return isRemembered() ? localStorage : sessionStorage;
}

export const authStorage: AuthStorageAdapter = {
  getItem(key) {
    try {
      return activeStorage().getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key, value) {
    try {
      activeStorage().setItem(key, value);
    } catch {
      // Ignore storage failures; the session just will not persist.
    }
  },
  removeItem(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore.
    }
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Ignore.
    }
  },
};

// Remove a session from both storages so switching Remember me cannot
// resurrect an old login.
export function clearStoredSession(): void {
  for (const key of AUTH_KEYS) authStorage.removeItem(key);
}
