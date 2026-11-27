import { clearStoredSession, getStoredToken } from './authStorage';
import { ApiError } from './errors';

export const isAccountsEnabled = import.meta.env.VITE_DISABLE_ACCOUNTS !== 'true';

function baseUrl(): string {
  const raw = import.meta.env.VITE_API_URL;
  const value = typeof raw === 'string' ? raw.trim() : '';
  return (value || '/api').replace(/\/$/, '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const token = getStoredToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${baseUrl()}${path}`, { ...init, headers });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new ApiError('network', 'Network error. Check your connection and try again.', 0);
    }
    throw error;
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    const code = typeof error?.code === 'string' ? error.code : 'unknown';
    const message =
      typeof error?.message === 'string' && error.message.length > 0
        ? error.message
        : 'Something went wrong. Please try again.';

    if (response.status === 401 && !path.endsWith('/login')) {
      clearStoredSession();
    }

    throw new ApiError(code, message, response.status);
  }

  return payload as T;
}
