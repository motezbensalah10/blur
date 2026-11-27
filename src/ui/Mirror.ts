import * as THREE from 'three';
import type { Car } from '../car/Car';

const MIRROR_WIDTH = 640;
const MIRROR_HEIGHT = 210;

export class Mirror {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly scene: THREE.Scene;
  private readonly target = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private frame = 0;

  constructor(container: HTMLElement, scene: THREE.Scene) {
    this.scene = scene;

    const shell = document.createElement('div');
    shell.className = 'mirror-shell';

    const bezel = document.createElement('div');
    bezel.className = 'mirror-bezel';

    const canvas = document.createElement('canvas');
    canvas.className = 'mirror-canvas';

    bezel.appendChild(canvas);
    shell.appendChild(bezel);
    container.appendChild(shell);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'low-power',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(MIRROR_WIDTH, MIRROR_HEIGHT, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.camera = new THREE.PerspectiveCamera(
      88,
      MIRROR_WIDTH / MIRROR_HEIGHT,
      0.1,
      700,
    );
  }

  update(car: Car): void {
    this.frame += 1;
    if (this.frame % 3 !== 0) return;

    const position = car.group.position;
    car.getForward(this.forward);

    this.camera.position
      .copy(position)
      .addScaledVector(this.forward, 0.35);
    this.camera.position.y += 2.05;

    this.target
      .copy(position)
      .addScaledVector(this.forward, -70);
    this.target.y += 1.35;
    this.camera.lookAt(this.target);

    this.renderer.render(this.scene, this.camera);
  }
}
