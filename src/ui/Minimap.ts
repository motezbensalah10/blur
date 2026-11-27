import type { TrackPath } from '../track/TrackPath';

interface MapPoint {
  x: number;
  y: number;
}

export class Minimap {
  private readonly root: SVGSVGElement;
  private readonly carMarker: SVGGElement;
  private readonly targetMarker: SVGCircleElement;
  private checkpoints: MapPoint[] = [];
  private lastTransform = '';

  constructor(container: HTMLElement) {
    container.innerHTML = `
      <svg viewBox="0 0 100 100" class="minimap-svg" aria-hidden="true">
        <path class="minimap-glow" d="" />
        <path class="minimap-line" d="" />
        <circle class="minimap-target" cx="50" cy="50" r="2.6" />
        <g class="minimap-car">
          <polygon points="0,-4.6 3.5,3.8 0,2.1 -3.5,3.8" />
        </g>
      </svg>
    `;

    const svg = container.querySelector<SVGSVGElement>('.minimap-svg');
    const car = container.querySelector<SVGGElement>('.minimap-car');
    const target = container.querySelector<SVGCircleElement>('.minimap-target');
    if (!svg || !car || !target) {
      throw new Error('Minimap markup failed to build');
    }

    this.root = svg;
    this.carMarker = car;
    this.targetMarker = target;
    this.targetMarker.style.display = 'none';
  }

  setPath(path: TrackPath): void {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;

    for (const sample of path.samples) {
      minX = Math.min(minX, sample.position.x);
      maxX = Math.max(maxX, sample.position.x);
      minZ = Math.min(minZ, sample.position.z);
      maxZ = Math.max(maxZ, sample.position.z);
    }

    const centerX = (minX + maxX) / 2;
    const centerZ = (minZ + maxZ) / 2;
    const range = Math.max(maxX - minX, maxZ - minZ, 1);
    const scale = 82 / range;
    this.centerX = centerX;
    this.centerZ = centerZ;
    this.scale = scale;

    const mapPoint = (x: number, z: number): MapPoint => ({
      x: 50 + (x - centerX) * scale,
      y: 50 - (z - centerZ) * scale,
    });

    const points = path.samples.map((sample) =>
      mapPoint(sample.position.x, sample.position.z),
    );
    this.checkpoints = path.checkpoints.map((checkpoint) =>
      mapPoint(checkpoint.position.x, checkpoint.position.z),
    );

    const d = points
      .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
      .join(' ')
      .concat(' Z');

    this.root.querySelectorAll<SVGPathElement>('path').forEach((element) => {
      element.setAttribute('d', d);
    });
  }

  setTarget(index: number): void {
    const point = this.checkpoints[index];
    if (!point) {
      this.targetMarker.style.display = 'none';
      return;
    }

    this.targetMarker.style.display = '';
    this.targetMarker.setAttribute('cx', point.x.toFixed(2));
    this.targetMarker.setAttribute('cy', point.y.toFixed(2));
  }

  update(x: number, z: number, yaw: number): void {
    const mapX = 50 + (x - this.centerX) * this.scale;
    const mapY = 50 - (z - this.centerZ) * this.scale;
    const degrees = (yaw * 180) / Math.PI;
    const transform =
      `translate(${mapX.toFixed(1)} ${mapY.toFixed(1)}) ` +
      `rotate(${degrees.toFixed(1)})`;

    if (transform === this.lastTransform) return;
    this.lastTransform = transform;
    this.carMarker.setAttribute('transform', transform);
  }

  private centerX = 0;
  private centerZ = 0;
  private scale = 1;
}
