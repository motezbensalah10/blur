import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { TrackConfig } from '../config/types';
import { addNeonCity } from './NeonCity';
import { TrackPath, type Checkpoint } from './TrackPath';

export interface SpawnPoint {
  position: THREE.Vector3;
  yaw: number;
}

export interface TrackBuildResult {
  group: THREE.Group;
  path: TrackPath;
  spawnPoints: SpawnPoint[];
  update: (dt: number) => void;
}

interface WallTransform {
  position: THREE.Vector3;
  yaw: number;
  length: number;
}

// Vertical offsets prevent z-fighting between the layered track surfaces.
const ROAD_Y = 0.02;
const SHOULDER_Y = 0.015;
const LINE_Y = 0.035;
const START_LINE_Y = 0.05;
const GROUND_SIZE = 1000;

const UP = new THREE.Vector3(0, 1, 0);

// Builds a closed Catmull-Rom circuit from JSON control points. The same curve
// will later feed the AI racing line, checkpoint placement and the minimap.
export function buildTrack(
  scene: THREE.Scene,
  world: RAPIER.World,
  config: TrackConfig,
  spawnHeight: number,
  checkpointCount: number,
): TrackBuildResult {
  if (config.points.length < 3) {
    throw new Error(`Track "${config.id}" needs at least 3 spline points`);
  }

  const group = new THREE.Group();
  group.name = `track-${config.id}`;
  scene.add(group);

  const points = config.points.map((p) => new THREE.Vector3(p.x, 0, p.z));
  const curve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.5);
  const length = curve.getLength();

  const path = new TrackPath(
    curve,
    length,
    config.roadSamples,
    checkpointCount,
    config.roadWidth,
    config.shoulderWidth,
  );

  // --- Ground -------------------------------------------------------------
  const groundGeometry = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE);
  groundGeometry.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(
    groundGeometry,
    new THREE.MeshStandardMaterial({ color: config.colors.ground, roughness: 1 }),
  );
  ground.receiveShadow = true;
  group.add(ground);

  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(GROUND_SIZE / 2, 0.5, GROUND_SIZE / 2)
      .setTranslation(0, -0.48, 0)
      .setFriction(0.8),
    groundBody,
  );

  // --- Road, shoulders and edge lines ------------------------------------
  const asphalt = createAsphaltTexture();
  asphalt.wrapS = THREE.RepeatWrapping;
  asphalt.wrapT = THREE.RepeatWrapping;
  asphalt.repeat.set(2, 1);

  const road = new THREE.Mesh(
    createRibbonGeometry(curve, config.roadSamples, 0, config.roadWidth, ROAD_Y, length),
    new THREE.MeshStandardMaterial({
      color: config.colors.road,
      map: asphalt,
      roughness: 0.62,
      metalness: 0.18,
    }),
  );
  road.receiveShadow = true;
  group.add(road);

  const shoulderMaterial = new THREE.MeshStandardMaterial({
    color: config.colors.shoulder,
    roughness: 1,
  });
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Mesh(
      createRibbonGeometry(
        curve,
        config.roadSamples,
        side * (config.roadWidth / 2 + config.shoulderWidth / 2),
        config.shoulderWidth,
        SHOULDER_Y,
        length,
      ),
      shoulderMaterial,
    );
    shoulder.receiveShadow = true;
    group.add(shoulder);
  }

  const lineMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(config.colors.line).multiplyScalar(0.72),
    toneMapped: false,
  });
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(
      createRibbonGeometry(
        curve,
        config.roadSamples,
        side * (config.roadWidth / 2 - 0.35),
        0.25,
        LINE_Y,
        length,
      ),
      lineMaterial,
    );
    group.add(line);
  }

  addCenterDashes(group, curve, config, length);

  const neonOffset =
    config.roadWidth / 2 + config.shoulderWidth + config.wallThickness / 2;
  const neonColors = [config.colors.neonPrimary, config.colors.neonSecondary];
  for (const [index, side] of [-1, 1].entries()) {
    const neon = new THREE.Mesh(
      createRibbonGeometry(
        curve,
        config.roadSamples,
        side * neonOffset,
        0.06,
        config.wallHeight + 0.02,
        length,
      ),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(neonColors[index] ?? config.colors.neonPrimary)
          .multiplyScalar(0.82),
        toneMapped: false,
      }),
    );
    group.add(neon);
  }

  // --- Start / finish line -------------------------------------------------
  const startPoint = curve.getPointAt(0);
  const startTangent = curve.getTangentAt(0).setY(0).normalize();
  const startLineGeometry = new THREE.PlaneGeometry(config.roadWidth - 0.6, 2.4);
  startLineGeometry.rotateX(-Math.PI / 2);
  const startLine = new THREE.Mesh(
    startLineGeometry,
    new THREE.MeshStandardMaterial({
      map: createStartLineTexture(),
      roughness: 0.8,
    }),
  );
  startLine.position.set(startPoint.x, START_LINE_Y, startPoint.z);
  startLine.rotation.y = Math.atan2(startTangent.x, startTangent.z);
  startLine.receiveShadow = true;
  group.add(startLine);

  // --- Guard walls ---------------------------------------------------------
  const wallTransforms = buildWalls(world, curve, config, length);
  const wallMesh = createWallMesh(wallTransforms, config);
  group.add(wallMesh);

  // --- Neon city environment ----------------------------------------------
  const update = addNeonCity(group, path, config) ?? (() => {});

  // --- Checkpoint markers and start gantry ---------------------------------
  addCheckpointMarkers(group, path, config);

  // --- Starting grid -------------------------------------------------------
  const spawnPoints = buildSpawnPoints(curve, config, length, spawnHeight);

  return { group, path, spawnPoints, update };
}

// Creates a flat ribbon that follows the curve at a lateral offset.
function createRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  samples: number,
  offset: number,
  width: number,
  y: number,
  length: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const point = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const left = new THREE.Vector3();
  const right = new THREE.Vector3();
  const half = width / 2;

  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const wrapped = t % 1;

    curve.getPointAt(wrapped, point);
    curve.getTangentAt(wrapped, tangent);
    side.set(-tangent.z, 0, tangent.x).normalize();

    left.copy(point).addScaledVector(side, offset + half);
    right.copy(point).addScaledVector(side, offset - half);

    positions.push(left.x, y, left.z, right.x, y, right.z);

    const v = (t * length) / 8;
    uvs.push(0, v, 1, v);

    if (i < samples) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Counter-clockwise when viewed from above so normals point up.
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function addCenterDashes(
  group: THREE.Group,
  curve: THREE.CatmullRomCurve3,
  config: TrackConfig,
  length: number,
): void {
  const spacing = 9;
  const count = Math.max(1, Math.floor(length / spacing));
  const geometry = new THREE.BoxGeometry(0.16, 0.015, 2.5);
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(config.colors.line).multiplyScalar(0.7),
    transparent: true,
    opacity: 0.55,
    toneMapped: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count * 2);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const point = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  let index = 0;

  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    curve.getPointAt(t, point);
    curve.getTangentAt(t, tangent).setY(0).normalize();
    side.set(-tangent.z, 0, tangent.x);
    quaternion.setFromAxisAngle(UP, Math.atan2(tangent.x, tangent.z));

    for (const lane of [-1, 1]) {
      const position = point.clone().addScaledVector(side, lane * 2.6);
      position.y = LINE_Y + 0.002;
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
      index += 1;
    }
  }

  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  group.add(mesh);
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create an asphalt texture');

  context.fillStyle = '#9aa0a8';
  context.fillRect(0, 0, canvas.width, canvas.height);

  const random = mulberry32(9311);
  for (let i = 0; i < 5200; i += 1) {
    const shade = Math.floor(60 + random() * 120);
    context.fillStyle = `rgba(${shade}, ${shade}, ${shade + 4}, ${0.08 + random() * 0.18})`;
    const size = random() < 0.85 ? 1 : 2;
    context.fillRect(random() * canvas.width, random() * canvas.height, size, size);
  }

  context.strokeStyle = 'rgba(40, 44, 50, 0.35)';
  context.lineWidth = 1;
  for (let i = 0; i < 14; i += 1) {
    context.beginPath();
    const startX = random() * canvas.width;
    const startY = random() * canvas.height;
    context.moveTo(startX, startY);
    context.lineTo(startX + (random() - 0.5) * 80, startY + (random() - 0.5) * 80);
    context.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let result = value;
    result = Math.imul(result ^ (result >>> 15), result | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

function createStartLineTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create a 2D canvas for the start line');

  const cell = 16;
  for (let y = 0; y < canvas.height / cell; y += 1) {
    for (let x = 0; x < canvas.width / cell; x += 1) {
      context.fillStyle = (x + y) % 2 === 0 ? '#f5f5f5' : '#101010';
      context.fillRect(x * cell, y * cell, cell, cell);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Walls are visualised with one InstancedMesh (cheap draw calls) but each
// segment still gets its own static collider so the car cannot leave the track.
function buildWalls(
  world: RAPIER.World,
  curve: THREE.CatmullRomCurve3,
  config: TrackConfig,
  length: number,
): WallTransform[] {
  const segments = Math.max(4, Math.ceil(length / config.wallSpacing));
  const wallOffset =
    config.roadWidth / 2 + config.shoulderWidth + config.wallThickness / 2;

  const wallBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const transforms: WallTransform[] = [];
  const quaternion = new THREE.Quaternion();

  for (const sideSign of [-1, 1]) {
    for (let i = 0; i < segments; i += 1) {
      const t0 = i / segments;
      const t1 = ((i + 1) / segments) % 1;

      const p0 = curve.getPointAt(t0);
      const p1 = curve.getPointAt(t1);
      const tangent0 = curve.getTangentAt(t0);
      const tangent1 = curve.getTangentAt(t1);

      const side0 = new THREE.Vector3(-tangent0.z, 0, tangent0.x).normalize();
      const side1 = new THREE.Vector3(-tangent1.z, 0, tangent1.x).normalize();

      const a = p0.clone().addScaledVector(side0, wallOffset * sideSign);
      const b = p1.clone().addScaledVector(side1, wallOffset * sideSign);
      const middle = a.clone().add(b).multiplyScalar(0.5);

      const direction = b.clone().sub(a);
      const segmentLength = direction.length() + 0.15;
      direction.normalize();

      const yaw = Math.atan2(direction.x, direction.z);
      quaternion.setFromAxisAngle(UP, yaw);

      transforms.push({
        position: new THREE.Vector3(middle.x, config.wallHeight / 2, middle.z),
        yaw,
        length: segmentLength,
      });

      world.createCollider(
        RAPIER.ColliderDesc.cuboid(
          config.wallThickness / 2,
          config.wallHeight / 2,
          segmentLength / 2,
        )
          .setTranslation(middle.x, config.wallHeight / 2, middle.z)
          .setRotation({
            x: quaternion.x,
            y: quaternion.y,
            z: quaternion.z,
            w: quaternion.w,
          })
          .setFriction(0.2)
          .setRestitution(0.1),
        wallBody,
      );
    }
  }

  return transforms;
}

function createWallMesh(
  transforms: WallTransform[],
  config: TrackConfig,
): THREE.InstancedMesh {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.55,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();

  transforms.forEach((item, index) => {
    quaternion.setFromAxisAngle(UP, item.yaw);
    scale.set(config.wallThickness, config.wallHeight, item.length);
    matrix.compose(item.position, quaternion, scale);
    mesh.setMatrixAt(index, matrix);

    color.set(index % 4 === 0 ? config.colors.wallAccent : config.colors.wall);
    mesh.setColorAt(index, color);
  });

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The instances span the whole track, so the default unit-box bounds would cull it.
  mesh.frustumCulled = false;

  return mesh;
}

function buildSpawnPoints(
  curve: THREE.CatmullRomCurve3,
  config: TrackConfig,
  length: number,
  spawnHeight: number,
): SpawnPoint[] {
  const spawnPoints: SpawnPoint[] = [];
  const { rows, columns, startOffset, rowSpacing, columnSpacing } = config.spawn;

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const distance = startOffset + row * rowSpacing;
      const lateral = (column - (columns - 1) / 2) * columnSpacing;
      const t = (((1 - distance / length) % 1) + 1) % 1;

      const point = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).setY(0).normalize();
      const side = new THREE.Vector3(-tangent.z, 0, tangent.x);
      point.addScaledVector(side, lateral);

      spawnPoints.push({
        position: new THREE.Vector3(point.x, spawnHeight, point.z),
        yaw: Math.atan2(tangent.x, tangent.z),
      });
    }
  }

  return spawnPoints;
}

// Checkpoint 0 is the start/finish line and gets a full gantry. The other
// checkpoints get a subtle glowing line and two posts outside the walls. These
// are purely visual: lap logic uses the checkpoint data on TrackPath.
function addCheckpointMarkers(
  group: THREE.Group,
  path: TrackPath,
  config: TrackConfig,
): void {
  const postGeometry = new THREE.BoxGeometry(0.22, 1.8, 0.22);
  const postMaterial = new THREE.MeshStandardMaterial({
    color: 0x0b2b36,
    emissive: config.colors.neonPrimary,
    emissiveIntensity: 2.6,
    roughness: 0.35,
    metalness: 0.3,
  });
  const lineGeometry = new THREE.BoxGeometry(config.roadWidth - 1.2, 0.02, 0.35);
  const primaryLine = new THREE.MeshBasicMaterial({
    color: new THREE.Color(config.colors.neonPrimary).multiplyScalar(1.8),
    transparent: true,
    opacity: 0.55,
    toneMapped: false,
  });
  const secondaryLine = new THREE.MeshBasicMaterial({
    color: new THREE.Color(config.colors.neonSecondary).multiplyScalar(1.8),
    transparent: true,
    opacity: 0.45,
    toneMapped: false,
  });

  const postOffset = config.roadWidth / 2 + config.shoulderWidth + 0.9;

  for (const checkpoint of path.checkpoints) {
    if (checkpoint.index === 0) continue;

    const yaw = Math.atan2(checkpoint.forward.x, checkpoint.forward.z);

    const line = new THREE.Mesh(
      lineGeometry,
      checkpoint.index % 2 === 0 ? primaryLine : secondaryLine,
    );
    line.position.set(checkpoint.position.x, 0.06, checkpoint.position.z);
    line.rotation.y = yaw;
    group.add(line);

    for (const sideSign of [-1, 1]) {
      const post = new THREE.Mesh(postGeometry, postMaterial);
      post.position
        .copy(checkpoint.position)
        .addScaledVector(checkpoint.side, postOffset * sideSign);
      post.position.y = 0.9;
      post.rotation.y = yaw;
      post.castShadow = true;
      group.add(post);
    }
  }

  addStartGantry(group, path.checkpoints[0], config);
}

function addStartGantry(
  group: THREE.Group,
  checkpoint: Checkpoint | undefined,
  config: TrackConfig,
): void {
  if (!checkpoint) return;

  const yaw = Math.atan2(checkpoint.forward.x, checkpoint.forward.z);
  const offset = config.roadWidth / 2 + config.shoulderWidth + 1.2;
  const postHeight = 5.2;

  const metalMaterial = new THREE.MeshStandardMaterial({
    color: config.colors.wall,
    emissive: config.colors.neonSecondary,
    emissiveIntensity: 0.18,
    roughness: 0.45,
    metalness: 0.5,
  });
  const postGeometry = new THREE.BoxGeometry(0.45, postHeight, 0.45);

  for (const sideSign of [-1, 1]) {
    const post = new THREE.Mesh(postGeometry, metalMaterial);
    post.position
      .copy(checkpoint.position)
      .addScaledVector(checkpoint.side, offset * sideSign);
    post.position.y = postHeight / 2;
    post.rotation.y = yaw;
    post.castShadow = true;
    group.add(post);
  }

  const beam = new THREE.Mesh(
    new THREE.BoxGeometry(offset * 2 + 0.45, 0.45, 0.5),
    metalMaterial,
  );
  beam.position.set(checkpoint.position.x, postHeight - 0.25, checkpoint.position.z);
  beam.rotation.y = yaw;
  beam.castShadow = true;
  group.add(beam);

  const bannerTexture = createBannerTexture();
  if (!bannerTexture) return;

  // The banner faces the cars approaching the line (normal points backwards).
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(config.roadWidth * 0.8, 1.05),
    new THREE.MeshBasicMaterial({ map: bannerTexture, toneMapped: false }),
  );
  banner.position.set(checkpoint.position.x, postHeight - 1.05, checkpoint.position.z);
  banner.rotation.y = yaw + Math.PI;
  group.add(banner);
}

function createBannerTexture(): THREE.CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;

  const context = canvas.getContext('2d');
  if (!context) return null;

  const gradient = context.createLinearGradient(0, 0, canvas.width, 0);
  gradient.addColorStop(0, '#07111f');
  gradient.addColorStop(0.5, '#0c2038');
  gradient.addColorStop(1, '#07111f');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.strokeStyle = '#ff2d95';
  context.lineWidth = 8;
  context.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

  context.fillStyle = '#19c3ff';
  context.font = '800 46px "Segoe UI", system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText('NEON DOCKS', canvas.width / 2, canvas.height / 2 - 2);

  context.fillStyle = 'rgba(255, 45, 149, 0.9)';
  context.font = '700 17px "Segoe UI", system-ui, sans-serif';
  context.fillText('TAZBLUR CIRCUIT', canvas.width / 2, canvas.height - 20);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
