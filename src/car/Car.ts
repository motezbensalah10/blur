import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { CarConfig, VehicleConfig } from '../config/types';
import type { SpawnPoint } from '../track/TrackBuilder';
import { createGlowTexture } from '../core/glow';
import { damp } from '../core/math';

// A car entity: a Rapier rigid body plus a placeholder low-poly visual.
// The mesh is built from primitives in M1; a GLB model can replace it in M6.
export class Car {
  readonly body: RAPIER.RigidBody;
  readonly group: THREE.Group;

  private readonly vehicle: VehicleConfig;
  private readonly visualRoot: THREE.Group;
  private readonly frontPivots: THREE.Group[] = [];
  private readonly wheelMeshes: THREE.Mesh[] = [];
  private readonly boostFlames: THREE.Sprite[] = [];
  private readonly tmpQuat = new THREE.Quaternion();
  private lean = 0;
  private wheelSpin = 0;
  private flamePulse = 0;

  constructor(
    scene: THREE.Scene,
    world: RAPIER.World,
    config: CarConfig,
    vehicle: VehicleConfig,
    spawn: SpawnPoint,
  ) {
    this.vehicle = vehicle;

    // --- Physics body -------------------------------------------------------
    const yawQuat = {
      x: 0,
      y: Math.sin(spawn.yaw / 2),
      z: 0,
      w: Math.cos(spawn.yaw / 2),
    };

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.position.x, spawn.position.y, spawn.position.z)
      .setRotation(yawQuat)
      .setLinearDamping(0)
      .setAngularDamping(0)
      .setCanSleep(false)
      .setCcdEnabled(true);

    this.body = world.createRigidBody(bodyDesc);
    // Arcade cars only yaw; pitch and roll are locked so they cannot flip over.
    this.body.setEnabledRotations(false, true, false, true);

    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      vehicle.colliderHalfWidth,
      vehicle.colliderHalfHeight,
      vehicle.colliderHalfLength,
    )
      .setMass(config.mass)
      .setFriction(0.2)
      .setRestitution(0.15);
    world.createCollider(colliderDesc, this.body);

    // --- Visuals ------------------------------------------------------------
    this.group = new THREE.Group();
    this.group.position.set(spawn.position.x, spawn.position.y, spawn.position.z);
    this.group.quaternion.set(yawQuat.x, yawQuat.y, yawQuat.z, yawQuat.w);

    this.visualRoot = new THREE.Group();
    this.group.add(this.visualRoot);

    const neonColor = new THREE.Color(
      config.neonColor ?? config.bodyColor,
    );

    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: config.bodyColor,
      roughness: 0.26,
      metalness: 0.72,
    });
    const accentMaterial = new THREE.MeshStandardMaterial({
      color: config.accentColor,
      roughness: 0.78,
      metalness: 0.05,
    });
    const glassMaterial = new THREE.MeshStandardMaterial({
      color: 0x0b1018,
      roughness: 0.12,
      metalness: 0.82,
    });
    const tyreMaterial = new THREE.MeshStandardMaterial({
      color: 0x111114,
      roughness: 0.9,
      metalness: 0.05,
    });
    const rimMaterial = new THREE.MeshStandardMaterial({
      color: 0xdfe8ee,
      emissive: neonColor,
      emissiveIntensity: 0.4,
      roughness: 0.25,
      metalness: 0.9,
    });
    const neonMaterial = new THREE.MeshBasicMaterial({
      color: neonColor,
      toneMapped: false,
    });
    const headlightMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xd8f4ff,
      emissiveIntensity: 4.2,
      roughness: 0.2,
    });
    const taillightMaterial = new THREE.MeshStandardMaterial({
      color: 0xff1744,
      emissive: 0xff1744,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });

    const bodyMesh = new THREE.Mesh(
      new THREE.BoxGeometry(vehicle.bodyWidth, vehicle.bodyHeight, vehicle.bodyLength),
      bodyMaterial,
    );
    bodyMesh.position.y = vehicle.bodyCenterY;
    bodyMesh.castShadow = true;
    this.visualRoot.add(bodyMesh);

    const cabinMesh = new THREE.Mesh(
      new THREE.BoxGeometry(vehicle.cabinWidth, vehicle.cabinHeight, vehicle.cabinLength),
      glassMaterial,
    );
    cabinMesh.position.set(0, vehicle.cabinCenterY, vehicle.cabinOffsetZ);
    cabinMesh.castShadow = true;
    this.visualRoot.add(cabinMesh);

    const bumperMaterial = new THREE.MeshStandardMaterial({
      color: config.accentColor,
      roughness: 0.82,
      metalness: 0.05,
    });
    const frontBumper = new THREE.Mesh(
      new THREE.BoxGeometry(vehicle.bodyWidth * 0.98, 0.24, 0.5),
      bumperMaterial,
    );
    frontBumper.position.set(
      0,
      vehicle.bodyCenterY - 0.18,
      vehicle.bodyLength / 2 + 0.12,
    );
    frontBumper.castShadow = true;
    this.visualRoot.add(frontBumper);

    const rearBumper = frontBumper.clone();
    rearBumper.position.z = -vehicle.bodyLength / 2 - 0.12;
    this.visualRoot.add(rearBumper);

    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.16, vehicle.bodyLength * 0.62),
        bumperMaterial,
      );
      skirt.position.set(
        side * vehicle.bodyWidth * 0.51,
        vehicle.bodyCenterY - 0.25,
        0,
      );
      this.visualRoot.add(skirt);

      const sideNeon = new THREE.Mesh(
        new THREE.BoxGeometry(0.035, 0.045, vehicle.bodyLength * 0.78),
        neonMaterial,
      );
      sideNeon.position.set(
        side * (vehicle.bodyWidth / 2 + 0.005),
        vehicle.bodyCenterY - 0.1,
        0,
      );
      this.visualRoot.add(sideNeon);

      const mirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.1, 0.13),
        accentMaterial,
      );
      mirror.position.set(
        side * (vehicle.bodyWidth / 2 + 0.13),
        vehicle.bodyCenterY + 0.24,
        vehicle.bodyLength * 0.12,
      );
      this.visualRoot.add(mirror);
    }

    const frontNeon = new THREE.Mesh(
      new THREE.BoxGeometry(vehicle.bodyWidth * 0.72, 0.035, 0.04),
      neonMaterial,
    );
    frontNeon.position.set(
      0,
      vehicle.bodyCenterY - 0.24,
      vehicle.bodyLength / 2 + 0.33,
    );
    this.visualRoot.add(frontNeon);

    const rearNeon = new THREE.Mesh(
      new THREE.BoxGeometry(vehicle.bodyWidth * 0.72, 0.035, 0.04),
      neonMaterial,
    );
    rearNeon.position.set(
      0,
      vehicle.bodyCenterY - 0.24,
      -vehicle.bodyLength / 2 - 0.33,
    );
    this.visualRoot.add(rearNeon);

    const wingMesh = new THREE.Mesh(
      new THREE.BoxGeometry(vehicle.bodyWidth * 0.9, 0.08, 0.45),
      accentMaterial,
    );
    wingMesh.position.set(0, vehicle.bodyCenterY + 0.55, -vehicle.bodyLength / 2 + 0.25);
    wingMesh.castShadow = true;
    this.visualRoot.add(wingMesh);

    for (const side of [-1, 1]) {
      const support = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.35, 0.12),
        accentMaterial,
      );
      support.position.set(
        side * vehicle.bodyWidth * 0.3,
        vehicle.bodyCenterY + 0.33,
        -vehicle.bodyLength / 2 + 0.25,
      );
      this.visualRoot.add(support);
    }

    const rearBar = new THREE.Mesh(
      new THREE.BoxGeometry(vehicle.bodyWidth * 0.68, 0.07, 0.06),
      taillightMaterial,
    );
    rearBar.position.set(
      0,
      vehicle.bodyCenterY + 0.08,
      -vehicle.bodyLength / 2 - 0.03,
    );
    this.visualRoot.add(rearBar);

    // Headlights and taillights make the car's facing direction obvious.
    for (const side of [-1, 1]) {
      const headlight = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.12, 0.06),
        headlightMaterial,
      );
      headlight.position.set(
        side * vehicle.bodyWidth * 0.3,
        vehicle.bodyCenterY + 0.08,
        vehicle.bodyLength / 2 + 0.01,
      );
      this.visualRoot.add(headlight);

      const taillight = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.1, 0.06),
        taillightMaterial,
      );
      taillight.position.set(
        side * vehicle.bodyWidth * 0.3,
        vehicle.bodyCenterY + 0.08,
        -vehicle.bodyLength / 2 - 0.01,
      );
      this.visualRoot.add(taillight);
    }

    // --- Glow and lights ----------------------------------------------------
    const tailGlow = new THREE.SpriteMaterial({
      map: createGlowTexture(
        'rgba(255, 50, 110, 0.95)',
        'rgba(255, 0, 70, 0)',
        128,
      ),
      color: 0xff2d6a,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const headGlow = new THREE.SpriteMaterial({
      map: createGlowTexture(
        'rgba(220, 245, 255, 0.95)',
        'rgba(120, 210, 255, 0)',
        128,
      ),
      color: 0xcdefff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    for (const side of [-1, 1]) {
      const rearGlow = new THREE.Sprite(tailGlow);
      rearGlow.position.set(
        side * vehicle.bodyWidth * 0.31,
        vehicle.bodyCenterY + 0.08,
        -vehicle.bodyLength / 2 - 0.22,
      );
      rearGlow.scale.set(1.15, 0.9, 1);
      this.visualRoot.add(rearGlow);

      const frontGlow = new THREE.Sprite(headGlow);
      frontGlow.position.set(
        side * vehicle.bodyWidth * 0.3,
        vehicle.bodyCenterY + 0.08,
        vehicle.bodyLength / 2 + 0.08,
      );
      frontGlow.scale.set(0.75, 0.6, 1);
      this.visualRoot.add(frontGlow);
    }

    const underglow = new THREE.Mesh(
      new THREE.PlaneGeometry(vehicle.bodyWidth * 2.3, vehicle.bodyLength * 1.45),
      new THREE.MeshBasicMaterial({
        map: createGlowTexture(
          'rgba(255, 255, 255, 0.85)',
          'rgba(255, 255, 255, 0)',
          256,
        ),
        color: neonColor,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.y = -0.34;
    this.visualRoot.add(underglow);

    const underglowLight = new THREE.PointLight(neonColor, 0.85, 5, 2);
    underglowLight.position.set(0, -0.5, 0);
    this.group.add(underglowLight);

    const flameMaterial = new THREE.SpriteMaterial({
      map: createGlowTexture(
        'rgba(220, 250, 255, 1)',
        'rgba(70, 170, 255, 0)',
        128,
      ),
      color: neonColor.clone().lerp(new THREE.Color(0x9fe4ff), 0.6),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    for (const side of [-1, 1]) {
      const flame = new THREE.Sprite(flameMaterial);
      flame.position.set(
        side * vehicle.bodyWidth * 0.26,
        vehicle.bodyCenterY - 0.16,
        -vehicle.bodyLength / 2 - 0.42,
      );
      flame.scale.set(0.55, 1.25, 1);
      flame.visible = false;
      this.visualRoot.add(flame);
      this.boostFlames.push(flame);
    }

    const headlight = new THREE.SpotLight(0xd8f4ff, 220, 48, 0.48, 0.55, 1.4);
    headlight.position.set(0, 0.15, vehicle.bodyLength / 2);
    headlight.target.position.set(0, -0.8, vehicle.bodyLength / 2 + 26);
    headlight.castShadow = false;
    this.group.add(headlight);
    this.group.add(headlight.target);

    // --- Wheels -------------------------------------------------------------
    const wheelGeometry = new THREE.CylinderGeometry(
      vehicle.wheelRadius,
      vehicle.wheelRadius,
      vehicle.wheelWidth,
      18,
    );
    const rimGeometry = new THREE.CylinderGeometry(
      vehicle.wheelRadius * 0.58,
      vehicle.wheelRadius * 0.58,
      vehicle.wheelWidth + 0.02,
      12,
    );
    rimGeometry.rotateZ(Math.PI / 2);
    // Bake the axle orientation into the geometry so mesh.rotation.x spins the wheel.
    wheelGeometry.rotateZ(Math.PI / 2);

    for (const zSign of [-1, 1]) {
      for (const xSign of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(
          xSign * vehicle.wheelHalfTrack,
          vehicle.wheelCenterY,
          zSign * vehicle.wheelHalfBase,
        );

        const wheel = new THREE.Mesh(wheelGeometry, tyreMaterial);
        wheel.castShadow = true;
        const rim = new THREE.Mesh(rimGeometry, rimMaterial);
        wheel.add(rim);
        pivot.add(wheel);
        this.visualRoot.add(pivot);

        this.wheelMeshes.push(wheel);
        if (zSign === 1) this.frontPivots.push(pivot);
      }
    }

    scene.add(this.group);
  }

  // World-space forward vector (local +Z rotated by the body's yaw).
  getForward(target: THREE.Vector3): THREE.Vector3 {
    const rotation = this.body.rotation();
    this.tmpQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
    return target.set(0, 0, 1).applyQuaternion(this.tmpQuat);
  }

  // Moves the car instantly, e.g. when respawning on the track. Both the
  // physics body and the visual group are snapped so the camera can follow
  // immediately without a long interpolation.
  teleport(position: THREE.Vector3, yaw: number): void {
    const quaternion = {
      x: 0,
      y: Math.sin(yaw / 2),
      z: 0,
      w: Math.cos(yaw / 2),
    };

    this.body.setTranslation({ x: position.x, y: position.y, z: position.z }, true);
    this.body.setRotation(quaternion, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);

    this.group.position.copy(position);
    this.group.quaternion.set(
      quaternion.x,
      quaternion.y,
      quaternion.z,
      quaternion.w,
    );

    this.lean = 0;
    this.wheelSpin = 0;
    this.visualRoot.rotation.z = 0;
  }

  // Called once per rendered frame after physics has stepped.
  syncVisuals(
    dt: number,
    steer: number,
    speed: number,
    speedRatio: number,
    nitroActive = false,
  ): void {
    const translation = this.body.translation();
    const rotation = this.body.rotation();

    this.group.position.set(translation.x, translation.y, translation.z);
    this.group.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);

    // Body roll during cornering (visual only; physics stays upright).
    const targetLean = this.vehicle.leanFactor * steer * speedRatio;
    this.lean = damp(this.lean, targetLean, this.vehicle.leanResponse, dt);
    this.visualRoot.rotation.z = this.lean;

    // Wheel spin and steering angle.
    this.wheelSpin += (speed / this.vehicle.wheelRadius) * dt;
    for (const wheel of this.wheelMeshes) {
      wheel.rotation.x = this.wheelSpin;
    }
    for (const pivot of this.frontPivots) {
      pivot.rotation.y = steer * this.vehicle.maxVisualSteer;
    }

    this.flamePulse += dt * 34;
    const pulse = 0.85 + Math.sin(this.flamePulse) * 0.15;
    for (const flame of this.boostFlames) {
      flame.visible = nitroActive;
      if (!nitroActive) continue;
      flame.scale.set(0.55 * pulse, (1.1 + speedRatio * 0.7) * pulse, 1);
      flame.material.opacity = 0.72 + Math.sin(this.flamePulse * 1.7) * 0.18;
    }
  }
}
