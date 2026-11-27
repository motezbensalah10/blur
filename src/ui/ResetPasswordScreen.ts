import * as authService from '../auth/authService';
import { AuthError } from '../auth/errors';
import { MenuGamepad } from './MenuGamepad';

export interface ResetPasswordScreenOptions {
  onDone: (message: string) => void | Promise<void>;
  onCancel: () => void | Promise<void>;
}

const RESET_MARKUP = `
  <div class="auth-backdrop" aria-hidden="true"></div>
  <section class="auth-card reset-card">
    <div class="auth-kicker">ACCOUNT RECOVERY</div>
    <h1 class="reset-title">SET NEW PASSWORD</h1>
    <p class="reset-subtitle">Choose a new password for your TazBlur account.</p>

    <form class="auth-form" novalidate>
      <div class="auth-field" data-field="password">
        <label for="reset-password">NEW PASSWORD</label>
        <input id="reset-password" data-field="password" name="password" type="password" autocomplete="new-password" />
        <p class="field-error" data-error-for="password" role="alert"></p>
      </div>

      <div class="auth-field" data-field="confirm">
        <label for="reset-confirm">CONFIRM PASSWORD</label>
        <input id="reset-confirm" data-field="confirm" name="confirm" type="password" autocomplete="new-password" />
        <p class="field-error" data-error-for="confirm" role="alert"></p>
      </div>

      <div class="auth-message" role="status" aria-live="polite" hidden>
        <span class="auth-message-text"></span>
      </div>

      <button class="auth-submit" type="submit" data-primary>UPDATE PASSWORD</button>
      <div class="auth-links">
        <button class="auth-link" type="button" data-action="cancel">Cancel and sign in</button>
      </div>
    </form>
  </section>
`;

export class ResetPasswordScreen {
  private readonly options: ResetPasswordScreenOptions;
  private readonly root: HTMLDivElement;
  private readonly gamepad: MenuGamepad;

  private readonly form: HTMLFormElement;
  private readonly passwordInput: HTMLInputElement;
  private readonly confirmInput: HTMLInputElement;
  private readonly submitButton: HTMLButtonElement;
  private readonly cancelButton: HTMLButtonElement;
  private readonly messageEl: HTMLElement;
  private readonly messageText: HTMLElement;

  private pending = false;

  constructor(options: ResetPasswordScreenOptions) {
    this.options = options;

    this.root = document.createElement('div');
    this.root.className = 'auth-screen reset-screen';
    this.root.setAttribute('role', 'main');
    this.root.innerHTML = RESET_MARKUP;
    document.body.appendChild(this.root);

    this.form = this.require<HTMLFormElement>('.auth-form');
    this.passwordInput = this.require<HTMLInputElement>('#reset-password');
    this.confirmInput = this.require<HTMLInputElement>('#reset-confirm');
    this.submitButton = this.require<HTMLButtonElement>('.auth-submit');
    this.cancelButton = this.require<HTMLButtonElement>('[data-action="cancel"]');
    this.messageEl = this.require<HTMLElement>('.auth-message');
    this.messageText = this.require<HTMLElement>('.auth-message-text');

    this.bindEvents();
    this.gamepad = new MenuGamepad(this.root);
    this.gamepad.start();
    queueMicrotask(() => this.passwordInput.focus());
  }

  destroy(): void {
    this.gamepad.stop();
    this.root.remove();
  }

  private bindEvents(): void {
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.handleSubmit();
    });

    this.cancelButton.addEventListener('click', () => {
      if (!this.pending) void this.options.onCancel();
    });

    for (const input of [this.passwordInput, this.confirmInput]) {
      input.addEventListener('input', () => {
        const field = input.dataset.field;
        if (field === 'password' || field === 'confirm') {
          this.clearFieldError(field);
        }
        this.clearMessage();
      });
    }
  }

  private async handleSubmit(): Promise<void> {
    if (this.pending) return;

    this.clearFieldErrors();
    this.clearMessage();

    const password = this.passwordInput.value;
    const confirm = this.confirmInput.value;
    const passwordError = this.validatePassword(password);
    const confirmError = password !== confirm ? 'Passwords do not match.' : null;

    if (passwordError) this.setFieldError('password', passwordError);
    if (confirmError) this.setFieldError('confirm', confirmError);
    if (passwordError || confirmError) {
      this.root.querySelector<HTMLInputElement>('.auth-field.has-error input')?.focus();
      return;
    }

    this.setPending(true);

    try {
      await authService.updatePassword(password);
      this.showMessage('success', 'Password updated.');
      await this.options.onDone('Password updated. Sign in with your new password.');
    } catch (error) {
      const authError =
        error instanceof AuthError
          ? error
          : new AuthError('unknown', 'Could not update the password. Please try again.');
      this.showMessage(
        'error',
        authError.code === 'unknown'
          ? 'This reset link may have expired. Request a new one from the sign-in screen.'
          : authError.message,
      );
    } finally {
      this.setPending(false);
    }
  }

  private setPending(pending: boolean): void {
    this.pending = pending;
    this.submitButton.disabled = pending;
    this.submitButton.textContent = pending ? 'PLEASE WAIT…' : 'UPDATE PASSWORD';
    this.cancelButton.disabled = pending;
    this.form.setAttribute('aria-busy', String(pending));
  }

  private showMessage(kind: 'error' | 'success', text: string): void {
    this.messageText.textContent = text;
    this.messageEl.className = `auth-message is-${kind}`;
    this.messageEl.hidden = false;
    this.messageEl.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  }

  private clearMessage(): void {
    this.messageText.textContent = '';
    this.messageEl.className = 'auth-message';
    this.messageEl.hidden = true;
  }

  private setFieldError(field: 'password' | 'confirm', message: string): void {
    const input = field === 'password' ? this.passwordInput : this.confirmInput;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', `reset-${field}-error`);

    const errorEl = this.root.querySelector<HTMLElement>(
      `[data-error-for="${field}"]`,
    );
    if (errorEl) {
      errorEl.id = `reset-${field}-error`;
      errorEl.textContent = message;
    }

    this.root
      .querySelector<HTMLElement>(`.auth-field[data-field="${field}"]`)
      ?.classList.add('has-error');
  }

  private clearFieldError(field: 'password' | 'confirm'): void {
    const input = field === 'password' ? this.passwordInput : this.confirmInput;
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');

    const errorEl = this.root.querySelector<HTMLElement>(
      `[data-error-for="${field}"]`,
    );
    if (errorEl) errorEl.textContent = '';

    this.root
      .querySelector<HTMLElement>(`.auth-field[data-field="${field}"]`)
      ?.classList.remove('has-error');
  }

  private clearFieldErrors(): void {
    this.clearFieldError('password');
    this.clearFieldError('confirm');
  }

  private validatePassword(password: string): string | null {
    if (password.length === 0) return 'Enter a new password.';
    if (password.length < 8) return 'Use at least 8 characters.';
    if (!/[A-Za-z]/.test(password)) return 'Include at least one letter.';
    if (!/\d/.test(password)) return 'Include at least one number.';
    return null;
  }

  private require<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`ResetPasswordScreen markup is missing "${selector}"`);
    return element;
  }
}
