// Friendly, typed auth errors. Services throw these; the UI maps them to
// inline messages. Raw server messages are never shown to the player.

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'email_taken'
  | 'username_taken'
  | 'invalid_username'
  | 'invalid_email'
  | 'weak_password'
  | 'rate_limited'
  | 'network'
  | 'unknown';

export type AuthField = 'username' | 'email' | 'password' | 'confirm';

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly field?: AuthField;

  constructor(code: AuthErrorCode, message: string, field?: AuthField) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    if (field !== undefined) this.field = field;
  }
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return '';
}

export function getErrorStatus(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number') return status;
  }
  return undefined;
}

export function isNetworkError(error: unknown): boolean {
  const message = getErrorMessage(error).toLowerCase();
  const status = getErrorStatus(error);

  return (
    status === 0 ||
    (error instanceof TypeError && message.includes('fetch')) ||
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('network error') ||
    message.includes('load failed') ||
    message.includes('timeout') ||
    message.includes('offline')
  );
}

export function mapAuthError(error: unknown): AuthError {
  const message = getErrorMessage(error).toLowerCase();
  const status = getErrorStatus(error);

  if (error instanceof AuthError) return error;

  if (error instanceof ApiError) {
    switch (error.code) {
      case 'invalid_credentials':
      case 'email_not_confirmed':
      case 'email_taken':
      case 'username_taken':
      case 'invalid_username':
      case 'invalid_email':
      case 'weak_password':
      case 'rate_limited':
      case 'network':
        return new AuthError(
          error.code,
          error.message,
          error.code === 'email_taken' || error.code === 'invalid_email'
            ? 'email'
            : error.code === 'username_taken' || error.code === 'invalid_username'
              ? 'username'
              : error.code === 'weak_password'
                ? 'password'
                : undefined,
        );
      default:
        return new AuthError('unknown', error.message || 'Something went wrong. Please try again.');
    }
  }

  if (isNetworkError(error)) {
    return new AuthError(
      'network',
      'Network error. Check your connection and try again.',
    );
  }

  if (status === 429 || message.includes('rate limit') || message.includes('too many requests')) {
    return new AuthError(
      'rate_limited',
      'Too many attempts. Wait a minute and try again.',
    );
  }

  if (message.includes('email not confirmed')) {
    return new AuthError(
      'email_not_confirmed',
      'Please confirm your email before signing in.',
    );
  }

  if (message.includes('invalid login credentials') || message.includes('invalid credentials')) {
    return new AuthError('invalid_credentials', 'Wrong email or password.');
  }

  if (
    message.includes('already registered') ||
    message.includes('already been registered') ||
    message.includes('user already exists')
  ) {
    return new AuthError(
      'email_taken',
      'An account with this email already exists. Sign in instead.',
      'email',
    );
  }

  if (message.includes('username_taken')) {
    return new AuthError(
      'username_taken',
      'That username is already taken.',
      'username',
    );
  }

  if (message.includes('invalid_username')) {
    return new AuthError(
      'invalid_username',
      'Username must be 3-16 characters using letters, numbers or _.',
      'username',
    );
  }

  if (
    message.includes('password should be') ||
    message.includes('weak password') ||
    message.includes('password is too short')
  ) {
    return new AuthError(
      'weak_password',
      'Password must be at least 8 characters with a letter and a number.',
      'password',
    );
  }

  return new AuthError('unknown', 'Something went wrong. Please try again.');
}
