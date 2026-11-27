import * as THREE from 'three';
import type { AISkillConfig, CarConfig, HandlingConfig } from '../config/types';
import type { InputState } from '../core/Input';
import type { Car } from '../car/Car';
import type { TrackPath } from '../track/TrackPath';
import { clamp } from '../core/math';

// Drives a car around the track by aiming at a point a little further along the
// centre line. The output is a normal InputState, so the exact same
// CarController/physics path used by the player drives the rivals too.
export class AIController {
  readonly skill: AISkillConfig;

  private readonly car: Car;
  private readonly track: TrackPath;
  private readonly maxSpeed: number;

  private readonly state: InputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
  };
  private readonly forward = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private readonly target = new THREE.Vector3();

  private sampleHint = 0;
  private steerValue = 0;
  private rubberBand = 1;

  constructor(
    car: Car,
    track: TrackPath,
    handling: HandlingConfig,
    carConfig: CarConfig,
    skill: AISkillConfig,
  ) {
    this.car = car;
    this.track = track;
    this.skill = skill;
    this.maxSpeed = handling.maxSpeed * carConfig.speedMultiplier;
    this.reset();
  }

  // Called after a restart/respawn so the waypoint search starts at the right
  // place again instead of scanning from the old track position.
  reset(): void {
    const translation = this.car.body.translation();
    this.position.set(translation.x, translation.y, translation.z);
    this.sampleHint = this.track.project(this.position).index;
    this.steerValue = 0;
    this.rubberBand = 1;

    this.state.throttle = 0;
    this.state.brake = 0;
    this.state.steer = 0;
    this.state.handbrake = false;
    this.state.nitro = false;
  }

  // Gap is this car's race progress minus the player's, in metres. Rivals that
  // fall far behind get a small speed boost, rivals far ahead are reined in.
  setProgressGap(gapMeters: number): void {
    const deadzone = 30;
    const range = 160;

    if (gapMeters < -deadzone) {
      const t = clamp((-gapMeters - deadzone) / range, 0, 1);
      this.rubberBand = 1 + (this.skill.rubberBandMax - 1) * t;
    } else if (gapMeters > deadzone) {
      const t = clamp((gapMeters - deadzone) / range, 0, 1);
      this.rubberBand = 1 - (1 - this.skill.rubberBandMin) * t;
    } else {
      this.rubberBand = 1;
    }
  }

  update(): InputState {
    const body = this.car.body;
    const translation = body.translation();
    this.position.set(translation.x, translation.y, translation.z);

    let projection = this.track.project(this.position, this.sampleHint);
    // A race respawn can teleport the car far outside the local search window.
    // Detect that and fall back to a full scan so the AI reacquires the track.
    const dx = this.position.x - projection.position.x;
    const dz = this.position.z - projection.position.z;
    if (dx * dx + dz * dz > 30 * 30) {
      projection = this.track.project(this.position);
    }
    this.sampleHint = projection.index;

    this.car.getForward(this.forward);
    const velocity = body.linvel();
    const forwardSpeed = velocity.x * this.forward.x + velocity.z * this.forward.z;
    const absSpeed = Math.abs(forwardSpeed);

    const samples = this.track.samples;
    const count = samples.length;
    const spacing = this.track.length / Math.max(1, count);

    // --- Steering: aim further ahead the faster we are going -----------------
    const lookAhead =
      this.skill.lookAheadBase + absSpeed * this.skill.lookAheadPerSpeed;
    const lookSamples = Math.max(1, Math.round(lookAhead / spacing));
    const targetSample = samples[(projection.index + lookSamples) % count];
    const lateral = clamp(
      this.skill.laneBias,
      -this.track.roadWidth * 0.35,
      this.track.roadWidth * 0.35,
    );
    this.target.set(
      targetSample.position.x + targetSample.side.x * lateral,
      0,
      targetSample.position.z + targetSample.side.z * lateral,
    );

    const desiredYaw = Math.atan2(
      this.target.x - this.position.x,
      this.target.z - this.position.z,
    );
    const currentYaw = Math.atan2(this.forward.x, this.forward.z);
    const angle = normalizeAngle(desiredYaw - currentYaw);
    this.steerValue = clamp(angle * this.skill.steerGain, -1, 1);

    // --- Speed: preview the upcoming corner and brake before it --------------
    const previewDistance = 20 + absSpeed * 0.8;
    const previewSamples = Math.max(2, Math.round(previewDistance / spacing));
    const stride = Math.max(1, Math.round(previewSamples / 4));
    const currentForward = samples[projection.index].forward;
    let maxTurn = 0;
    for (let offset = stride; offset <= previewSamples; offset += stride) {
      const sample = samples[(projection.index + offset) % count];
      maxTurn = Math.max(maxTurn, angleBetween(currentForward, sample.forward));
    }

    const turnRatio = clamp(maxTurn / (Math.PI * 0.65), 0, 1);
    const cornerFactor = 1 - turnRatio * this.skill.cornerBrakePenalty;
    const targetSpeed = Math.max(
      6,
      this.maxSpeed * this.skill.speedFactor * cornerFactor * this.rubberBand,
    );

    if (forwardSpeed < -1) {
      // Pointing the wrong way after a bump: drive forward and let steering
      // bring the car back around. The race manager respawns truly stuck cars.
      this.state.throttle = 1;
      this.state.brake = 0;
    } else if (absSpeed > targetSpeed + this.skill.brakeMargin) {
      this.state.throttle = 0;
      this.state.brake = clamp((absSpeed - targetSpeed) / 6, 0.25, 1);
    } else if (absSpeed < targetSpeed) {
      const ratio = clamp((targetSpeed - absSpeed) / 8, 0, 1);
      this.state.throttle =
        clamp(0.35 + ratio * 0.65, 0, 1) * this.skill.accelResponse;
      this.state.brake = 0;
    } else {
      this.state.throttle = 0.25 * this.skill.accelResponse;
      this.state.brake = 0;
    }

    this.state.steer = this.steerValue;
    this.state.handbrake = false;
    this.state.nitro = false;
    return this.state;
  }
}

function normalizeAngle(angle: number): number {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

function angleBetween(a: THREE.Vector3, b: THREE.Vector3): number {
  return Math.acos(clamp(a.x * b.x + a.z * b.z, -1, 1));
}
