import * as THREE from 'three';
import type { TrackConfig } from '../config/types';
import { createGlowTexture } from '../core/glow';
import type { TrackPath } from './TrackPath';

const UP = new THREE.Vector3(0, 1, 0);

const CROWD_COLORS = [
  '#ff4d4d',
  '#ffd166',
  '#2ee6c5',
  '#47d7ff',
  '#f4a261',
  '#dfe8ee',
  '#b06bff',
  '#a8ff3e',
];

const FIREWORK_COLORS = [
  '#ff4d7a',
  '#ffd166',
  '#47d7ff',
  '#b06bff',
  '#2ee6c5',
  '#ff7a1a',
  '#f4f2ff',
];

// Builds the dusk city that surrounds the circuit: skyline, lit towers,
// grandstands, corner chevrons, sponsor boards and an animated firework show.
export function addNeonCity(
  group: THREE.Group,
  path: TrackPath,
  config: TrackConfig,
): (dt: number) => void {
  addSky(group, config);
  addSunGlow(group);
  addSkyline(group, path, config);
  addBuildings(group, path, config);
  addStreetLights(group, path, config);
  addGrandstands(group, path);
  addChevrons(group, path);
  addBanners(group, path, config);

  const fireworks = new Fireworks(group, path);
  return (dt) => fireworks.update(dt);
}

function addSky(group: THREE.Group, config: TrackConfig): void {
  const texture = createSkyTexture(config.colors.skyTop, config.colors.skyBottom);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(840, 40, 24),
    new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  sky.name = 'dusk-sky';
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  group.add(sky);
}

function createSkyTexture(top: string, bottom: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create the dusk sky texture');

  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, top);
  gradient.addColorStop(0.34, '#274a73');
  gradient.addColorStop(0.58, bottom);
  gradient.addColorStop(0.68, '#b8ccd8');
  gradient.addColorStop(0.76, '#5b748c');
  gradient.addColorStop(1, '#070b12');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const random = mulberry32(2077);

  for (let i = 0; i < 220; i += 1) {
    const x = random() * canvas.width;
    const y = random() * 260;
    const radius = random() < 0.9 ? 0.9 : 1.8;
    context.globalAlpha = 0.2 + random() * 0.55;
    context.fillStyle = random() < 0.25 ? '#bfe8ff' : '#eef7ff';
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;

  const warmBand = context.createLinearGradient(0, 500, 0, 760);
  warmBand.addColorStop(0, 'rgba(255, 160, 120, 0)');
  warmBand.addColorStop(0.5, 'rgba(255, 150, 120, 0.16)');
  warmBand.addColorStop(1, 'rgba(255, 190, 150, 0)');
  context.fillStyle = warmBand;
  context.fillRect(0, 500, canvas.width, 260);

  for (let i = 0; i < 46; i += 1) {
    const x = random() * canvas.width;
    const y = 180 + random() * 380;
    const width = 90 + random() * 280;
    const height = 12 + random() * 34;
    context.globalAlpha = 0.04 + random() * 0.1;
    context.fillStyle = random() < 0.5 ? '#e8f3ff' : '#9db4c8';
    context.beginPath();
    context.ellipse(x, y, width, height, 0, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;

  // Distant skyline silhouette along the horizon line.
  context.fillStyle = '#0d1725';
  let cursor = 0;
  while (cursor < canvas.width) {
    const width = 18 + random() * 54;
    const height = 24 + Math.pow(random(), 1.5) * 120;
    context.fillRect(cursor, 760 - height, width, height);
    if (random() < 0.12) {
      context.fillStyle = 'rgba(140, 200, 255, 0.5)';
      context.fillRect(cursor + width * 0.45, 760 - height - 3, 2, 3);
      context.fillStyle = '#0d1725';
    }
    cursor += width + 3 + random() * 12;
  }

  const haze = context.createLinearGradient(0, 680, 0, 900);
  haze.addColorStop(0, 'rgba(80, 110, 140, 0)');
  haze.addColorStop(1, 'rgba(18, 26, 38, 0.9)');
  context.fillStyle = haze;
  context.fillRect(0, 680, canvas.width, 220);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function addSunGlow(group: THREE.Group): void {
  const texture = createGlowTexture(
    'rgba(225, 240, 255, 0.9)',
    'rgba(150, 190, 255, 0)',
    256,
  );
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      color: 0xd7e9ff,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  glow.position.set(-360, 210, -600);
  glow.scale.setScalar(260);
  group.add(glow);
}

function addSkyline(
  group: THREE.Group,
  path: TrackPath,
  config: TrackConfig,
): void {
  const center = trackCenter(path);
  const random = mulberry32(4517);
  const count = 150;
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const color = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + random() * 0.05;
    const radius = 390 + random() * 170;
    const width = 16 + random() * 34;
    const depth = 14 + random() * 28;
    const height = 22 + Math.pow(random(), 1.4) * 118;
    position.set(
      center.x + Math.cos(angle) * radius,
      height / 2 - 2,
      center.z + Math.sin(angle) * radius,
    );
    quaternion.setFromAxisAngle(UP, random() * Math.PI);
    scale.set(width, height, depth);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);

    color
      .set(config.colors.building)
      .lerp(new THREE.Color(config.colors.buildingLit), 0.18 + random() * 0.4)
      .multiplyScalar(0.65 + random() * 0.25);
    mesh.setColorAt(i, color);
  }

  mesh.name = 'distant-skyline';
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  group.add(mesh);
}

function addBuildings(
  group: THREE.Group,
  path: TrackPath,
  config: TrackConfig,
): void {
  const variants = [
    createBuildingMaterial(config, 'rgba(190, 225, 255, 1)', '#ffd9a0', 11),
    createBuildingMaterial(config, 'rgba(255, 150, 205, 1)', '#9ee8ff', 29),
    createBuildingMaterial(config, 'rgba(255, 224, 170, 1)', '#77d4ff', 71),
  ];

  const buckets: THREE.Matrix4[][] = [[], [], []];
  const colors: THREE.Color[][] = [[], [], []];
  const random = mulberry32(4903);

  const step = Math.max(12, Math.floor(path.samples.length / 30));
  const directions = [-1, 1];

  for (let i = 0; i < path.samples.length; i += step) {
    const sample = path.samples[i];
    if (!sample) continue;

    const yaw = Math.atan2(sample.forward.x, sample.forward.z);

    for (const sideSign of directions) {
      if (random() < 0.2) continue;

      const rows = random() < 0.32 ? 2 : 1;
      for (let row = 0; row < rows; row += 1) {
        const offset =
          62 +
          row * 70 +
          random() * (row === 0 ? 30 : 54);

        const width = 8 + random() * 14;
        const depth = 8 + random() * 12;
        const height =
          row === 0
            ? 10 + Math.pow(random(), 1.5) * 40
            : 28 + Math.pow(random(), 1.2) * 72;

        const jitter = (random() - 0.5) * 18;
        const position = sample.position
          .clone()
          .addScaledVector(sample.side, sideSign * offset)
          .addScaledVector(sample.forward, jitter);

        const variant = Math.floor(random() * buckets.length);
        const bucket = buckets[variant];
        const colorBucket = colors[variant];
        if (!bucket || !colorBucket) continue;

        const matrix = new THREE.Matrix4();
        const quaternion = new THREE.Quaternion().setFromAxisAngle(
          UP,
          yaw + (random() - 0.5) * 0.14,
        );
        matrix.compose(
          new THREE.Vector3(position.x, height / 2, position.z),
          quaternion,
          new THREE.Vector3(width, height, depth),
        );
        bucket.push(matrix);

        const tint = 0.35 + random() * 0.5;
        const neonTint =
          random() < 0.08 ? new THREE.Color(config.colors.neonSecondary) : null;
        const color = neonTint
          ? neonTint.multiplyScalar(0.22 + random() * 0.16)
          : new THREE.Color(config.colors.building).lerp(
              new THREE.Color(config.colors.buildingLit),
              tint,
            );
        colorBucket.push(color);
      }
    }
  }

  const geometry = new THREE.BoxGeometry(1, 1, 1);

  buckets.forEach((bucket, index) => {
    const material = variants[index];
    if (!material || bucket.length === 0) return;

    const mesh = new THREE.InstancedMesh(geometry, material, bucket.length);
    mesh.name = `city-buildings-${index}`;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    const colorBucket = colors[index];
    bucket.forEach((matrix, itemIndex) => {
      mesh.setMatrixAt(itemIndex, matrix);
      const color = colorBucket?.[itemIndex];
      if (color) mesh.setColorAt(itemIndex, color);
    });

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  });
}

function createBuildingMaterial(
  config: TrackConfig,
  litColor: string,
  warmColor: string,
  seed: number,
): THREE.MeshStandardMaterial {
  const texture = createWindowsTexture(litColor, warmColor, seed);
  return new THREE.MeshStandardMaterial({
    map: texture,
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: 0.72,
    color: new THREE.Color(config.colors.building).multiplyScalar(2.1),
    roughness: 0.82,
    metalness: 0.18,
  });
}

function createWindowsTexture(
  litColor: string,
  warmColor: string,
  seed: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create a building texture');

  context.fillStyle = '#050a12';
  context.fillRect(0, 0, canvas.width, canvas.height);

  const random = mulberry32(seed);
  const columns = 7;
  const rows = 18;
  const cellWidth = canvas.width / columns;
  const cellHeight = canvas.height / rows;

  for (let row = 0; row < rows; row += 1) {
    context.fillStyle = 'rgba(64, 88, 124, 0.2)';
    context.fillRect(0, row * cellHeight, canvas.width, 1);

    for (let column = 0; column < columns; column += 1) {
      const lit = random() < 0.46;
      if (!lit) continue;

      const windowWidth = cellWidth * (0.42 + random() * 0.24);
      const windowHeight = cellHeight * (0.36 + random() * 0.2);
      const x = column * cellWidth + (cellWidth - windowWidth) / 2;
      const y = row * cellHeight + (cellHeight - windowHeight) / 2;

      context.globalAlpha = 0.45 + random() * 0.5;
      context.fillStyle = random() < 0.3 ? warmColor : litColor;
      context.fillRect(x, y, windowWidth, windowHeight);
    }
  }

  context.globalAlpha = 1;
  context.fillStyle = 'rgba(0, 0, 0, 0.25)';
  for (let row = 0; row < rows; row += 3) {
    context.fillRect(0, row * cellHeight + cellHeight * 0.78, canvas.width, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  return texture;
}

function addStreetLights(
  group: THREE.Group,
  path: TrackPath,
  config: TrackConfig,
): void {
  const wallOffset =
    path.roadWidth / 2 + path.shoulderWidth + 1.8;

  const poleStep = Math.max(8, Math.floor(path.samples.length / 46));
  const poleMatrices: THREE.Matrix4[] = [];
  const bulbPositions: number[] = [];
  const bulbColors: number[] = [];
  const warm = new THREE.Color(0xffd9a0);
  const cool = new THREE.Color(config.colors.neonPrimary);

  const random = mulberry32(8128);

  for (let i = 0; i < path.samples.length; i += poleStep) {
    const sample = path.samples[i];
    if (!sample) continue;

    const yaw = Math.atan2(sample.forward.x, sample.forward.z);

    for (const sideSign of [-1, 1]) {
      const position = sample.position
        .clone()
        .addScaledVector(sample.side, sideSign * wallOffset);

      const matrix = new THREE.Matrix4();
      matrix.compose(
        new THREE.Vector3(position.x, 3.2, position.z),
        new THREE.Quaternion().setFromAxisAngle(UP, yaw),
        new THREE.Vector3(0.12, 6.4, 0.12),
      );
      poleMatrices.push(matrix);

      const color = i % (poleStep * 4) === 0 ? cool : warm;
      bulbPositions.push(position.x, 6.4, position.z);
      bulbColors.push(color.r, color.g, color.b);
    }
  }

  const poles = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0x1b2434,
      roughness: 0.45,
      metalness: 0.65,
    }),
    poleMatrices.length,
  );
  poles.name = 'street-light-poles';
  poles.frustumCulled = false;
  poleMatrices.forEach((matrix, index) => poles.setMatrixAt(index, matrix));
  poles.instanceMatrix.needsUpdate = true;
  group.add(poles);

  const bulbGeometry = new THREE.BufferGeometry();
  bulbGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(bulbPositions, 3),
  );
  bulbGeometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(bulbColors, 3),
  );
  const bulbs = new THREE.Points(
    bulbGeometry,
    new THREE.PointsMaterial({
      size: 1.6,
      map: createGlowTexture(
        'rgba(255,255,255,0.95)',
        'rgba(255,255,255,0)',
        64,
      ),
      transparent: true,
      opacity: 0.8,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      toneMapped: false,
    }),
  );
  bulbs.name = 'street-light-bulbs';
  bulbs.frustumCulled = false;
  group.add(bulbs);

  addLightStrings(group, path, random);
}

function addLightStrings(
  group: THREE.Group,
  path: TrackPath,
  random: () => number,
): void {
  const offset = path.roadWidth / 2 + path.shoulderWidth + 1.8;
  const step = Math.max(24, Math.floor(path.samples.length / 12));
  const bulbPositions: number[] = [];
  const bulbColors: number[] = [];
  const warm = new THREE.Color(0xffd9a0);

  let strings = 0;
  for (let i = 4; i < path.samples.length; i += step) {
    const sample = path.samples[i];
    if (!sample) continue;

    const left = sample.position
      .clone()
      .addScaledVector(sample.side, -offset);
    const right = sample.position
      .clone()
      .addScaledVector(sample.side, offset);

    const start = new THREE.Vector3(left.x, 6.1, left.z);
    const end = new THREE.Vector3(right.x, 6.1, right.z);
    const middle = start.clone().lerp(end, 0.5);
    middle.y -= 1.35;

    const curve = new THREE.QuadraticBezierCurve3(start, middle, end);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 14, 0.025, 3, false),
      new THREE.MeshBasicMaterial({
        color: warm.clone().multiplyScalar(0.8),
        transparent: true,
        opacity: 0.55,
        toneMapped: false,
      }),
    );
    tube.name = 'light-string';
    group.add(tube);

    const bulbCount = 11;
    for (let bulb = 1; bulb < bulbCount; bulb += 1) {
      const point = curve.getPoint(bulb / bulbCount);
      bulbPositions.push(point.x, point.y, point.z);
      const intensity = 0.55 + random() * 0.45;
      bulbColors.push(warm.r * intensity, warm.g * intensity, warm.b * intensity);
    }
    strings += 1;
    if (strings >= 14) break;
  }

  if (bulbPositions.length === 0) return;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(bulbPositions, 3),
  );
  geometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(bulbColors, 3),
  );

  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 0.55,
      map: createGlowTexture(
        'rgba(255, 240, 210, 1)',
        'rgba(255, 190, 110, 0)',
        64,
      ),
      transparent: true,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      toneMapped: false,
    }),
  );
  points.name = 'light-string-bulbs';
  points.frustumCulled = false;
  group.add(points);
}

function addGrandstands(group: THREE.Group, path: TrackPath): void {
  const random = mulberry32(3349);
  const wallOffset = path.roadWidth / 2 + path.shoulderWidth + 0.3;
  const step = Math.max(18, Math.floor(path.samples.length / 20));

  const standMatrices: THREE.Matrix4[] = [];
  const crowdPositions: number[] = [];
  const crowdColors: number[] = [];
  const color = new THREE.Color();
  const quaternion = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();

  for (let i = 0; i < path.samples.length; i += step) {
    const sample = path.samples[i];
    if (!sample) continue;

    const yaw = Math.atan2(sample.forward.x, sample.forward.z);
    quaternion.setFromAxisAngle(UP, yaw);

    for (const sideSign of [-1, 1]) {
      if (random() < 0.18) continue;

      const length = 12 + random() * 8;
      const depth = 4.4;
      const height = 2.1 + random() * 0.9;
      const offset = wallOffset + 4.2 + random() * 2.6;
      const center = sample.position
        .clone()
        .addScaledVector(sample.side, sideSign * offset);

      matrix.compose(
        new THREE.Vector3(center.x, height / 2, center.z),
        quaternion,
        new THREE.Vector3(depth, height, length),
      );
      standMatrices.push(matrix.clone());

      const seats = 20;
      for (let row = 0; row < 3; row += 1) {
        for (let seat = 0; seat < seats; seat += 1) {
          if (random() < 0.16) continue;
          const along = (seat / (seats - 1) - 0.5) * (length - 1.2);
          const across = sideSign * (-1.35 + row * 1.15);
          const point = center
            .clone()
            .addScaledVector(sample.forward, along)
            .addScaledVector(sample.side, across);
          crowdPositions.push(
            point.x + (random() - 0.5) * 0.25,
            height + 0.28 + row * 0.36 + random() * 0.18,
            point.z + (random() - 0.5) * 0.25,
          );
          color.set(CROWD_COLORS[Math.floor(random() * CROWD_COLORS.length)] ?? '#ffffff');
          const glow = 0.55 + random() * 0.45;
          crowdColors.push(color.r * glow, color.g * glow, color.b * glow);
        }
      }
    }
  }

  if (standMatrices.length > 0) {
    const stands = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        color: 0x2a3540,
        roughness: 0.9,
        metalness: 0.15,
      }),
      standMatrices.length,
    );
    standMatrices.forEach((item, index) => stands.setMatrixAt(index, item));
    stands.instanceMatrix.needsUpdate = true;
    stands.frustumCulled = false;
    stands.receiveShadow = true;
    stands.name = 'grandstands';
    group.add(stands);
  }

  if (crowdPositions.length === 0) return;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(crowdPositions, 3),
  );
  geometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(crowdColors, 3),
  );
  const crowd = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 0.38,
      map: createGlowTexture(
        'rgba(255,255,255,1)',
        'rgba(255,255,255,0)',
        64,
      ),
      transparent: true,
      opacity: 0.92,
      vertexColors: true,
      depthWrite: false,
      sizeAttenuation: true,
      toneMapped: false,
    }),
  );
  crowd.name = 'crowd';
  crowd.frustumCulled = false;
  group.add(crowd);
}

function addChevrons(group: THREE.Group, path: TrackPath): void {
  const rightTexture = createChevronTexture(1);
  const leftTexture = createChevronTexture(-1);
  const rightMaterial = new THREE.MeshBasicMaterial({
    map: rightTexture,
    toneMapped: false,
  });
  const leftMaterial = new THREE.MeshBasicMaterial({
    map: leftTexture,
    toneMapped: false,
  });
  const postMaterial = new THREE.MeshStandardMaterial({
    color: 0x202a33,
    roughness: 0.6,
    metalness: 0.5,
  });
  const boardGeometry = new THREE.PlaneGeometry(3.4, 1.7);
  const postGeometry = new THREE.BoxGeometry(0.12, 1.4, 0.12);

  const step = Math.max(24, Math.floor(path.samples.length / 18));
  const wallOffset = path.roadWidth / 2 + path.shoulderWidth + 1.15;

  let index = 0;
  for (let i = 0; i < path.samples.length; i += step) {
    const sample = path.samples[i];
    const ahead = path.samples[(i + step) % path.samples.length];
    if (!sample || !ahead) continue;

    const turn =
      sample.forward.x * ahead.forward.z - sample.forward.z * ahead.forward.x;
    const sideSign = index % 2 === 0 ? -1 : 1;
    const yaw = Math.atan2(sample.forward.x, sample.forward.z);
    const position = sample.position
      .clone()
      .addScaledVector(sample.side, sideSign * wallOffset);

    const board = new THREE.Mesh(
      boardGeometry,
      turn >= 0 ? rightMaterial : leftMaterial,
    );
    board.position.set(position.x, 2.15, position.z);
    board.rotation.y = yaw + Math.PI;
    board.castShadow = true;
    group.add(board);

    for (const postSide of [-1, 1]) {
      const post = new THREE.Mesh(postGeometry, postMaterial);
      post.position
        .copy(position)
        .addScaledVector(sample.forward, postSide * 1.2);
      post.position.y = 0.7;
      post.rotation.y = yaw;
      group.add(post);
    }

    index += 1;
  }
}

function createChevronTexture(direction: 1 | -1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create a chevron texture');

  const background = context.createLinearGradient(0, 0, 0, canvas.height);
  background.addColorStop(0, '#0c1722');
  background.addColorStop(1, '#050a11');
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.strokeStyle = 'rgba(120, 210, 255, 0.65)';
  context.lineWidth = 10;
  context.strokeRect(5, 5, canvas.width - 10, canvas.height - 10);

  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  context.scale(direction, 1);
  context.strokeStyle = '#f4fbff';
  context.lineWidth = 34;
  context.lineJoin = 'miter';
  context.lineCap = 'butt';
  context.shadowColor = 'rgba(120, 220, 255, 0.9)';
  context.shadowBlur = 18;
  for (let i = 0; i < 3; i += 1) {
    const offset = -110 + i * 110;
    context.beginPath();
    context.moveTo(offset - 38, -74);
    context.lineTo(offset + 38, 0);
    context.lineTo(offset - 38, 74);
    context.stroke();
  }
  context.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function addBanners(
  group: THREE.Group,
  path: TrackPath,
  config: TrackConfig,
): void {
  const labels = [
    ['TAZBLUR', '#36d6ff'],
    ['NITRO', '#a8ff3e'],
    ['BLUR', '#ff7a1a'],
    ['BOOST', '#47d7ff'],
    ['NEON DOCKS', '#ff2d95'],
    ['SURGE', '#ffd166'],
    ['APEX', '#2ee6c5'],
    ['OVERDRIVE', '#b06bff'],
  ] as const;

  const wallOffset = path.roadWidth / 2 + path.shoulderWidth + 0.32;
  const step = Math.max(40, Math.floor(path.samples.length / 10));
  const geometry = new THREE.PlaneGeometry(7.2, 1.35);

  let index = 0;
  for (let i = 0; i < path.samples.length; i += step) {
    const sample = path.samples[i];
    if (!sample) continue;

    const [label, color] = labels[index % labels.length] ?? labels[0];
    const texture = createSponsorTexture(label, color, config.colors.road);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const sideSign = index % 2 === 0 ? 1 : -1;
    const position = sample.position
      .clone()
      .addScaledVector(sample.side, sideSign * wallOffset);
    const normalX = sideSign * sample.forward.z;
    const normalZ = -sideSign * sample.forward.x;

    const banner = new THREE.Mesh(geometry, material);
    banner.position.set(position.x, 1.55, position.z);
    banner.rotation.y = Math.atan2(normalX, normalZ);
    group.add(banner);

    index += 1;
  }
}

function createSponsorTexture(
  label: string,
  color: string,
  roadColor: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create a sponsor texture');

  context.fillStyle = '#060c14';
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, 7);
  context.fillRect(0, canvas.height - 7, canvas.width, 7);
  context.globalAlpha = 0.18;
  context.fillStyle = roadColor;
  context.fillRect(0, 7, canvas.width, canvas.height - 14);
  context.globalAlpha = 1;

  context.fillStyle = color;
  context.font = '800 44px "Bahnschrift", "Segoe UI", system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.shadowColor = color;
  context.shadowBlur = 14;
  context.fillText(label, canvas.width / 2, canvas.height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

interface FireworkBurst {
  origin: THREE.Vector3;
  age: number;
  duration: number;
  color: THREE.Color;
  directions: Float32Array;
  speeds: Float32Array;
}

class Fireworks {
  private readonly points: THREE.Points;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly bursts: FireworkBurst[] = [];
  private readonly center: THREE.Vector3;
  private readonly random = mulberry32(7717);
  private readonly perBurst = 84;
  private readonly maxBursts = 7;

  constructor(group: THREE.Group, path: TrackPath) {
    this.center = trackCenter(path);
    this.positions = new Float32Array(this.maxBursts * this.perBurst * 3);
    this.colors = new Float32Array(this.maxBursts * this.perBurst * 3);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3),
    );
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    this.points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size: 5.4,
        map: createGlowTexture(
          'rgba(255,255,255,1)',
          'rgba(255,255,255,0)',
          64,
        ),
        transparent: true,
        opacity: 0.95,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
        toneMapped: false,
      }),
    );
    this.points.name = 'fireworks';
    this.points.frustumCulled = false;
    group.add(this.points);

    for (let i = 0; i < this.maxBursts; i += 1) {
      const burst: FireworkBurst = {
        origin: new THREE.Vector3(),
        age: 0,
        duration: 1,
        color: new THREE.Color(),
        directions: new Float32Array(this.perBurst * 3),
        speeds: new Float32Array(this.perBurst),
      };
      this.bursts.push(burst);
      this.spawn(burst, this.random() * 3.2);
    }
  }

  update(dt: number): void {
    const positionAttr = this.points.geometry.getAttribute(
      'position',
    ) as THREE.BufferAttribute;
    const colorAttr = this.points.geometry.getAttribute(
      'color',
    ) as THREE.BufferAttribute;

    this.bursts.forEach((burst, burstIndex) => {
      burst.age += dt;
      if (burst.age > burst.duration + 0.4) {
        this.spawn(burst, 0);
      }

      const fade = Math.max(0, 1 - burst.age / burst.duration);
      const drag = (1 - Math.exp(-burst.age * 1.15)) / 1.15;

      for (let particle = 0; particle < this.perBurst; particle += 1) {
        const index = (burstIndex * this.perBurst + particle) * 3;
        const dirIndex = particle * 3;

        const dx = burst.directions[dirIndex] ?? 0;
        const dy = burst.directions[dirIndex + 1] ?? 0;
        const dz = burst.directions[dirIndex + 2] ?? 0;
        const speed = burst.speeds[particle] ?? 0;
        const fall = -5.4 * burst.age * burst.age;

        this.positions[index] = burst.origin.x + dx * speed * drag;
        this.positions[index + 1] =
          burst.origin.y + dy * speed * drag + fall;
        this.positions[index + 2] = burst.origin.z + dz * speed * drag;

        const flicker =
          0.7 + 0.3 * Math.sin(burst.age * 19 + particle * 1.7);
        const intensity = fade * fade * flicker;
        this.colors[index] = burst.color.r * intensity;
        this.colors[index + 1] = burst.color.g * intensity;
        this.colors[index + 2] = burst.color.b * intensity;
      }
    });

    positionAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;
  }

  private spawn(burst: FireworkBurst, initialAge: number): void {
    const angle = this.random() * Math.PI * 2;
    const radius = 190 + this.random() * 210;
    burst.origin.set(
      this.center.x + Math.cos(angle) * radius,
      150 + this.random() * 130,
      this.center.z + Math.sin(angle) * radius,
    );
    burst.age = initialAge;
    burst.duration = 2.4 + this.random() * 1.8;
    burst.color.set(
      FIREWORK_COLORS[
        Math.floor(this.random() * FIREWORK_COLORS.length)
      ] ?? '#ffffff',
    );

    for (let particle = 0; particle < this.perBurst; particle += 1) {
      const theta = this.random() * Math.PI * 2;
      const phi = Math.acos(2 * this.random() - 1);
      const dirIndex = particle * 3;
      burst.directions[dirIndex] = Math.sin(phi) * Math.cos(theta);
      burst.directions[dirIndex + 1] = Math.cos(phi) * 0.85 + 0.15;
      burst.directions[dirIndex + 2] = Math.sin(phi) * Math.sin(theta);
      burst.speeds[particle] = 24 + this.random() * 34;
    }
  }
}

function trackCenter(path: TrackPath): THREE.Vector3 {
  const center = new THREE.Vector3();
  for (const sample of path.samples) center.add(sample.position);
  return center.multiplyScalar(1 / Math.max(1, path.samples.length));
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
