import { isAccountsEnabled } from '../auth/apiClient';
import * as authService from '../auth/authService';
import { clearResetToken } from '../auth/authStorage';
import { getErrorMessage } from '../auth/errors';
import * as guestStore from '../auth/guestStore';
import * as profileService from '../auth/profileService';
import type { AuthUser, GuestProfile, Profile, Session } from '../auth/types';
import type { GameSettings, QualityLevel } from '../config/types';
import type { Game } from '../core/Game';
import { LoginScreen } from '../ui/LoginScreen';
import { MainMenu } from '../ui/MainMenu';
import { MergePrompt } from '../ui/MergePrompt';
import { ResetPasswordScreen } from '../ui/ResetPasswordScreen';

type Screen = 'boot' | 'login' | 'menu' | 'reset' | 'merge' | 'game';

interface AuthUrlInfo {
  error?: string;
  confirmed: boolean;
  resetToken?: string;
}

export class App {
  private readonly container: HTMLElement;

  private screen: Screen = 'boot';
  private login: LoginScreen | null = null;
  private menu: MainMenu | null = null;
  private reset: ResetPasswordScreen | null = null;
  private merge: MergePrompt | null = null;

  private currentUser: AuthUser | null = null;
  private profile: Profile | null = null;
  private guest: GuestProfile | null = null;
  private settings: GameSettings = profileService.resolveSettings(undefined);
  private username = '';
  private isGuest = false;
  private enteringUserId: string | null = null;
  private signingOut = false;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  async init(): Promise<void> {
    const urlInfo = readAuthUrl();

    if (!isAccountsEnabled) {
      console.info('[TazBlur] Online accounts are disabled; starting in local guest mode.');
      this.enterGuest();
      cleanAuthUrl();
      return;
    }

    if (urlInfo.resetToken) authService.storeResetToken(urlInfo.resetToken);

    let session: Session | null = null;
    let sessionError: string | undefined;

    try {
      session = await authService.getSession();
    } catch (error) {
      console.warn('[TazBlur] Could not restore session:', error);
      sessionError = 'Could not check your session. Check your connection and try again.';
    }

    if (urlInfo.error) {
      this.showLogin(undefined, urlInfo.error);
    } else if (urlInfo.confirmed) {
      this.showLogin('Email confirmed. Sign in to continue.');
    } else if (urlInfo.resetToken) {
      this.showResetPassword();
    } else if (session?.user) {
      await this.enterSignedIn(session.user, guestStore.isGuestActive());
    } else if (guestStore.isGuestActive()) {
      this.enterGuest();
    } else {
      this.showLogin(undefined, sessionError);
    }

    cleanAuthUrl();
  }

  dispose(): void {
    this.destroyScreens();
  }

  private async enterSignedIn(user: AuthUser, promptMerge: boolean): Promise<void> {
    if (this.enteringUserId === user.id) return;
    if (
      this.currentUser?.id === user.id &&
      (this.screen === 'menu' || this.screen === 'game')
    ) {
      return;
    }

    this.enteringUserId = user.id;

    try {
      this.currentUser = user;
      this.isGuest = false;
      this.guest = guestStore.loadGuestProfile();
      guestStore.setGuestActive(false);

      await profileService.flushPendingSaves(user.id);
      const profile = await profileService.loadProfile(user);

      this.profile = profile;
      this.username = profile.username;
      this.settings = profileService.resolveSettings(profile.settings);

      if (
        promptMerge &&
        this.guest &&
        guestStore.hasGuestProgress()
      ) {
        this.showMergePrompt(profile, this.guest);
        return;
      }

      this.showMainMenu();
    } catch (error) {
      console.error('[TazBlur] Could not load account:', error);
      this.currentUser = null;
      this.profile = null;
      this.showLogin(
        undefined,
        getErrorMessage(error) || 'Could not load your account. Please try again.',
      );
    } finally {
      this.enteringUserId = null;
    }
  }

  private enterGuest(): void {
    const guest = guestStore.ensureGuestProfile();

    this.guest = guest;
    this.profile = null;
    this.currentUser = null;
    this.isGuest = true;
    this.username = guest.username;
    this.settings = profileService.resolveSettings(guest.settings);

    this.showMainMenu();
  }

  private showLogin(
    message?: string,
    error?: string,
    initialTab: 'signin' | 'signup' = 'signin',
  ): void {
    this.destroyScreens();
    this.screen = 'login';

    this.login = new LoginScreen({
      initialTab,
      message,
      error,
      onSignedIn: (user) => this.enterSignedIn(user, true),
      onGuest: () => this.enterGuest(),
    });
  }

  private showMainMenu(message?: string): void {
    this.destroyScreens();
    this.screen = 'menu';

    this.menu = new MainMenu({
      username: this.username,
      isGuest: this.isGuest,
      settings: this.settings,
      message,
      onPlay: () => {
        void this.startGame();
      },
      onSignOut: () => {
        void this.signOut();
      },
      onCreateAccount: this.isGuest
        ? () => this.showLogin(undefined, undefined, 'signup')
        : undefined,
      onSettingsChange: (quality) => this.updateQuality(quality),
    });
  }

  private showResetPassword(): void {
    this.destroyScreens();
    this.screen = 'reset';

    this.reset = new ResetPasswordScreen({
      onDone: async (message) => {
        await this.finishRecovery();
        this.showLogin(message);
      },
      onCancel: async () => {
        await this.finishRecovery();
        this.showLogin();
      },
    });
  }

  private showMergePrompt(profile: Profile, guest: GuestProfile): void {
    this.destroyScreens();
    this.screen = 'merge';

    this.merge = new MergePrompt({
      username: profile.username,
      guest,
      onUpload: async () => {
        const patch = profileService.mergeGuestIntoProfile(profile, guest);
        const result = await profileService.saveProfile(profile.id, patch);

        this.profile = result.profile;
        this.settings = profileService.resolveSettings(result.profile.settings);
        guestStore.clearGuestProfile();

        this.showMainMenu(
          result.synced
            ? 'Guest progress uploaded.'
            : 'Guest progress saved on this PC and will sync when online.',
        );
      },
      onSkip: () => {
        guestStore.setGuestActive(false);
        this.showMainMenu();
      },
    });
  }

  private async finishRecovery(): Promise<void> {
    try {
      await authService.signOut();
    } catch (error) {
      console.warn('[TazBlur] Could not close recovery session:', error);
    }

    clearResetToken();
    this.currentUser = null;
    this.profile = null;
    this.isGuest = false;
  }

  private async startGame(): Promise<void> {
    if (this.screen === 'game') return;

    this.screen = 'game';
    this.menu?.setBusy('LOADING…');
    this.container.replaceChildren();

    try {
      const { Game } = await import('../core/Game');
      const game: Game = new Game(this.container, this.settings, {
        username: this.username,
        onSignOut: () => {
          void this.signOutFromGame();
        },
        onLapComplete: (info) => {
          void this.recordBestLap(info.trackId, info.lapSeconds);
        },
      });

      await game.init();
      this.menu?.destroy();
      this.menu = null;
    } catch (error) {
      console.error('[TazBlur] Could not start the race:', error);
      this.container.replaceChildren();
      this.showMainMenu('Could not start the race. Please try again.');
    }
  }

  private async recordBestLap(
    trackId: string,
    lapSeconds: number,
  ): Promise<void> {
    if (!Number.isFinite(lapSeconds) || lapSeconds <= 0) return;

    if (this.isGuest) {
      this.guest = guestStore.saveGuestProfile({
        best_laps: { [trackId]: lapSeconds },
      });
      return;
    }

    const profile = this.profile;
    if (!profile) return;

    try {
      const result = await profileService.saveProfile(profile.id, {
        best_laps: { [trackId]: lapSeconds },
      });

      if (this.profile?.id === profile.id) this.profile = result.profile;
    } catch (error) {
      console.warn('[TazBlur] Could not save best lap:', error);
    }
  }

  private async updateQuality(
    quality: QualityLevel,
  ): Promise<{ synced: boolean }> {
    const next = structuredClone(this.settings);
    next.graphics.quality = quality;
    this.settings = next;

    if (this.isGuest) {
      this.guest = guestStore.saveGuestProfile({ settings: next });
      return { synced: true };
    }

    const profile = this.profile;
    if (!profile) return { synced: false };

    const result = await profileService.saveProfile(profile.id, {
      settings: next,
    });

    if (this.profile?.id === profile.id) {
      this.profile = result.profile;
      this.settings = profileService.resolveSettings(result.profile.settings);
    }

    return { synced: result.synced };
  }

  private async signOut(): Promise<void> {
    if (this.signingOut) return;
    this.signingOut = true;

    try {
      if (this.isGuest) {
        guestStore.setGuestActive(false);
      } else if (this.currentUser) {
        await authService.signOut();
      }
    } catch (error) {
      console.warn('[TazBlur] Sign-out warning:', error);
    } finally {
      this.signingOut = false;
      this.currentUser = null;
      this.profile = null;
      this.isGuest = false;
      this.showLogin('Signed out.');
    }
  }

  private async signOutFromGame(): Promise<void> {
    if (this.signingOut) return;
    this.signingOut = true;

    try {
      if (this.isGuest) {
        guestStore.setGuestActive(false);
      } else if (this.currentUser) {
        await authService.signOut();
      }
    } catch (error) {
      console.warn('[TazBlur] Sign-out warning:', error);
    } finally {
      window.location.reload();
    }
  }

  private destroyScreens(): void {
    this.login?.destroy();
    this.login = null;
    this.menu?.destroy();
    this.menu = null;
    this.reset?.destroy();
    this.reset = null;
    this.merge?.destroy();
    this.merge = null;
  }
}

function readAuthUrl(): AuthUrlInfo {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const query = new URLSearchParams(window.location.search);

  const read = (key: string): string | null => hash.get(key) ?? query.get(key);

  const description = read('error_description');
  const code = read('error');
  const error = description && description.length > 0 ? description : code;
  const token = read('token') ?? read('access_token');

  return {
    error: error && error.length > 0 ? error : undefined,
    confirmed: read('confirmed') === '1',
    resetToken: token && token.length > 0 ? token : undefined,
  };
}

function cleanAuthUrl(): void {
  if (!window.location.search && !window.location.hash) return;
  window.history.replaceState(null, '', window.location.pathname);
}
