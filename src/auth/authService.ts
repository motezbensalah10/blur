import type { Session, User } from '@supabase/supabase-js';
import { clearStoredSession } from './authStorage';
import { AuthError, getErrorMessage, isNetworkError, mapAuthError } from './errors';
import { getSupabase, isGoogleAuthEnabled } from './supabaseClient';

export interface SignUpResult {
  user: User;
  session: Session | null;
  needsEmailConfirmation: boolean;
}

export interface SignInResult {
  user: User;
  session: Session;
}

// Where Supabase should send the player after confirming email, resetting a
// password or completing OAuth. In Electron this becomes the deep-link handler.
export function getAuthRedirectUrl(): string {
  const { origin, pathname } = window.location;
  if (origin && origin !== 'null') return `${origin}${pathname}`;
  return window.location.href.split(/[?#]/)[0] || window.location.href;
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

  const { data, error } = await getSupabase().auth.signUp({
    email,
    password,
    options: {
      data: { username },
      emailRedirectTo: getAuthRedirectUrl(),
    },
  });

  if (error) {
    const mapped = mapAuthError(error);
    // The trigger can fail with a generic "Database error saving new user".
    // Re-check the username so the player still gets a useful message.
    if (mapped.code === 'unknown') {
      const stillAvailable = await isUsernameAvailable(username).catch(() => true);
      if (!stillAvailable) {
        throw new AuthError('username_taken', 'That username is already taken.', 'username');
      }
    }
    throw mapped;
  }

  if (!data.user) {
    throw new AuthError('unknown', 'Could not create your account. Please try again.');
  }

  // Supabase returns a user with an empty identities array when the email is
  // already registered (and email confirmation is enabled).
  if (data.user.identities && data.user.identities.length === 0) {
    throw new AuthError(
      'email_taken',
      'An account with this email already exists. Sign in instead.',
      'email',
    );
  }

  return {
    user: data.user,
    session: data.session,
    needsEmailConfirmation: data.session === null,
  };
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const { data, error } = await getSupabase().auth.signInWithPassword({ email, password });
  if (error) throw mapAuthError(error);
  if (!data.user || !data.session) {
    throw new AuthError('unknown', 'Could not sign in. Please try again.');
  }
  return { user: data.user, session: data.session };
}

export async function signOut(): Promise<void> {
  try {
    const { error } = await getSupabase().auth.signOut();
    if (error && !isNetworkError(error)) throw mapAuthError(error);
  } finally {
    // Even if the network is down, clear the local session so the player is
    // really signed out on this PC.
    clearStoredSession();
  }
}

export async function resetPassword(email: string): Promise<void> {
  const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
    redirectTo: getAuthRedirectUrl(),
  });
  if (error) throw mapAuthError(error);
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await getSupabase().auth.updateUser({ password });
  if (error) throw mapAuthError(error);
}

export async function resendConfirmation(email: string): Promise<void> {
  const { error } = await getSupabase().auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: getAuthRedirectUrl() },
  });
  if (error) throw mapAuthError(error);
}

export async function getSession(): Promise<Session | null> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw mapAuthError(error);
  return data.session;
}

export function onAuthStateChange(
  callback: (event: string, session: Session | null) => void,
): () => void {
  const { data } = getSupabase().auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => data.subscription.unsubscribe();
}

export async function isUsernameAvailable(username: string): Promise<boolean> {
  const { data, error } = await getSupabase().rpc('username_available', {
    candidate: username,
  });

  if (error) {
    const message = getErrorMessage(error).toLowerCase();
    // Older projects may not have run the RPC yet. Let the DB trigger enforce
    // uniqueness instead of blocking sign-up.
    if (message.includes('could not find the function') || message.includes('does not exist')) {
      return true;
    }
    throw mapAuthError(error);
  }

  return data === true;
}

export async function signInWithGoogle(): Promise<void> {
  if (!isGoogleAuthEnabled) {
    throw new AuthError('unknown', 'Google sign-in is not enabled for this build.');
  }

  const { error } = await getSupabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: getAuthRedirectUrl() },
  });
  if (error) throw mapAuthError(error);
}
