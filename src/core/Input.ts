import type { ControlsConfig, KeyAction, KeyboardBindings } from '../config/types';
import { clamp } from './math';

// Normalised controls for one frame. Keyboard and gamepad are merged here so the
// car controller never needs to know which device the player is using.
export interface InputState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  nitro: boolean;
}

export class Input {
  readonly state: InputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
  };

  private readonly controls: ControlsConfig;
  private readonly keys = new Set<string>();
  private readonly boundCodes = new Set<string>();
  private pausePending = false;
  private restartPending = false;
  private gamepadPauseHeld = false;
  private gamepadIndex: number | null = null;

  constructor(controls: ControlsConfig) {
    this.controls = controls;

    const bindings: KeyboardBindings = controls.keyboard;
    for (const codes of Object.values(bindings)) {
      for (const code of codes) this.boundCodes.add(code);
    }

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
  }

  // Called once per rendered frame. The resulting state is reused by every
  // fixed physics step in that frame.
  update(): void {
    const keyboardSteer =
      (this.isDown('steerLeft') ? -1 : 0) + (this.isDown('steerRight') ? 1 : 0);

    let throttle = this.isDown('throttle') ? 1 : 0;
    let brake = this.isDown('brake') ? 1 : 0;
    let steer = keyboardSteer;
    let handbrake = this.isDown('handbrake');
    let nitro = this.isDown('nitro');

    const pad = this.getActiveGamepad();
    if (pad) {
      const padBindings = this.controls.gamepad;
      const rawAxis = pad.axes[padBindings.steerAxis] ?? 0;
      const stick = this.applyDeadzone(rawAxis, padBindings.deadzone);
      steer = clamp(steer + stick, -1, 1);

      const throttleButton = pad.buttons[padBindings.throttleButton];
      const brakeButton = pad.buttons[padBindings.brakeButton];
      throttle = Math.max(throttle, throttleButton?.value ?? 0);
      brake = Math.max(brake, brakeButton?.value ?? 0);

      handbrake = handbrake || (pad.buttons[padBindings.handbrakeButton]?.pressed ?? false);
      nitro = nitro || (pad.buttons[padBindings.nitroButton]?.pressed ?? false);

      const pauseHeld = pad.buttons[padBindings.pauseButton]?.pressed ?? false;
      if (pauseHeld && !this.gamepadPauseHeld) this.pausePending = true;
      this.gamepadPauseHeld = pauseHeld;
    } else {
      this.gamepadPauseHeld = false;
    }

    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.steer = steer;
    this.state.handbrake = handbrake;
    this.state.nitro = nitro;
  }

  // Edge-triggered: returns true once per pause press.
  consumePauseToggle(): boolean {
    const pending = this.pausePending;
    this.pausePending = false;
    return pending;
  }

  // Edge-triggered: returns true once per restart press.
  consumeRestart(): boolean {
    const pending = this.restartPending;
    this.restartPending = false;
    return pending;
  }

  private isDown(action: KeyAction): boolean {
    return this.controls.keyboard[action].some((code) => this.keys.has(code));
  }

  private applyDeadzone(value: number, deadzone: number): number {
    if (Math.abs(value) < deadzone) return 0;
    const sign = Math.sign(value);
    return sign * ((Math.abs(value) - deadzone) / (1 - deadzone));
  }

  private getActiveGamepad(): Gamepad | null {
    const pads = Array.from(navigator.getGamepads());
    if (this.gamepadIndex !== null) {
      const selected = pads[this.gamepadIndex];
      if (selected) return selected;
    }
    const fallback = pads.find((pad) => pad !== null);
    return fallback ?? null;
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.boundCodes.has(event.code)) event.preventDefault();

    if (!event.repeat && this.controls.keyboard.pause.includes(event.code)) {
      this.pausePending = true;
    }
    if (!event.repeat && this.controls.keyboard.restart.includes(event.code)) {
      this.restartPending = true;
    }
    this.keys.add(event.code);
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.gamepadPauseHeld = false;
  };

  private handleGamepadConnected = (event: GamepadEvent): void => {
    this.gamepadIndex = event.gamepad.index;
    console.info(`[TazBlur] Gamepad connected: ${event.gamepad.id}`);
  };

  private handleGamepadDisconnected = (event: GamepadEvent): void => {
    if (this.gamepadIndex === event.gamepad.index) this.gamepadIndex = null;
    console.info(`[TazBlur] Gamepad disconnected: ${event.gamepad.id}`);
  };
}
