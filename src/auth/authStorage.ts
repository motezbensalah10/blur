// "Remember me" controls where the API session token is stored. With the box
// unchecked the token lives in sessionStorage and disappears when the window closes.

const REMEMBER_KEY = 'tazblur.remember';
const TOKEN_KEY = 'tazblur.auth.token';
const RESET_TOKEN_KEY = 'tazblur.auth.reset';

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

export function getStoredToken(): string | null {
  return authStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  authStorage.setItem(TOKEN_KEY, token);
}

export function setResetToken(token: string): void {
  try {
    sessionStorage.setItem(RESET_TOKEN_KEY, token);
  } catch {
    // Reset links without storage support simply cannot complete.
  }
}

export function getResetToken(): string | null {
  try {
    return sessionStorage.getItem(RESET_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function clearResetToken(): void {
  try {
    sessionStorage.removeItem(RESET_TOKEN_KEY);
  } catch {
    // Ignore.
  }
}

export function clearStoredSession(): void {
  authStorage.removeItem(TOKEN_KEY);
}
