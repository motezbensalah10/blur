import type { GuestProfile } from '../auth/types';
import { MenuGamepad } from './MenuGamepad';

export interface MergePromptOptions {
  username: string;
  guest: GuestProfile;
  onUpload: () => Promise<void>;
  onSkip: () => void;
}

const MERGE_MARKUP = `
  <div class="auth-backdrop" aria-hidden="true"></div>
  <section class="auth-card merge-card">
    <div class="auth-kicker">GUEST DATA FOUND</div>
    <h1 class="reset-title">UPLOAD GUEST PROGRESS?</h1>
    <p class="reset-subtitle">
      You played as GUEST on this PC. Upload it to
      <b class="merge-username"></b>?
    </p>

    <div class="merge-summary">
      <div><span>BEST LAPS</span><b class="merge-laps">0</b></div>
      <div><span>UNLOCKED CARS</span><b class="merge-cars">0</b></div>
    </div>

    <div class="auth-message" role="status" aria-live="polite" hidden>
      <span class="auth-message-text"></span>
    </div>

    <div class="merge-actions">
      <button class="auth-submit" type="button" data-primary>UPLOAD</button>
      <button class="auth-guest" type="button" data-action="skip">NOT NOW</button>
    </div>
  </section>
`;

export class MergePrompt {
  private readonly options: MergePromptOptions;
  private readonly root: HTMLDivElement;
  private readonly gamepad: MenuGamepad;

  private readonly uploadButton: HTMLButtonElement;
  private readonly skipButton: HTMLButtonElement;
  private readonly messageEl: HTMLElement;
  private readonly messageText: HTMLElement;

  private pending = false;

  constructor(options: MergePromptOptions) {
    this.options = options;

    this.root = document.createElement('div');
    this.root.className = 'auth-screen merge-screen';
    this.root.setAttribute('role', 'main');
    this.root.innerHTML = MERGE_MARKUP;
    document.body.appendChild(this.root);

    this.uploadButton = this.require<HTMLButtonElement>('[data-primary]');
    this.skipButton = this.require<HTMLButtonElement>('[data-action="skip"]');
    this.messageEl = this.require<HTMLElement>('.auth-message');
    this.messageText = this.require<HTMLElement>('.auth-message-text');

    this.require<HTMLElement>('.merge-username').textContent = options.username;
    this.require<HTMLElement>('.merge-laps').textContent = String(
      Object.keys(options.guest.best_laps).length,
    );
    this.require<HTMLElement>('.merge-cars').textContent = String(
      options.guest.unlocked_cars.length,
    );

    this.uploadButton.addEventListener('click', () => {
      void this.handleUpload();
    });
    this.skipButton.addEventListener('click', () => {
      if (!this.pending) this.options.onSkip();
    });

    this.gamepad = new MenuGamepad(this.root);
    this.gamepad.start();
    queueMicrotask(() => this.uploadButton.focus());
  }

  destroy(): void {
    this.gamepad.stop();
    this.root.remove();
  }

  private async handleUpload(): Promise<void> {
    if (this.pending) return;

    this.pending = true;
    this.uploadButton.disabled = true;
    this.skipButton.disabled = true;
    this.uploadButton.textContent = 'UPLOADING…';

    try {
      await this.options.onUpload();
    } catch {
      this.showError('Upload failed. Your guest progress is still safe on this PC.');
      this.pending = false;
      this.uploadButton.disabled = false;
      this.skipButton.disabled = false;
      this.uploadButton.textContent = 'UPLOAD';
    }
  }

  private showError(message: string): void {
    this.messageText.textContent = message;
    this.messageEl.className = 'auth-message is-error';
    this.messageEl.hidden = false;
    this.messageEl.setAttribute('role', 'alert');
  }

  private require<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`MergePrompt markup is missing "${selector}"`);
    return element;
  }
}
