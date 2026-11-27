import { apiRequest } from './apiClient';
import {
  clearResetToken,
  clearStoredSession,
  getResetToken,
  getStoredToken,
  setResetToken,
  setStoredToken,
} from './authStorage';
import { ApiError, AuthError, mapAuthError } from './errors';
import type { AuthUser, Session } from './types';

export interface SignUpResult {
  user: AuthUser;
  needsEmailConfirmation: boolean;
}

export interface SignInResult {
  user: AuthUser;
  session: Session;
}

function toUser(value: unknown): AuthUser {
  if (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'email' in value &&
    'username' in value &&
    typeof value.id === 'string' &&
    typeof value.email === 'string' &&
    typeof value.username === 'string'
  ) {
    return { id: value.id, email: value.email, username: value.username };
  }
  throw new AuthError('unknown', 'Could not read your account. Please try again.');
}

export async function signUp(
  email: string,
  password: string,
  username: string,
): Promise<SignUpResult> {
  const available = await isUsernameAvailable(username);
  if (!available) {
    throw new AuthError('username_taken', 'That username is already taken.', 'username');
  }

  try {
    const data = await apiRequest<{
      user: unknown;
      token?: string;
      needsEmailConfirmation: boolean;
    }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, username }),
    });

    if (typeof data.token === 'string') setStoredToken(data.token);

    return {
      user: toUser(data.user),
      needsEmailConfirmation: data.needsEmailConfirmation === true,
    };
  } catch (error) {
    throw mapAuthError(error);
  }
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  try {
    const data = await apiRequest<{ user: unknown; token: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    setStoredToken(data.token);

    return {
      user: toUser(data.user),
      session: { user: toUser(data.user), access_token: data.token },
    };
  } catch (error) {
    throw mapAuthError(error);
  }
}

export async function signOut(): Promise<void> {
  try {
    await apiRequest('/auth/logout', { method: 'POST' });
  } catch {
    // Clear the local token even when the server is unreachable.
  } finally {
    clearStoredSession();
    clearResetToken();
  }
}

export async function resetPassword(email: string): Promise<void> {
  try {
    await apiRequest('/auth/forgot', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  } catch (error) {
    throw mapAuthError(error);
  }
}

export async function updatePassword(password: string): Promise<void> {
  const token = getResetToken();
  if (!token) {
    throw new AuthError('unknown', 'This reset link is invalid or has expired. Request a new one.');
  }

  try {
    await apiRequest('/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    });
    clearResetToken();
  } catch (error) {
    throw mapAuthError(error);
  }
}

export async function resendConfirmation(email: string): Promise<void> {
  try {
    await apiRequest('/auth/resend', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  } catch (error) {
    throw mapAuthError(error);
  }
}

export async function getSession(): Promise<Session | null> {
  const token = getStoredToken();
  if (!token) return null;

  try {
    const data = await apiRequest<{ user: unknown }>('/auth/me');
    return { user: toUser(data.user), access_token: token };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw mapAuthError(error);
  }
}

export async function isUsernameAvailable(username: string): Promise<boolean> {
  try {
    const data = await apiRequest<{ available: boolean }>(
      `/auth/username-available?username=${encodeURIComponent(username)}`,
    );
    return data.available === true;
  } catch {
    return true;
  }
}

export function storeResetToken(token: string): void {
  setResetToken(token);
}
