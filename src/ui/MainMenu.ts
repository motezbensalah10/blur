import type { GameSettings, QualityLevel } from '../config/types';
import { MenuGamepad } from './MenuGamepad';

export interface MainMenuOptions {
  username: string;
  isGuest: boolean;
  settings: GameSettings;
  message?: string;
  onPlay: () => void;
  onSignOut: () => void;
  onCreateAccount?: () => void;
  onSettingsChange: (quality: QualityLevel) => Promise<{ synced: boolean }>;
}

const MENU_MARKUP = `
  <div class="auth-backdrop" aria-hidden="true"></div>
  <div class="menu-layout">
    <section class="menu-brand">
      <div class="auth-kicker">NEON DOCKS // GARAGE</div>
      <h1 class="auth-title">TAZ<span>BLUR</span></h1>
      <div class="menu-player">
        <span>PLAYER</span>
        <b class="menu-username">PLAYER</b>
        <em class="menu-guest-tag" hidden>GUEST</em>
      </div>
      <p class="menu-message" role="status" hidden></p>
    </section>

    <section class="menu-card">
      <button class="menu-button menu-play" type="button" data-primary>PLAY</button>
      <button class="menu-button" type="button" data-action="settings">SETTINGS</button>
      <button class="menu-button" type="button" data-action="create" hidden>CREATE ACCOUNT</button>
      <button class="menu-button menu-signout" type="button" data-action="signout">SIGN OUT</button>

      <div class="menu-settings" hidden>
        <label for="menu-quality">GRAPHICS QUALITY</label>
        <select id="menu-quality" name="quality">
          <option value="low">LOW</option>
          <option value="medium">MEDIUM</option>
          <option value="high">HIGH</option>
        </select>
        <p class="menu-save-status" role="status"></p>
      </div>

      <p class="menu-hint">Gamepad: D-pad to move, A to select. Esc / Start pauses the race.</p>
    </section>
  </div>
`;

export class MainMenu {
  private readonly options: MainMenuOptions;
  private readonly root: HTMLDivElement;
  private readonly gamepad: MenuGamepad;

  private readonly playButton: HTMLButtonElement;
  private readonly settingsButton: HTMLButtonElement;
  private readonly createButton: HTMLButtonElement;
  private readonly signOutButton: HTMLButtonElement;
  private readonly settingsPanel: HTMLElement;
  private readonly qualitySelect: HTMLSelectElement;
  private readonly statusEl: HTMLElement;
  private readonly messageEl: HTMLElement;
  private readonly usernameEl: HTMLElement;
  private readonly guestTag: HTMLElement;

  constructor(options: MainMenuOptions) {
    this.options = options;

    this.root = document.createElement('div');
    this.root.className = 'auth-screen menu-screen';
    this.root.setAttribute('role', 'main');
    this.root.innerHTML = MENU_MARKUP;
    document.body.appendChild(this.root);

    this.playButton = this.require<HTMLButtonElement>('[data-primary]');
    this.settingsButton = this.require<HTMLButtonElement>('[data-action="settings"]');
    this.createButton = this.require<HTMLButtonElement>('[data-action="create"]');
    this.signOutButton = this.require<HTMLButtonElement>('[data-action="signout"]');
    this.settingsPanel = this.require<HTMLElement>('.menu-settings');
    this.qualitySelect = this.require<HTMLSelectElement>('#menu-quality');
    this.statusEl = this.require<HTMLElement>('.menu-save-status');
    this.messageEl = this.require<HTMLElement>('.menu-message');
    this.usernameEl = this.require<HTMLElement>('.menu-username');
    this.guestTag = this.require<HTMLElement>('.menu-guest-tag');

    this.usernameEl.textContent = options.username;
    this.guestTag.hidden = !options.isGuest;
    this.createButton.hidden = !options.isGuest || options.onCreateAccount === undefined;
    this.qualitySelect.value = options.settings.graphics.quality;

    if (options.message) {
      this.messageEl.textContent = options.message;
      this.messageEl.hidden = false;
    }

    this.bindEvents();
    this.gamepad = new MenuGamepad(this.root);
    this.gamepad.start();
    queueMicrotask(() => this.playButton.focus());
  }

  destroy(): void {
    this.gamepad.stop();
    this.root.remove();
  }

  setBusy(label: string): void {
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('button')) {
      button.disabled = true;
    }
    this.qualitySelect.disabled = true;
    this.playButton.textContent = label;
  }

  private bindEvents(): void {
    this.playButton.addEventListener('click', () => {
      this.playButton.disabled = true;
      this.options.onPlay();
    });

    this.settingsButton.addEventListener('click', () => {
      this.settingsPanel.hidden = !this.settingsPanel.hidden;
      if (!this.settingsPanel.hidden) {
        queueMicrotask(() => this.qualitySelect.focus());
      }
    });

    this.qualitySelect.addEventListener('change', () => {
      void this.saveQuality();
    });

    this.createButton.addEventListener('click', () => {
      this.options.onCreateAccount?.();
    });

    this.signOutButton.addEventListener('click', () => {
      this.options.onSignOut();
    });
  }

  private async saveQuality(): Promise<void> {
    const value = this.qualitySelect.value;
    if (value !== 'low' && value !== 'medium' && value !== 'high') return;

    this.qualitySelect.disabled = true;
    this.statusEl.textContent = 'SAVING…';

    try {
      const result = await this.options.onSettingsChange(value);
      this.statusEl.textContent = result.synced ? 'SAVED' : 'OFFLINE — WILL RETRY';
    } catch {
      this.statusEl.textContent = 'COULD NOT SAVE';
    } finally {
      this.qualitySelect.disabled = false;
    }
  }

  private require<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`MainMenu markup is missing "${selector}"`);
    return element;
  }
}
