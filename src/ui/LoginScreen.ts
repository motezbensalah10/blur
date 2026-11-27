import type { User } from '@supabase/supabase-js';
import * as authService from '../auth/authService';
import { setRemember } from '../auth/authStorage';
import { AuthError, type AuthField } from '../auth/errors';
import { isGoogleAuthEnabled } from '../auth/supabaseClient';
import { MenuGamepad } from './MenuGamepad';

type Mode = 'signin' | 'signup' | 'forgot';
type MessageKind = 'error' | 'success' | 'info';

export interface LoginScreenOptions {
  initialTab?: Mode;
  message?: string;
  error?: string;
  onSignedIn: (user: User) => void | Promise<void>;
  onGuest: () => void;
}

const LOGIN_MARKUP = `
  <div class="auth-backdrop" aria-hidden="true"></div>
  <div class="auth-layout">
    <section class="auth-hero" aria-hidden="true">
      <div class="auth-kicker">NEON DOCKS // ACCESS</div>
      <h1 class="auth-title">TAZ<span>BLUR</span></h1>
      <p class="auth-tagline">
        Sign in to sync your best laps, unlocked cars and settings on every PC.
      </p>
      <div class="auth-car-wrap">
        <div class="auth-road"></div>
        <svg class="auth-car" viewBox="0 0 640 280" role="presentation">
          <defs>
            <linearGradient id="tazCarBody" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#ff5a72" />
              <stop offset="55%" stop-color="#d81f3d" />
              <stop offset="100%" stop-color="#5c0714" />
            </linearGradient>
            <linearGradient id="tazCarGlass" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#9fe8ff" />
              <stop offset="100%" stop-color="#12324a" />
            </linearGradient>
            <radialGradient id="tazCarGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="rgba(255,45,77,0.55)" />
              <stop offset="100%" stop-color="rgba(255,45,77,0)" />
            </radialGradient>
          </defs>
          <ellipse cx="320" cy="232" rx="250" ry="34" fill="url(#tazCarGlow)" />
          <path class="auth-car-shadow" d="M92 206 L150 160 L236 138 L330 128 L430 140 L540 172 L590 206 Z" />
          <path class="auth-car-body" d="M96 202 L148 158 L238 136 L330 126 L428 138 L540 170 L588 202 L570 216 L112 216 Z" fill="url(#tazCarBody)" />
          <path class="auth-car-glass" d="M214 150 L268 132 L338 128 L392 136 L420 154 L360 158 L258 158 Z" fill="url(#tazCarGlass)" />
          <path class="auth-car-line" d="M120 196 L180 170 L300 160 L440 168 L540 190" />
          <path class="auth-car-tail" d="M100 190 L132 180 L136 198 L104 204 Z" />
          <circle class="auth-car-wheel" cx="190" cy="208" r="34" />
          <circle class="auth-car-wheel" cx="472" cy="208" r="34" />
          <circle class="auth-car-rim" cx="190" cy="208" r="15" />
          <circle class="auth-car-rim" cx="472" cy="208" r="15" />
          <path class="auth-car-light" d="M560 184 L584 194 L580 202 L554 194 Z" />
        </svg>
      </div>
    </section>

    <section class="auth-card">
      <div class="auth-tabs" role="tablist" aria-label="Account access" data-tabs>
        <button class="auth-tab" type="button" role="tab" data-mode="signin" aria-selected="true">SIGN IN</button>
        <button class="auth-tab" type="button" role="tab" data-mode="signup" aria-selected="false">SIGN UP</button>
      </div>

      <form class="auth-form" novalidate>
        <div class="auth-field" data-field="username" hidden>
          <label for="auth-username">USERNAME</label>
          <input id="auth-username" data-field="username" name="username" type="text" autocomplete="username" minlength="3" maxlength="16" spellcheck="false" autocapitalize="none" />
          <p class="field-error" data-error-for="username" role="alert"></p>
        </div>

        <div class="auth-field" data-field="email">
          <label for="auth-email">EMAIL</label>
          <input id="auth-email" data-field="email" name="email" type="email" autocomplete="email" inputmode="email" spellcheck="false" autocapitalize="none" />
          <p class="field-error" data-error-for="email" role="alert"></p>
        </div>

        <div class="auth-field" data-field="password">
          <label for="auth-password">PASSWORD</label>
          <input id="auth-password" data-field="password" name="password" type="password" autocomplete="current-password" />
          <p class="field-error" data-error-for="password" role="alert"></p>
        </div>

        <div class="auth-field" data-field="confirm" hidden>
          <label for="auth-confirm">CONFIRM PASSWORD</label>
          <input id="auth-confirm" data-field="confirm" name="confirm" type="password" autocomplete="new-password" />
          <p class="field-error" data-error-for="confirm" role="alert"></p>
        </div>

        <label class="auth-remember" data-field="remember">
          <input id="auth-remember" name="remember" type="checkbox" checked />
          <span>Remember me on this PC</span>
        </label>

        <div class="auth-message" role="status" aria-live="polite" hidden>
          <span class="auth-message-text"></span>
          <button class="auth-link" type="button" data-action="resend" hidden>Resend confirmation email</button>
        </div>

        <button class="auth-submit" type="submit" data-primary>SIGN IN</button>

        <div class="auth-links">
          <button class="auth-link" type="button" data-action="forgot">Forgot password?</button>
          <button class="auth-link" type="button" data-action="back" hidden>Back to sign in</button>
        </div>
      </form>

      <div class="auth-divider" data-google-divider hidden><span>OR</span></div>
      <button class="auth-google" type="button" data-google hidden>Continue with Google</button>
      <button class="auth-guest" type="button" data-guest>PLAY AS GUEST</button>
      <p class="auth-fineprint">Guest progress stays on this PC until you create an account.</p>
    </section>
  </div>
`;

export class LoginScreen {
  private readonly options: LoginScreenOptions;
  private readonly root: HTMLDivElement;
  private readonly gamepad: MenuGamepad;

  private readonly tabsContainer: HTMLElement;
  private readonly tabs: HTMLButtonElement[];
  private readonly form: HTMLFormElement;
  private readonly usernameField: HTMLElement;
  private readonly confirmField: HTMLElement;
  private readonly passwordField: HTMLElement;
  private readonly rememberField: HTMLElement;
  private readonly usernameInput: HTMLInputElement;
  private readonly emailInput: HTMLInputElement;
  private readonly passwordInput: HTMLInputElement;
  private readonly confirmInput: HTMLInputElement;
  private readonly rememberInput: HTMLInputElement;
  private readonly submitButton: HTMLButtonElement;
  private readonly messageEl: HTMLElement;
  private readonly messageText: HTMLElement;
  private readonly resendButton: HTMLButtonElement;
  private readonly forgotButton: HTMLButtonElement;
  private readonly backButton: HTMLButtonElement;
  private readonly googleButton: HTMLButtonElement;
  private readonly googleDivider: HTMLElement;
  private readonly guestButton: HTMLButtonElement;

  private mode: Mode;
  private pending = false;
  private failedAttempts = 0;
  private cooldownUntil = 0;
  private cooldownTimer: number | null = null;
  private lastEmail = '';

  constructor(options: LoginScreenOptions) {
    this.options = options;
    this.mode = options.initialTab ?? 'signin';

    this.root = document.createElement('div');
    this.root.className = 'auth-screen auth-login';
    this.root.setAttribute('role', 'main');
    this.root.innerHTML = LOGIN_MARKUP;
    document.body.appendChild(this.root);

    this.tabsContainer = this.require<HTMLElement>('[data-tabs]');
    this.tabs = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-mode]'));
    this.form = this.require<HTMLFormElement>('.auth-form');
    this.usernameField = this.require<HTMLElement>('.auth-field[data-field="username"]');
    this.confirmField = this.require<HTMLElement>('.auth-field[data-field="confirm"]');
    this.passwordField = this.require<HTMLElement>('.auth-field[data-field="password"]');
    this.rememberField = this.require<HTMLElement>('.auth-remember');
    this.usernameInput = this.require<HTMLInputElement>('#auth-username');
    this.emailInput = this.require<HTMLInputElement>('#auth-email');
    this.passwordInput = this.require<HTMLInputElement>('#auth-password');
    this.confirmInput = this.require<HTMLInputElement>('#auth-confirm');
    this.rememberInput = this.require<HTMLInputElement>('#auth-remember');
    this.submitButton = this.require<HTMLButtonElement>('.auth-submit');
    this.messageEl = this.require<HTMLElement>('.auth-message');
    this.messageText = this.require<HTMLElement>('.auth-message-text');
    this.resendButton = this.require<HTMLButtonElement>('[data-action="resend"]');
    this.forgotButton = this.require<HTMLButtonElement>('[data-action="forgot"]');
    this.backButton = this.require<HTMLButtonElement>('[data-action="back"]');
    this.googleButton = this.require<HTMLButtonElement>('[data-google]');
    this.googleDivider = this.require<HTMLElement>('[data-google-divider]');
    this.guestButton = this.require<HTMLButtonElement>('[data-guest]');

    this.bindEvents();
    this.gamepad = new MenuGamepad(this.root);
    this.gamepad.start();
    this.applyMode();

    if (options.message) this.showMessage('success', options.message);
    if (options.error) this.showMessage('error', options.error);

    queueMicrotask(() => this.emailInput.focus());
  }

  destroy(): void {
    this.gamepad.stop();
    this.stopCooldownTimer();
    this.root.remove();
  }

  private bindEvents(): void {
    for (const tab of this.tabs) {
      tab.addEventListener('click', () => {
        if (this.pending) return;
        const mode = tab.dataset.mode;
        if (mode === 'signin' || mode === 'signup') this.setMode(mode);
      });
    }

    this.forgotButton.addEventListener('click', () => {
      if (!this.pending) this.setMode('forgot');
    });

    this.backButton.addEventListener('click', () => {
      if (!this.pending) this.setMode('signin');
    });

    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.handleSubmit();
    });

    for (const input of [
      this.usernameInput,
      this.emailInput,
      this.passwordInput,
      this.confirmInput,
    ]) {
      input.addEventListener('input', () => {
        const field = input.dataset.field;
        if (
          field === 'username' ||
          field === 'email' ||
          field === 'password' ||
          field === 'confirm'
        ) {
          this.clearFieldError(field);
        }
        this.clearMessage();
      });
    }

    this.guestButton.addEventListener('click', () => {
      if (!this.pending) this.options.onGuest();
    });

    this.googleButton.addEventListener('click', () => {
      if (!this.pending) void this.handleGoogle();
    });

    this.resendButton.addEventListener('click', () => {
      if (!this.pending) void this.handleResend();
    });
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.applyMode();
  }

  private applyMode(): void {
    const isSignIn = this.mode === 'signin';
    const isSignUp = this.mode === 'signup';
    const isForgot = this.mode === 'forgot';

    this.tabsContainer.hidden = isForgot;

    for (const tab of this.tabs) {
      const active = tab.dataset.mode === this.mode;
      tab.setAttribute('aria-selected', String(active));
      tab.classList.toggle('is-active', active);
    }

    this.usernameField.hidden = !isSignUp;
    this.confirmField.hidden = !isSignUp;
    this.passwordField.hidden = isForgot;
    this.rememberField.hidden = !isSignIn;
    this.forgotButton.hidden = !isSignIn;
    this.backButton.hidden = !isForgot;

    const showGoogle = isGoogleAuthEnabled && !isForgot;
    this.googleButton.hidden = !showGoogle;
    this.googleDivider.hidden = !showGoogle;

    this.passwordInput.autocomplete = isSignUp ? 'new-password' : 'current-password';

    this.clearFieldErrors();
    this.clearMessage();

    if (!this.pending) this.submitButton.textContent = this.submitLabel();
    this.submitButton.disabled =
      this.pending || (isSignIn && this.cooldownRemaining() > 0);

    queueMicrotask(() => {
      const target = isSignUp ? this.usernameInput : this.emailInput;
      target.focus();
    });
  }

  private async handleSubmit(): Promise<void> {
    if (this.pending) return;

    if (this.mode === 'signin' && this.cooldownRemaining() > 0) {
      this.showCooldown();
      return;
    }

    this.clearFieldErrors();
    this.clearMessage();

    if (this.mode === 'signin') await this.submitSignIn();
    else if (this.mode === 'signup') await this.submitSignUp();
    else await this.submitForgot();
  }

  private async submitSignIn(): Promise<void> {
    const { email, password, remember } = this.readValues();
    const emailError = this.validateEmail(email);
    const passwordError = password.length === 0 ? 'Enter your password.' : null;

    if (emailError) this.setFieldError('email', emailError);
    if (passwordError) this.setFieldError('password', passwordError);
    if (emailError || passwordError) {
      this.focusFirstError();
      return;
    }

    setRemember(remember);
    this.setPending(true);

    try {
      const result = await authService.signIn(email, password);
      this.failedAttempts = 0;
      this.cooldownUntil = 0;
      this.stopCooldownTimer();
      await this.options.onSignedIn(result.user);
    } catch (error) {
      this.handleAuthError(error, true);
    } finally {
      this.setPending(false);
    }
  }

  private async submitSignUp(): Promise<void> {
    const { username, email, password, confirm } = this.readValues();
    const errors: Array<[AuthField, string]> = [];

    const usernameError = this.validateUsername(username);
    if (usernameError) errors.push(['username', usernameError]);

    const emailError = this.validateEmail(email);
    if (emailError) errors.push(['email', emailError]);

    const passwordError = this.validatePassword(password);
    if (passwordError) errors.push(['password', passwordError]);

    if (password !== confirm) errors.push(['confirm', 'Passwords do not match.']);

    for (const [field, message] of errors) this.setFieldError(field, message);
    if (errors.length > 0) {
      this.focusFirstError();
      return;
    }

    setRemember(true);
    this.setPending(true);

    try {
      const result = await authService.signUp(email, password, username);

      if (result.needsEmailConfirmation) {
        this.passwordInput.value = '';
        this.confirmInput.value = '';
        this.lastEmail = email;
        this.setMode('signin');
        this.showMessage(
          'success',
          `Account created. Check ${email} to confirm it, then sign in.`,
        );
      } else {
        await this.options.onSignedIn(result.user);
      }
    } catch (error) {
      this.handleAuthError(error, false);
    } finally {
      this.setPending(false);
    }
  }

  private async submitForgot(): Promise<void> {
    const { email } = this.readValues();
    const emailError = this.validateEmail(email);

    if (emailError) {
      this.setFieldError('email', emailError);
      this.focusFirstError();
      return;
    }

    this.setPending(true);

    try {
      await authService.resetPassword(email);
      this.lastEmail = email;
      this.showMessage(
        'success',
        'If an account exists for this email, a reset link is on its way.',
      );
    } catch (error) {
      this.handleAuthError(error, false);
    } finally {
      this.setPending(false);
    }
  }

  private async handleResend(): Promise<void> {
    const email = this.lastEmail || this.emailInput.value.trim();
    const emailError = this.validateEmail(email);

    if (emailError) {
      this.setFieldError('email', emailError);
      this.focusFirstError();
      return;
    }

    this.setPending(true);

    try {
      await authService.resendConfirmation(email);
      this.showMessage('success', 'Confirmation email sent. Check your inbox.');
    } catch (error) {
      this.handleAuthError(error, false);
    } finally {
      this.setPending(false);
    }
  }

  private async handleGoogle(): Promise<void> {
    this.setPending(true);
    try {
      await authService.signInWithGoogle();
    } catch (error) {
      this.handleAuthError(error, false);
      this.setPending(false);
    }
  }

  private handleAuthError(error: unknown, countFailure: boolean): void {
    const authError =
      error instanceof AuthError
        ? error
        : new AuthError('unknown', 'Something went wrong. Please try again.');

    if (authError.field) this.setFieldError(authError.field, authError.message);
    else this.showMessage('error', authError.message);

    if (authError.code === 'email_not_confirmed') {
      this.lastEmail = this.emailInput.value.trim();
      this.showMessage('error', authError.message);
    }

    if (countFailure && authError.code === 'invalid_credentials') {
      this.registerFailure();
    }
  }

  private registerFailure(): void {
    this.failedAttempts += 1;
    if (this.failedAttempts < 3) return;

    this.cooldownUntil = Date.now() + 30_000;
    this.startCooldownTimer();
    this.showCooldown();
  }

  private startCooldownTimer(): void {
    if (this.cooldownTimer !== null) return;

    this.cooldownTimer = window.setInterval(() => {
      if (this.cooldownRemaining() <= 0) {
        this.stopCooldownTimer();
        this.failedAttempts = 0;
        this.clearMessage();
        this.setPending(this.pending);
        return;
      }
      this.showCooldown();
    }, 250);
  }

  private stopCooldownTimer(): void {
    if (this.cooldownTimer !== null) {
      window.clearInterval(this.cooldownTimer);
      this.cooldownTimer = null;
    }
  }

  private cooldownRemaining(): number {
    return Math.max(0, this.cooldownUntil - Date.now());
  }

  private showCooldown(): void {
    const seconds = Math.max(1, Math.ceil(this.cooldownRemaining() / 1000));
    this.showMessage(
      'error',
      `Too many failed attempts. Try again in ${seconds}s.`,
    );
    this.submitButton.disabled = true;
  }

  private setPending(pending: boolean): void {
    this.pending = pending;
    this.submitButton.disabled =
      pending || (this.mode === 'signin' && this.cooldownRemaining() > 0);
    this.submitButton.textContent = pending ? 'PLEASE WAIT…' : this.submitLabel();
    this.guestButton.disabled = pending;
    this.googleButton.disabled = pending;
    this.form.setAttribute('aria-busy', String(pending));
    this.root.classList.toggle('is-pending', pending);
  }

  private showMessage(kind: MessageKind, text: string): void {
    this.messageText.textContent = text;
    this.messageEl.className = `auth-message is-${kind}`;
    this.messageEl.hidden = false;
    this.messageEl.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    this.resendButton.hidden = kind !== 'error' || this.lastEmail.length === 0;
  }

  private clearMessage(): void {
    this.messageText.textContent = '';
    this.messageEl.className = 'auth-message';
    this.messageEl.hidden = true;
    this.resendButton.hidden = true;
  }

  private setFieldError(field: AuthField, message: string): void {
    const input = this.inputFor(field);
    const errorEl = this.root.querySelector<HTMLElement>(
      `[data-error-for="${field}"]`,
    );
    const fieldEl = this.root.querySelector<HTMLElement>(
      `.auth-field[data-field="${field}"]`,
    );

    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', `auth-${field}-error`);
    }
    if (errorEl) {
      errorEl.id = `auth-${field}-error`;
      errorEl.textContent = message;
    }
    fieldEl?.classList.add('has-error');
  }

  private clearFieldError(field: AuthField): void {
    const input = this.inputFor(field);
    const errorEl = this.root.querySelector<HTMLElement>(
      `[data-error-for="${field}"]`,
    );
    const fieldEl = this.root.querySelector<HTMLElement>(
      `.auth-field[data-field="${field}"]`,
    );

    input?.removeAttribute('aria-invalid');
    input?.removeAttribute('aria-describedby');
    if (errorEl) errorEl.textContent = '';
    fieldEl?.classList.remove('has-error');
  }

  private clearFieldErrors(): void {
    this.clearFieldError('username');
    this.clearFieldError('email');
    this.clearFieldError('password');
    this.clearFieldError('confirm');
  }

  private focusFirstError(): void {
    this.root.querySelector<HTMLInputElement>('.auth-field.has-error input')?.focus();
  }

  private inputFor(field: AuthField): HTMLInputElement | null {
    switch (field) {
      case 'username':
        return this.usernameInput;
      case 'email':
        return this.emailInput;
      case 'password':
        return this.passwordInput;
      case 'confirm':
        return this.confirmInput;
      default:
        return null;
    }
  }

  private readValues(): {
    username: string;
    email: string;
    password: string;
    confirm: string;
    remember: boolean;
  } {
    return {
      username: this.usernameInput.value.trim(),
      email: this.emailInput.value.trim(),
      password: this.passwordInput.value,
      confirm: this.confirmInput.value,
      remember: this.rememberInput.checked,
    };
  }

  private validateEmail(email: string): string | null {
    if (email.length === 0) return 'Enter your email.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return 'Enter a valid email address.';
    }
    return null;
  }

  private validatePassword(password: string): string | null {
    if (password.length === 0) return 'Enter a password.';
    if (password.length < 8) return 'Use at least 8 characters.';
    if (!/[A-Za-z]/.test(password)) return 'Include at least one letter.';
    if (!/\d/.test(password)) return 'Include at least one number.';
    return null;
  }

  private validateUsername(username: string): string | null {
    if (username.length === 0) return 'Choose a username.';
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
      return 'Use 3-16 letters, numbers or _.';
    }
    return null;
  }

  private submitLabel(): string {
    switch (this.mode) {
      case 'signup':
        return 'CREATE ACCOUNT';
      case 'forgot':
        return 'SEND RESET LINK';
      default:
        return 'SIGN IN';
    }
  }

  private require<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`LoginScreen markup is missing "${selector}"`);
    return element;
  }
}
