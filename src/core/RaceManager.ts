import * as THREE from 'three';
import type { Car } from '../car/Car';
import type { RaceConfig } from '../config/types';
import type { SpawnPoint } from '../track/TrackBuilder';
import type { Checkpoint, TrackPath, TrackProjection } from '../track/TrackPath';

export type RacePhase = 'countdown' | 'racing' | 'finished';

export interface RacerDefinition {
  id: string;
  name: string;
  car: Car;
  spawn: SpawnPoint;
  isPlayer?: boolean;
}

export interface RaceStanding {
  id: string;
  name: string;
  position: number;
  lap: number;
  finished: boolean;
  isPlayer: boolean;
}

export interface RaceManagerOptions {
  onPlayerLap?: (lapSeconds: number) => void;
}

// Everything the HUD needs. Times are in seconds.
export interface RaceState {
  phase: RacePhase;
  countdown: number;
  goFlash: number;
  lap: number;
  totalLaps: number;
  raceTime: number;
  lapTime: number;
  lastLap: number | null;
  bestLap: number | null;
  nextCheckpoint: number;
  wrongWay: boolean;
  offTrack: boolean;
  finished: boolean;
  position: number;
  totalRacers: number;
  standings: RaceStanding[];
}

interface RacerRuntime {
  def: RacerDefinition;
  car: Car;
  spawn: SpawnPoint;
  isPlayer: boolean;

  position: THREE.Vector3;
  prev: THREE.Vector3;
  carForward: THREE.Vector3;
  sampleHint: number;

  firstLineCrossed: boolean;
  lastCheckpointIndex: number;
  lap: number;
  nextCheckpoint: number;

  raceTime: number;
  lapTime: number;
  lastLap: number | null;
  bestLap: number | null;
  finished: boolean;
  finishTime: number | null;

  progress: number;
  racePosition: number;

  wrongWay: boolean;
  offTrack: boolean;
  wrongWayTimer: number;
  offTrackTimer: number;
  stuckTimer: number;
  respawnCooldown: number;
}

// Owns all race rules for every car: countdown, checkpoints, lap counting,
// timers, wrong-way detection, automatic respawns and race position. It reads
// each car's physics body directly and only teleports a car when a respawn is
// required.
export class RaceManager {
  private readonly track: TrackPath;
  private readonly config: RaceConfig;
  private readonly options: RaceManagerOptions;
  private readonly gateHalfWidth: number;
  private readonly racers: RacerRuntime[];
  private readonly player: RacerRuntime;

  private phase: RacePhase = 'countdown';
  private countdown = 0;
  private goFlash = 0;
  private standings: RaceStanding[] = [];
  private stateValue: RaceState;

  constructor(
    racers: RacerDefinition[],
    track: TrackPath,
    config: RaceConfig,
    options: RaceManagerOptions = {},
  ) {
    if (racers.length === 0) throw new Error('RaceManager needs at least one racer');

    this.track = track;
    this.config = config;
    this.options = options;
    this.gateHalfWidth =
      track.roadWidth / 2 +
      track.shoulderWidth +
      config.checkpointGateMargin;

    this.racers = racers.map((definition) => this.createRuntime(definition));
    const player = this.racers.find((racer) => racer.isPlayer) ?? this.racers[0];
    player.isPlayer = true;
    this.player = player;

    this.stateValue = this.createInitialState();
    this.reset();
  }

  get state(): RaceState {
    return this.stateValue;
  }

  // The player is frozen during the countdown and after crossing the finish
  // line. Rivals check isRacerFinished() for their own state.
  get controlsLocked(): boolean {
    return this.phase !== 'racing';
  }

  getRacerProgress(id: string): number {
    const racer = this.racers.find((item) => item.def.id === id);
    return racer ? racer.progress : 0;
  }

  getPlayerProgress(): number {
    return this.player.progress;
  }

  isRacerFinished(id: string): boolean {
    const racer = this.racers.find((item) => item.def.id === id);
    return racer ? racer.finished : true;
  }

  // Restarts the race and places every car back on the starting grid.
  reset(): void {
    this.phase = 'countdown';
    this.countdown = this.config.countdownSeconds;
    this.goFlash = 0;
    this.standings = [];

    for (const racer of this.racers) {
      this.resetRacer(racer);
    }

    this.updateStandings();
    this.syncPlayerState();
  }

  update(dt: number): void {
    if (this.phase === 'countdown') {
      this.countdown = Math.max(0, this.countdown - dt);

      // Keep the "previous" positions current while cars settle on the grid so
      // the first checkpoint test after GO! does not see a stale start point.
      for (const racer of this.racers) {
        const translation = racer.car.body.translation();
        racer.position.set(translation.x, translation.y, translation.z);
        racer.prev.copy(racer.position);
      }

      if (this.countdown <= 1e-6) {
        this.countdown = 0;
        this.phase = 'racing';
        this.goFlash = this.config.goFlashSeconds;
      }
    } else if (this.phase === 'racing') {
      this.goFlash = Math.max(0, this.goFlash - dt);

      for (const racer of this.racers) {
        if (racer.finished) continue;
        this.updateRacer(racer, dt);
      }
    }

    this.updateStandings();
    this.syncPlayerState();
  }

  private createRuntime(definition: RacerDefinition): RacerRuntime {
    const position = definition.spawn.position.clone();

    return {
      def: definition,
      car: definition.car,
      spawn: definition.spawn,
      isPlayer: definition.isPlayer === true,

      position,
      prev: position.clone(),
      carForward: new THREE.Vector3(),
      sampleHint: 0,

      firstLineCrossed: false,
      lastCheckpointIndex: -1,
      lap: 1,
      nextCheckpoint: 0,

      raceTime: 0,
      lapTime: 0,
      lastLap: null,
      bestLap: null,
      finished: false,
      finishTime: null,

      progress: 0,
      racePosition: 1,

      wrongWay: false,
      offTrack: false,
      wrongWayTimer: 0,
      offTrackTimer: 0,
      stuckTimer: 0,
      respawnCooldown: 0,
    };
  }

  private createInitialState(): RaceState {
    return {
      phase: 'countdown',
      countdown: this.config.countdownSeconds,
      goFlash: 0,
      lap: 1,
      totalLaps: this.config.totalLaps,
      raceTime: 0,
      lapTime: 0,
      lastLap: null,
      bestLap: null,
      nextCheckpoint: 0,
      wrongWay: false,
      offTrack: false,
      finished: false,
      position: 1,
      totalRacers: this.racers.length,
      standings: [],
    };
  }

  private resetRacer(racer: RacerRuntime): void {
    racer.firstLineCrossed = false;
    racer.lastCheckpointIndex = -1;
    racer.lap = 1;
    racer.nextCheckpoint = 0;
    racer.raceTime = 0;
    racer.lapTime = 0;
    racer.lastLap = null;
    racer.bestLap = null;
    racer.finished = false;
    racer.finishTime = null;
    racer.wrongWay = false;
    racer.offTrack = false;
    racer.wrongWayTimer = 0;
    racer.offTrackTimer = 0;
    racer.stuckTimer = 0;
    racer.respawnCooldown = 0;

    racer.car.teleport(racer.spawn.position, racer.spawn.yaw);
    racer.position.copy(racer.spawn.position);
    racer.prev.copy(racer.spawn.position);

    const projection = this.track.project(racer.position);
    racer.sampleHint = projection.index;
    racer.progress = this.computeProgress(racer, projection);
  }

  private updateRacer(racer: RacerRuntime, dt: number): void {
    const translation = racer.car.body.translation();
    racer.position.set(translation.x, translation.y, translation.z);

    racer.raceTime += dt;
    racer.lapTime += dt;
    racer.respawnCooldown = Math.max(0, racer.respawnCooldown - dt);

    this.checkCheckpoints(racer);

    // Crossing the finish line on the last lap ends this racer's race.
    if (racer.finished) {
      racer.prev.copy(racer.position);
      return;
    }

    this.updateTrackStatus(racer, dt);
    racer.prev.copy(racer.position);
  }

  // Detects crossing the plane of the *next* checkpoint, in the forward
  // direction and inside the gate. Sequential checkpoints prevent shortcuts.
  private checkCheckpoints(racer: RacerRuntime): void {
    const checkpoint = this.track.checkpoints[racer.nextCheckpoint];
    if (!checkpoint) return;

    const prevAlong =
      (racer.prev.x - checkpoint.position.x) * checkpoint.forward.x +
      (racer.prev.z - checkpoint.position.z) * checkpoint.forward.z;
    const currentAlong =
      (racer.position.x - checkpoint.position.x) * checkpoint.forward.x +
      (racer.position.z - checkpoint.position.z) * checkpoint.forward.z;

    if (prevAlong > 0 || currentAlong <= 0) return;

    // Interpolate the exact crossing point so high speed cannot skip a gate.
    const denominator = prevAlong - currentAlong;
    const t = denominator === 0 ? 0 : prevAlong / denominator;
    const crossX = racer.prev.x + (racer.position.x - racer.prev.x) * t;
    const crossZ = racer.prev.z + (racer.position.z - racer.prev.z) * t;

    const lateral =
      (crossX - checkpoint.position.x) * checkpoint.side.x +
      (crossZ - checkpoint.position.z) * checkpoint.side.z;

    if (Math.abs(lateral) > this.gateHalfWidth) return;

    this.onCheckpointPassed(racer, checkpoint);
  }

  private onCheckpointPassed(racer: RacerRuntime, checkpoint: Checkpoint): void {
    racer.lastCheckpointIndex = checkpoint.index;

    if (checkpoint.index !== 0) {
      racer.nextCheckpoint =
        (checkpoint.index + 1) % this.track.checkpoints.length;
      return;
    }

    if (!racer.firstLineCrossed) {
      // The grid is behind the line: the first crossing starts lap 1.
      racer.firstLineCrossed = true;
      racer.nextCheckpoint = 1;
      return;
    }

    this.completeLap(racer);
  }

  private completeLap(racer: RacerRuntime): void {
    const lapTime = racer.lapTime;
    racer.lastLap = lapTime;
    racer.bestLap =
      racer.bestLap === null ? lapTime : Math.min(racer.bestLap, lapTime);

    if (racer.isPlayer) this.options.onPlayerLap?.(lapTime);

    if (racer.lap >= this.config.totalLaps) {
      racer.lap = this.config.totalLaps;
      racer.finished = true;
      racer.finishTime = racer.raceTime;
      racer.wrongWay = false;
      racer.offTrack = false;
      racer.progress = this.config.totalLaps * this.track.length;

      if (racer.isPlayer) {
        this.phase = 'finished';
        this.goFlash = 0;
      }
      return;
    }

    racer.lap += 1;
    racer.lapTime = 0;
    racer.nextCheckpoint = 1;
  }

  private updateTrackStatus(racer: RacerRuntime, dt: number): void {
    const projection = this.track.project(racer.position, racer.sampleHint);
    racer.sampleHint = projection.index;
    racer.progress = this.computeProgress(racer, projection);

    racer.car.getForward(racer.carForward);
    const forwardDot =
      racer.carForward.x * projection.forward.x +
      racer.carForward.z * projection.forward.z;

    const offTrackLimit =
      this.track.roadWidth / 2 +
      this.track.shoulderWidth * this.config.offTrackShoulderFraction;
    const isOffTrack = Math.abs(projection.lateral) > offTrackLimit;

    if (isOffTrack) {
      racer.offTrackTimer += dt;
    } else {
      racer.offTrackTimer = 0;
    }
    // A short delay stops the warning flickering while clipping a wall.
    racer.offTrack = racer.offTrackTimer > 0.25;

    if (forwardDot < this.config.wrongWayDotThreshold) {
      racer.wrongWayTimer += dt;
    } else {
      racer.wrongWayTimer = Math.max(0, racer.wrongWayTimer - dt * 2);
    }
    racer.wrongWay = racer.wrongWayTimer >= this.config.wrongWayGraceSeconds;

    const velocity = racer.car.body.linvel();
    const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
    if (horizontalSpeed < this.config.stuckSpeedThreshold) {
      racer.stuckTimer += dt;
    } else {
      racer.stuckTimer = 0;
    }

    if (racer.position.y < -10) {
      this.respawn(racer);
      return;
    }

    if (racer.respawnCooldown > 0) return;

    if (racer.offTrackTimer >= this.config.offTrackGraceSeconds) {
      this.respawn(racer);
      return;
    }

    if (racer.stuckTimer >= this.config.stuckGraceSeconds) {
      this.respawn(racer);
    }
  }

  private respawn(racer: RacerRuntime): void {
    const checkpoint =
      racer.lastCheckpointIndex >= 0
        ? this.track.checkpoints[racer.lastCheckpointIndex]
        : undefined;

    const position = new THREE.Vector3(
      checkpoint ? checkpoint.position.x : racer.spawn.position.x,
      this.config.respawnHeight,
      checkpoint ? checkpoint.position.z : racer.spawn.position.z,
    );
    const yaw = checkpoint
      ? Math.atan2(checkpoint.forward.x, checkpoint.forward.z)
      : racer.spawn.yaw;

    racer.car.teleport(position, yaw);
    racer.position.copy(position);
    racer.prev.copy(position);

    const projection = this.track.project(position);
    racer.sampleHint = projection.index;
    racer.progress = this.computeProgress(racer, projection);

    racer.wrongWayTimer = 0;
    racer.offTrackTimer = 0;
    racer.stuckTimer = 0;
    racer.respawnCooldown = this.config.respawnCooldownSeconds;
    racer.wrongWay = false;
    racer.offTrack = false;
  }

  // Progress is measured in metres around the circuit: completed laps plus the
  // distance travelled on the current lap. Cars behind the start line before
  // the first crossing get a small negative value so the grid order is stable.
  private computeProgress(
    racer: RacerRuntime,
    projection: TrackProjection,
  ): number {
    const t = projection.index / Math.max(1, this.track.samples.length);
    const lapDistance = !racer.firstLineCrossed && t > 0.5 ? t - 1 : t;
    return (racer.lap - 1) * this.track.length + lapDistance * this.track.length;
  }

  private updateStandings(): void {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTime ?? 0) - (b.finishTime ?? 0);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });

    this.standings = sorted.map((racer, index) => {
      racer.racePosition = index + 1;
      return {
        id: racer.def.id,
        name: racer.def.name,
        position: racer.racePosition,
        lap: racer.lap,
        finished: racer.finished,
        isPlayer: racer.isPlayer,
      };
    });
  }

  private syncPlayerState(): void {
    const player = this.player;
    const state = this.stateValue;

    state.phase = this.phase;
    state.countdown = this.countdown;
    state.goFlash = this.goFlash;
    state.lap = player.lap;
    state.totalLaps = this.config.totalLaps;
    state.raceTime = player.raceTime;
    state.lapTime = player.lapTime;
    state.lastLap = player.lastLap;
    state.bestLap = player.bestLap;
    state.nextCheckpoint = player.nextCheckpoint;
    state.wrongWay = player.wrongWay;
    state.offTrack = player.offTrack;
    state.finished = this.phase === 'finished';
    state.position = player.racePosition;
    state.totalRacers = this.racers.length;
    state.standings = this.standings;
  }
}
