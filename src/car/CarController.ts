import * as THREE from 'three';
import type { CarConfig, HandlingConfig } from '../config/types';
import type { InputState } from '../core/Input';
import { clamp, damp, moveTowards } from '../core/math';
import type { Car } from './Car';

// Arcade driving model.
//
// Instead of simulating a full wheel/suspension system, we decompose the
// rigid body's velocity into "forward" and "sideways" parts each step:
//   - throttle/brake/nitro change the forward part,
//   - grip damps the sideways part (low grip while handbraking = drift),
//   - steering sets the yaw rate.
// The result feels responsive and is easy to tune from handling.json.
export class CarController {
  private readonly car: Car;
  private readonly handling: HandlingConfig;
  private readonly carConfig: CarConfig;
  private readonly maxBaseSpeed: number;

  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();

  private steerValue = 0;
  private forwardSpeed = 0;
  private nitro = 1;
  private nitroOn = false;

  constructor(car: Car, handling: HandlingConfig, carConfig: CarConfig) {
    this.car = car;
    this.handling = handling;
    this.carConfig = carConfig;
    this.maxBaseSpeed = handling.maxSpeed * carConfig.speedMultiplier;
  }

  get speed(): number {
    return this.forwardSpeed;
  }

  get speedRatio(): number {
    return clamp(Math.abs(this.forwardSpeed) / this.maxBaseSpeed, 0, 1);
  }

  get steer(): number {
    return this.steerValue;
  }

  get nitroAmount(): number {
    return this.nitro;
  }

  get nitroActive(): boolean {
    return this.nitroOn;
  }

  // Clears transient driving state after a race restart or respawn.
  reset(): void {
    this.steerValue = 0;
    this.forwardSpeed = 0;
    this.nitro = 1;
    this.nitroOn = false;
  }

  update(input: InputState, dt: number): void {
    const body = this.car.body;
    const forward = this.car.getForward(this.forward);
    this.right.set(forward.z, 0, -forward.x);

    const velocity = body.linvel();
    let forwardSpeed = velocity.x * forward.x + velocity.z * forward.z;
    let lateralSpeed = velocity.x * this.right.x + velocity.z * this.right.z;

    // Smooth digital keyboard steering so it does not feel twitchy.
    this.steerValue = damp(this.steerValue, input.steer, this.handling.steerResponse, dt);

    // --- Nitro --------------------------------------------------------------
    const nitroActive =
      input.nitro && this.nitro > this.handling.nitroActivationThreshold;
    if (nitroActive) {
      this.nitro = Math.max(0, this.nitro - this.handling.nitroDrainPerSecond * dt);
    } else if (!input.nitro) {
      this.nitro = Math.min(1, this.nitro + this.handling.nitroRegenPerSecond * dt);
    }
    this.nitroOn = nitroActive;

    const maxSpeed =
      this.maxBaseSpeed * (nitroActive ? this.handling.nitroMaxSpeedMultiplier : 1);
    const engineAcceleration =
      this.handling.engineAcceleration * this.carConfig.accelerationMultiplier;

    // --- Throttle / brake ---------------------------------------------------
    if (input.throttle > 0) {
      if (forwardSpeed < -0.5) {
        forwardSpeed = Math.min(
          0,
          forwardSpeed + this.handling.brakeDeceleration * input.throttle * dt,
        );
      } else if (forwardSpeed < maxSpeed) {
        forwardSpeed = Math.min(
          maxSpeed,
          forwardSpeed + engineAcceleration * input.throttle * dt,
        );
      }
    }

    // Nitro pushes even without throttle, but only up to the boosted top speed.
    if (nitroActive && forwardSpeed < maxSpeed) {
      forwardSpeed = Math.min(
        maxSpeed,
        forwardSpeed +
          engineAcceleration * (this.handling.nitroAccelerationMultiplier - 1) * dt,
      );
    }

    if (input.brake > 0) {
      if (forwardSpeed > 0.5) {
        forwardSpeed = Math.max(
          0,
          forwardSpeed - this.handling.brakeDeceleration * input.brake * dt,
        );
      } else {
        forwardSpeed -= this.handling.reverseAcceleration * input.brake * dt;
      }
    }

    if (input.throttle === 0 && input.brake === 0 && !nitroActive) {
      forwardSpeed = moveTowards(forwardSpeed, 0, this.handling.coastDeceleration * dt);
    }

    // Bring the car back down after nitro ends, and cap reverse speed.
    if (forwardSpeed > maxSpeed) {
      forwardSpeed = Math.max(
        maxSpeed,
        forwardSpeed - this.handling.overSpeedDecay * dt,
      );
    }
    if (forwardSpeed < -this.handling.maxReverseSpeed) {
      forwardSpeed = -this.handling.maxReverseSpeed;
    }

    // --- Grip and steering --------------------------------------------------
    const grip =
      (input.handbrake ? this.handling.handbrakeGrip : this.handling.grip) *
      this.carConfig.gripMultiplier;
    lateralSpeed *= Math.exp(-grip * dt);

    const absSpeed = Math.abs(forwardSpeed);
    const speedSteer = Math.min(absSpeed / this.handling.steerFullSpeed, 1);
    const highSpeedFactor =
      1 -
      this.handling.highSpeedSteerReduction *
        Math.min(absSpeed / this.maxBaseSpeed, 1);

    let yawRate =
      this.steerValue * this.handling.maxYawRate * speedSteer * highSpeedFactor;
    if (input.handbrake) yawRate *= this.handling.handbrakeYawBoost;
    // Steering flips while reversing, like a real car.
    if (forwardSpeed < 0) yawRate = -yawRate;

    // --- Apply to the rigid body -------------------------------------------
    const vx = forward.x * forwardSpeed + this.right.x * lateralSpeed;
    const vz = forward.z * forwardSpeed + this.right.z * lateralSpeed;
    body.setLinvel({ x: vx, y: velocity.y, z: vz }, true);
    body.setAngvel({ x: 0, y: yawRate, z: 0 }, true);

    this.forwardSpeed = forwardSpeed;
  }
}
