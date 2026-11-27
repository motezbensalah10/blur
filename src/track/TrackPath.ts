import * as THREE from 'three';

// A sampled version of the track spline. Samples are ordered in the racing
// direction and are shared by race logic, checkpoints and (in M3) the AI.
export interface TrackSample {
  position: THREE.Vector3;
  forward: THREE.Vector3;
  side: THREE.Vector3;
}

export interface Checkpoint {
  index: number;
  t: number;
  position: THREE.Vector3;
  forward: THREE.Vector3;
  side: THREE.Vector3;
}

export interface TrackProjection {
  index: number;
  position: THREE.Vector3;
  forward: THREE.Vector3;
  side: THREE.Vector3;
  // Signed offset from the centre line along the local side vector.
  lateral: number;
  // Distance ahead of the sample plane (positive = already passed it).
  along: number;
}

// Local search window (in samples) used when projecting the car onto the
// track. 80 samples is roughly 80-100 m, far more than one physics step.
const HINT_WINDOW = 80;

export class TrackPath {
  readonly curve: THREE.CatmullRomCurve3;
  readonly length: number;
  readonly roadWidth: number;
  readonly shoulderWidth: number;
  readonly samples: TrackSample[];
  readonly checkpoints: Checkpoint[];

  constructor(
    curve: THREE.CatmullRomCurve3,
    length: number,
    sampleCount: number,
    checkpointCount: number,
    roadWidth: number,
    shoulderWidth: number,
  ) {
    this.curve = curve;
    this.length = length;
    this.roadWidth = roadWidth;
    this.shoulderWidth = shoulderWidth;

    const safeSampleCount = Math.max(64, Math.floor(sampleCount));
    const safeCheckpointCount = Math.max(4, Math.floor(checkpointCount));

    this.samples = [];
    for (let i = 0; i < safeSampleCount; i += 1) {
      const t = i / safeSampleCount;
      this.samples.push(sampleAt(curve, t));
    }

    this.checkpoints = [];
    for (let i = 0; i < safeCheckpointCount; i += 1) {
      const t = i / safeCheckpointCount;
      const sample = sampleAt(curve, t);
      this.checkpoints.push({
        index: i,
        t,
        position: sample.position,
        forward: sample.forward,
        side: sample.side,
      });
    }
  }

  // Finds the nearest sample. Pass the last known index as a hint for a cheap
  // local search; omit it (or pass -1) for a full scan after a teleport.
  project(position: THREE.Vector3, hintIndex = -1): TrackProjection {
    const count = this.samples.length;
    let bestIndex = 0;
    let bestDistanceSq = Number.POSITIVE_INFINITY;

    const check = (index: number): void => {
      const sample = this.samples[index];
      if (!sample) return;
      const dx = position.x - sample.position.x;
      const dz = position.z - sample.position.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        bestIndex = index;
      }
    };

    if (hintIndex >= 0 && hintIndex < count) {
      for (let offset = -HINT_WINDOW; offset <= HINT_WINDOW; offset += 1) {
        check((hintIndex + offset + count) % count);
      }
    } else {
      for (let i = 0; i < count; i += 1) check(i);
    }

    const sample = this.samples[bestIndex];
    const dx = position.x - sample.position.x;
    const dz = position.z - sample.position.z;

    return {
      index: bestIndex,
      position: sample.position,
      forward: sample.forward,
      side: sample.side,
      lateral: dx * sample.side.x + dz * sample.side.z,
      along: dx * sample.forward.x + dz * sample.forward.z,
    };
  }
}

function sampleAt(curve: THREE.CatmullRomCurve3, t: number): TrackSample {
  const position = curve.getPointAt(t);
  const forward = curve.getTangentAt(t);
  forward.y = 0;
  if (forward.lengthSq() < 1e-6) forward.set(0, 0, 1);
  forward.normalize();

  // side is the local "left/right" axis used to offset gates and grid slots.
  const side = new THREE.Vector3(-forward.z, 0, forward.x);

  return { position, forward, side };
}
