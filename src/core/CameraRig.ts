import * as THREE from 'three';
import type { CameraSettings } from '../config/types';
import type { Car } from '../car/Car';
import { clamp, damp } from './math';

// Third-person chase camera. It lags behind the car, looks slightly ahead and
// widens the field of view with speed (and a little extra during nitro).
export class CameraRig {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly settings: CameraSettings;
  private readonly car: Car;

  private readonly forward = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly desiredTarget = new THREE.Vector3();
  private readonly smoothTarget = new THREE.Vector3();
  private currentFov: number;

  constructor(camera: THREE.PerspectiveCamera, settings: CameraSettings, car: Car) {
    this.camera = camera;
    this.settings = settings;
    this.car = car;
    this.currentFov = settings.baseFov;

    this.camera.fov = settings.baseFov;
    this.camera.updateProjectionMatrix();

    // Snap into place immediately so the first frame does not fly in from origin.
    this.snap();
  }

  // Instantly places the camera behind the car. Used at race start/restart so
  // the camera does not fly across the map after a teleport.
  snap(): void {
    const forward = this.car.getForward(this.forward);
    const position = this.car.group.position;

    this.camera.position
      .copy(position)
      .addScaledVector(forward, -this.settings.chaseDistance);
    this.camera.position.y += this.settings.chaseHeight;

    this.smoothTarget
      .copy(position)
      .addScaledVector(forward, this.settings.lookAhead);
    this.smoothTarget.y += this.settings.lookHeight;
    this.camera.lookAt(this.smoothTarget);

    this.currentFov = this.settings.baseFov;
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, speedRatio: number, nitroActive: boolean): void {
    const forward = this.car.getForward(this.forward);
    const position = this.car.group.position;

    this.desiredPosition.copy(position).addScaledVector(forward, -this.settings.chaseDistance);
    this.desiredPosition.y += this.settings.chaseHeight;
    this.camera.position.lerp(
      this.desiredPosition,
      1 - Math.exp(-this.settings.positionLerp * dt),
    );

    this.desiredTarget.copy(position).addScaledVector(forward, this.settings.lookAhead);
    this.desiredTarget.y += this.settings.lookHeight;
    this.smoothTarget.lerp(this.desiredTarget, 1 - Math.exp(-this.settings.lookLerp * dt));
    this.camera.lookAt(this.smoothTarget);

    const targetFov =
      this.settings.baseFov +
      (this.settings.maxFov - this.settings.baseFov) * clamp(speedRatio, 0, 1) +
      (nitroActive ? this.settings.nitroFovBoost : 0);

    this.currentFov = damp(this.currentFov, targetFov, this.settings.fovLerp, dt);
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
  }
}
