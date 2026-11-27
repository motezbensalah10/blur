// Gamepad navigation for the auth/menu screens. It only polls while a screen
// is visible, so it never competes with the car controls during a race.
// D-pad / left stick moves focus, A (or Start) activates, B goes back.

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const STICK_THRESHOLD = 0.6;

export class MenuGamepad {
  private readonly root: HTMLElement;
  private readonly onBack?: () => void;
  private timer: number | null = null;
  private previous: boolean[] = [];
  private lastStick = 0;

  constructor(root: HTMLElement, onBack?: () => void) {
    this.root = root;
    this.onBack = onBack;
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = window.setInterval(() => this.poll(), 90);
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.previous = [];
    this.lastStick = 0;
  }

  private poll(): void {
    const pad = this.getPad();
    if (!pad) return;

    const pressed = (index: number): boolean => pad.buttons[index]?.pressed ?? false;
    const wasPressed = (index: number): boolean => this.previous[index] ?? false;
    const edge = (index: number): boolean => pressed(index) && !wasPressed(index);

    if (edge(0) || edge(9)) this.activate();
    if (edge(1)) this.onBack?.();

    if (edge(13) || edge(15)) this.move(1);
    if (edge(12) || edge(14)) this.move(-1);

    const axisX = pad.axes[0] ?? 0;
    const axisY = pad.axes[1] ?? 0;
    const horizontal = Math.abs(axisX) > STICK_THRESHOLD ? Math.sign(axisX) : 0;
    const vertical = Math.abs(axisY) > STICK_THRESHOLD ? Math.sign(axisY) : 0;
    const direction = vertical !== 0 ? vertical : horizontal;

    if (direction !== this.lastStick) {
      if (direction !== 0) this.move(direction > 0 ? 1 : -1);
      this.lastStick = direction;
    }

    this.previous = Array.from(pad.buttons, (button) => button.pressed);
  }

  private move(delta: number): void {
    const items = this.focusable();
    if (items.length === 0) return;

    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let index = active ? items.indexOf(active) : -1;
    if (index === -1) index = delta > 0 ? -1 : 0;

    const next = (index + delta + items.length) % items.length;
    items[next]?.focus();
  }

  private activate(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.root.contains(active)) {
      if (
        active instanceof HTMLInputElement &&
        (active.type === 'text' || active.type === 'email' || active.type === 'password')
      ) {
        return;
      }
      active.click();
      return;
    }

    const primary = this.root.querySelector<HTMLElement>('[data-primary]');
    primary?.focus();
  }

  private focusable(): HTMLElement[] {
    return Array.from(this.root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (element) => element.getClientRects().length > 0,
    );
  }

  private getPad(): Gamepad | null {
    const pads = Array.from(navigator.getGamepads());
    return pads.find((pad): pad is Gamepad => pad !== null) ?? null;
  }
}
