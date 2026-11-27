import type { RaceState } from '../core/RaceManager';
import type { TrackPath } from '../track/TrackPath';
import { Minimap } from './Minimap';

export interface HUDOptions {
  username?: string;
  onSignOut?: () => void;
}

const GATE_SEGMENTS = 12;

export class HUD {
  private readonly root: HTMLDivElement;
  private readonly speedValue: HTMLDivElement;
  private readonly nitroFill: HTMLDivElement;
  private readonly nitroPct: HTMLSpanElement;
  private readonly boostPanel: HTMLDivElement;
  private readonly speedVignette: HTMLDivElement;
  private readonly fpsValue: HTMLDivElement;
  private readonly pauseOverlay: HTMLDivElement;
  private readonly pausePlayer: HTMLDivElement;
  private readonly pauseUsername: HTMLElement;
  private readonly pauseSignOut: HTMLButtonElement;

  private readonly lapValue: HTMLDivElement;
  private readonly lapTotal: HTMLSpanElement;
  private readonly positionValue: HTMLDivElement;
  private readonly positionTotal: HTMLSpanElement;
  private readonly positionDots: HTMLDivElement;
  private readonly nextValue: HTMLDivElement;
  private readonly gateSegments: HTMLDivElement;
  private readonly lapTimer: HTMLDivElement;
  private readonly raceTime: HTMLDivElement;
  private readonly bestLap: HTMLDivElement;
  private readonly countdown: HTMLDivElement;
  private readonly wrongWay: HTMLDivElement;
  private readonly offTrack: HTMLDivElement;
  private readonly finishOverlay: HTMLDivElement;
  private readonly finishTotal: HTMLSpanElement;
  private readonly finishBest: HTMLSpanElement;
  private readonly minimap: Minimap;

  private readonly gateBars: HTMLSpanElement[] = [];
  private dots: HTMLSpanElement[] = [];

  private totalCheckpoints = 0;
  private lastSpeed = -1;
  private lastNitro = -1;
  private lastFps = -1;
  private lastPaused = false;
  private lastLap = -1;
  private lastLapTotal = '';
  private lastPosition = -1;
  private lastTotalRacers = -1;
  private lastNext = '';
  private lastGateActive = -1;
  private lastLapTimer = '';
  private lastRaceTime = '';
  private lastBest = '';
  private lastCountdown = '';
  private lastWrongWay = false;
  private lastOffTrack = false;
  private lastFinished = false;
  private lastTarget = -2;
  private lastBoosting = false;

  constructor(container: HTMLElement, options: HUDOptions = {}) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="speed-vignette"></div>

      <div class="hud-top">
        <div class="hud-left">
          <div class="position-panel">
            <div class="panel-kicker">POSITION</div>
            <div class="position-row">
              <span class="position-value">1</span>
              <span class="position-total">/ 8</span>
            </div>
            <div class="position-dots" aria-hidden="true"></div>
          </div>
          <div class="next-panel">
            <span class="next-kicker">NEXT AT</span>
            <span class="next-value">LEADER</span>
          </div>
          <div class="timer-panel">
            <div class="race-timer">0:00.000</div>
            <div class="timer-row"><span>LAP</span><b class="lap-timer">0:00.000</b></div>
            <div class="timer-row"><span>BEST</span><b class="best-lap">--:--.---</b></div>
          </div>
        </div>

        <div class="hud-right">
          <div class="lap-panel">
            <span class="lap-kicker">LAPS</span>
            <span class="race-lap">1</span>
            <span class="lap-total">/ 3</span>
          </div>
          <div class="minimap"></div>
          <div class="speed-panel">
            <span class="speed-value">0</span>
            <span class="speed-unit">KM/H</span>
          </div>
          <div class="boost-panel">
            <div class="boost-head">
              <span class="boost-icon" aria-hidden="true"></span>
              <span>BOOST</span>
              <span class="nitro-pct">100</span>
            </div>
            <div class="nitro-track"><div class="nitro-fill"></div></div>
          </div>
        </div>
      </div>

      <div class="gate-strip">
        <div class="gate-label">CHECKPOINT</div>
        <div class="gate-segments"></div>
      </div>

      <div class="warning-stack">
        <div class="warning warning-wrong" hidden>WRONG WAY</div>
        <div class="warning warning-off" hidden>OFF TRACK</div>
      </div>

      <div class="countdown" hidden></div>

      <div class="hud-help">
        <span>W/↑</span> throttle · <span>S/↓</span> brake · <span>A/D</span> steer ·
        <span>Space</span> handbrake · <span>Shift</span> boost ·
        <span>R</span> restart · <span>Esc</span> pause
      </div>

      <div class="hud-fps">-- FPS</div>

      <div class="finish-overlay" hidden>
        <div class="finish-card">
          <div class="finish-title">FINISH</div>
          <div class="finish-row">TOTAL <span class="finish-total">--:--.---</span></div>
          <div class="finish-row">BEST LAP <span class="finish-best">--:--.---</span></div>
          <div class="finish-hint">Press R to race again</div>
        </div>
      </div>

      <div class="pause-overlay" hidden>
        <div class="pause-card">
          <div class="pause-title">PAUSED</div>
          <div class="pause-player" hidden>
            <span>PLAYER</span>
            <b class="pause-username"></b>
          </div>
          <div class="pause-hint">Press Esc to resume · R to restart</div>
          <button class="pause-signout" type="button" hidden>SIGN OUT</button>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.speedValue = this.requireElement('.speed-value');
    this.nitroFill = this.requireElement('.nitro-fill');
    this.nitroPct = this.requireElement('.nitro-pct');
    this.boostPanel = this.requireElement('.boost-panel');
    this.speedVignette = this.requireElement('.speed-vignette');
    this.fpsValue = this.requireElement('.hud-fps');
    this.pauseOverlay = this.requireElement('.pause-overlay');
    this.pausePlayer = this.requireElement('.pause-player');
    this.pauseUsername = this.requireElement('.pause-username');
    this.pauseSignOut = this.requireElement('.pause-signout');

    if (options.username) {
      this.pauseUsername.textContent = options.username;
      this.pausePlayer.hidden = false;
    }

    const onSignOut = options.onSignOut;
    if (onSignOut) {
      this.pauseSignOut.hidden = false;
      this.pauseSignOut.addEventListener('click', () => {
        this.pauseSignOut.disabled = true;
        this.pauseSignOut.textContent = 'SIGNING OUT…';
        onSignOut();
      });
    }

    this.lapValue = this.requireElement('.race-lap');
    this.lapTotal = this.requireElement('.lap-total');
    this.positionValue = this.requireElement('.position-value');
    this.positionTotal = this.requireElement('.position-total');
    this.positionDots = this.requireElement('.position-dots');
    this.nextValue = this.requireElement('.next-value');
    this.gateSegments = this.requireElement('.gate-segments');
    this.lapTimer = this.requireElement('.lap-timer');
    this.raceTime = this.requireElement('.race-timer');
    this.bestLap = this.requireElement('.best-lap');
    this.countdown = this.requireElement('.countdown');
    this.wrongWay = this.requireElement('.warning-wrong');
    this.offTrack = this.requireElement('.warning-off');
    this.finishOverlay = this.requireElement('.finish-overlay');
    this.finishTotal = this.requireElement('.finish-total');
    this.finishBest = this.requireElement('.finish-best');

    for (let i = 0; i < GATE_SEGMENTS; i += 1) {
      const segment = document.createElement('span');
      this.gateSegments.appendChild(segment);
      this.gateBars.push(segment);
    }

    this.minimap = new Minimap(this.requireElement('.minimap'));
  }

  setTrack(path: TrackPath): void {
    this.totalCheckpoints = path.checkpoints.length;
    this.minimap.setPath(path);
  }

  update(
    speedKmh: number,
    nitroAmount: number,
    fps: number,
    nitroActive = false,
  ): void {
    const speed = Math.round(speedKmh);
    if (speed !== this.lastSpeed) {
      this.lastSpeed = speed;
      this.speedValue.textContent = String(speed);

      const ratio = Math.min(1, Math.max(0, (speed - 55) / 165));
      this.speedVignette.style.opacity = (ratio * 0.7).toFixed(2);
    }

    const nitroPercent = Math.round(nitroAmount * 100);
    if (nitroPercent !== this.lastNitro) {
      this.lastNitro = nitroPercent;
      this.nitroFill.style.width = `${nitroPercent}%`;
      this.nitroPct.textContent = String(nitroPercent);
    }

    if (nitroActive !== this.lastBoosting) {
      this.lastBoosting = nitroActive;
      this.boostPanel.classList.toggle('is-boosting', nitroActive);
    }

    const roundedFps = Math.round(fps);
    if (roundedFps !== this.lastFps) {
      this.lastFps = roundedFps;
      this.fpsValue.textContent = `${roundedFps} FPS`;
    }
  }

  updateRace(race: RaceState): void {
    if (race.lap !== this.lastLap) {
      this.lastLap = race.lap;
      this.lapValue.textContent = String(race.lap);
    }

    const lapTotal = `/ ${race.totalLaps}`;
    if (lapTotal !== this.lastLapTotal) {
      this.lastLapTotal = lapTotal;
      this.lapTotal.textContent = lapTotal;
    }

    if (race.totalRacers !== this.lastTotalRacers) {
      this.lastTotalRacers = race.totalRacers;
      this.buildPositionDots(race.totalRacers);
      this.positionTotal.textContent = `/ ${race.totalRacers}`;
    }

    if (race.position !== this.lastPosition) {
      this.lastPosition = race.position;
      this.positionValue.textContent = String(race.position);
      this.dots.forEach((dot, index) => {
        dot.classList.toggle('is-player', index === race.position - 1);
      });
    }

    const nextPosition = race.position - 1;
    const next = nextPosition >= 1 ? ordinal(nextPosition) : 'LEADER';
    if (next !== this.lastNext) {
      this.lastNext = next;
      this.nextValue.textContent = next;
      this.nextValue.classList.toggle('is-leader', nextPosition < 1);
    }

    const total = Math.max(this.totalCheckpoints, 1);
    const active = Math.round(
      (Math.min(race.nextCheckpoint, total) / total) * GATE_SEGMENTS,
    );
    if (active !== this.lastGateActive) {
      this.lastGateActive = active;
      this.gateBars.forEach((bar, index) => {
        bar.classList.toggle('on', index < active);
      });
    }

    const lapTimer = formatTime(race.lapTime);
    if (lapTimer !== this.lastLapTimer) {
      this.lastLapTimer = lapTimer;
      this.lapTimer.textContent = lapTimer;
    }

    const raceTime = formatTime(race.raceTime);
    if (raceTime !== this.lastRaceTime) {
      this.lastRaceTime = raceTime;
      this.raceTime.textContent = raceTime;
    }

    const best = formatTime(race.bestLap);
    if (best !== this.lastBest) {
      this.lastBest = best;
      this.bestLap.textContent = best;
    }

    const target = race.finished ? -1 : race.nextCheckpoint;
    if (target !== this.lastTarget) {
      this.lastTarget = target;
      this.minimap.setTarget(target);
    }

    let countdownText = '';
    if (race.phase === 'countdown') {
      countdownText = String(Math.max(1, Math.ceil(race.countdown)));
    } else if (race.goFlash > 0) {
      countdownText = 'GO!';
    }
    if (countdownText !== this.lastCountdown) {
      this.lastCountdown = countdownText;
      this.countdown.textContent = countdownText;
      this.countdown.hidden = countdownText === '';
      this.countdown.classList.toggle('go', countdownText === 'GO!');
    }

    if (race.wrongWay !== this.lastWrongWay) {
      this.lastWrongWay = race.wrongWay;
      this.wrongWay.hidden = !race.wrongWay;
    }

    if (race.offTrack !== this.lastOffTrack) {
      this.lastOffTrack = race.offTrack;
      this.offTrack.hidden = !race.offTrack;
    }

    if (race.finished !== this.lastFinished) {
      this.lastFinished = race.finished;
      this.finishOverlay.hidden = !race.finished;

      if (race.finished) {
        this.finishTotal.textContent = formatTime(race.raceTime);
        this.finishBest.textContent = formatTime(race.bestLap);
      }
    }
  }

  updateMinimap(x: number, z: number, yaw: number): void {
    this.minimap.update(x, z, yaw);
  }

  setPaused(paused: boolean): void {
    if (paused === this.lastPaused) return;
    this.lastPaused = paused;
    this.pauseOverlay.hidden = !paused;
  }

  private buildPositionDots(total: number): void {
    this.positionDots.replaceChildren();
    this.dots = [];
    for (let i = 0; i < total; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'position-dot';
      this.positionDots.appendChild(dot);
      this.dots.push(dot);
    }
  }

  private requireElement<T extends HTMLElement>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`HUD markup is missing "${selector}"`);
    return element;
  }
}

function ordinal(value: number): string {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;

  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

function formatTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '--:--.---';

  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const minutes = Math.floor(totalMs / 60000);
  const wholeSeconds = Math.floor((totalMs % 60000) / 1000);
  const milliseconds = totalMs % 1000;

  return `${minutes}:${String(wholeSeconds).padStart(2, '0')}.${String(
    milliseconds,
  ).padStart(3, '0')}`;
}
