import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type {
  AIFile,
  CarConfig,
  CarsFile,
  ControlsConfig,
  GameSettings,
  HandlingConfig,
  QualityPreset,
  RaceConfig,
  TracksFile,
  VehicleConfig,
} from '../config/types';
import handlingJson from '../config/handling.json';
import carsJson from '../config/cars.json';
import tracksJson from '../config/tracks.json';
import vehicleJson from '../config/vehicle.json';
import controlsJson from '../config/controls.json';
import settingsJson from '../config/settings.json';
import raceJson from '../config/race.json';
import aiJson from '../config/ai.json';
import { Input, type InputState } from './Input';
import { CameraRig } from './CameraRig';
import { RaceManager, type RacerDefinition } from './RaceManager';
import { Car } from '../car/Car';
import { CarController } from '../car/CarController';
import { AIController } from '../ai/AIController';
import { buildTrack } from '../track/TrackBuilder';
import { HUD } from '../ui/HUD';
import { Mirror } from '../ui/Mirror';

// Input used while the car is frozen (countdown). After the finish line the car
// brakes gently so it rolls to a stop behind the results screen.
const ZERO_INPUT: InputState = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  nitro: false,
};
const FINISH_INPUT: InputState = {
  throttle: 0,
  brake: 1,
  steer: 0,
  handbrake: false,
  nitro: false,
};

export interface GameOptions {
  username?: string;
  onSignOut?: () => void;
  onLapComplete?: (info: { trackId: string; lapSeconds: number }) => void;
}

export class Game {
  private readonly container: HTMLElement;
  private readonly settings: GameSettings;
  private readonly options: GameOptions;
  private readonly handling = handlingJson as HandlingConfig;
  private readonly vehicle = vehicleJson as VehicleConfig;
  private readonly controls = controlsJson as ControlsConfig;
  private readonly cars = carsJson as CarsFile;
  private readonly tracks = tracksJson as TracksFile;
  private readonly raceConfig = raceJson as RaceConfig;
  private readonly aiConfig = aiJson as AIFile;

  private readonly fixedDt: number;
  private readonly maxSubSteps: number;

  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: THREE.WebGLRenderer;
  private world!: RAPIER.World;
  private input!: Input;
  private car!: Car;
  private controller!: CarController;
  private aiEntries: {
    id: string;
    car: Car;
    carController: CarController;
    driver: AIController;
  }[] = [];
  private cameraRig!: CameraRig;
  private race!: RaceManager;
  private hud!: HUD;
  private mirror!: Mirror;
  private composer?: EffectComposer;
  private trackUpdate: (dt: number) => void = () => {};

  private accumulator = 0;
  private lastTime = 0;
  private paused = false;
  private fps = 0;
  private fpsAccumulator = 0;
  private fpsFrames = 0;

  constructor(
    container: HTMLElement,
    settings: GameSettings = settingsJson as GameSettings,
    options: GameOptions = {},
  ) {
    this.container = container;
    this.settings = settings;
    this.options = options;
    this.fixedDt = settings.physics.fixedTimestep;
    this.maxSubSteps = settings.physics.maxSubSteps;
  }

  async init(): Promise<void> {
    await RAPIER.init();

    this.createRenderer();
    this.createScene();
    this.createComposer();
    this.createPhysics();
    this.createEntities();
    this.bindEvents();

    this.lastTime = performance.now();
    requestAnimationFrame(this.animate);
  }

  private get qualityPreset(): QualityPreset {
    return this.settings.graphics.presets[this.settings.graphics.quality];
  }

  private createRenderer(): void {
    const preset = this.qualityPreset;

    this.renderer = new THREE.WebGLRenderer({
      antialias: preset.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, preset.pixelRatioCap),
    );
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = preset.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.container.appendChild(this.renderer.domElement);
  }

  private createScene(): void {
    const preset = this.qualityPreset;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7c96ad);
    this.scene.fog = new THREE.Fog(0x7893aa, 130, 620);

    this.camera = new THREE.PerspectiveCamera(
      this.settings.camera.baseFov,
      window.innerWidth / window.innerHeight,
      0.1,
      1200,
    );

    const hemisphere = new THREE.HemisphereLight(0xc2d9ee, 0x202830, 1.18);
    this.scene.add(hemisphere);

    const ambient = new THREE.AmbientLight(0x556a82, 0.62);
    this.scene.add(ambient);

    const sunLight = new THREE.DirectionalLight(0xf1f7ff, 2.2);
    sunLight.position.set(-140, 210, 100);
    sunLight.castShadow = preset.shadows;
    if (preset.shadows) {
      sunLight.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      sunLight.shadow.camera.left = -210;
      sunLight.shadow.camera.right = 210;
      sunLight.shadow.camera.top = 210;
      sunLight.shadow.camera.bottom = -210;
      sunLight.shadow.camera.near = 10;
      sunLight.shadow.camera.far = 560;
      sunLight.shadow.bias = -0.0004;
      sunLight.shadow.normalBias = 0.02;
      sunLight.shadow.camera.updateProjectionMatrix();
    }
    this.scene.add(sunLight);
    this.scene.add(sunLight.target);

    const neonRim = new THREE.DirectionalLight(0xff8a3d, 0.45);
    neonRim.position.set(120, 50, -140);
    this.scene.add(neonRim);

    const coolFill = new THREE.DirectionalLight(0x5fa8ff, 0.35);
    coolFill.position.set(80, 90, 160);
    this.scene.add(coolFill);
  }

  private createComposer(): void {
    if (!this.qualityPreset.bloom) return;

    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(
      Math.min(window.devicePixelRatio, this.qualityPreset.pixelRatioCap),
    );
    composer.setSize(window.innerWidth, window.innerHeight);
    composer.addPass(new RenderPass(this.scene, this.camera));

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.42,
      0.65,
      0.85,
    );
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    this.composer = composer;
  }

  private createPhysics(): void {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = this.fixedDt;
  }

  private createEntities(): void {
    const trackConfig = this.tracks.tracks[0];
    if (!trackConfig) throw new Error('No track defined in src/config/tracks.json');

    const track = buildTrack(
      this.scene,
      this.world,
      trackConfig,
      this.vehicle.spawnHeight,
      this.raceConfig.checkpointCount,
    );
    this.trackUpdate = track.update;

    const carConfig = this.cars.cars[0];
    if (!carConfig) throw new Error('No car defined in src/config/cars.json');

    const spawns = track.spawnPoints;
    const spawn = spawns[0];
    if (!spawn) throw new Error('Track did not generate any spawn points');
    if (spawns.length < this.aiConfig.rivals.length + 1) {
      throw new Error(
        `Track needs ${this.aiConfig.rivals.length + 1} grid slots, generated ${spawns.length}`,
      );
    }

    this.car = new Car(this.scene, this.world, carConfig, this.vehicle, spawn);
    this.controller = new CarController(this.car, this.handling, carConfig);

    const racers: RacerDefinition[] = [
      {
        id: 'player',
        name: carConfig.name,
        car: this.car,
        spawn,
        isPlayer: true,
      },
    ];

    // Rivals reuse the exact same Car and CarController as the player. Only the
    // paint, grid slot, skill config and input source differ.
    this.aiEntries = [];
    this.aiConfig.rivals.forEach((rival, index) => {
      const rivalSpawn = spawns[index + 1];
      if (!rivalSpawn) return;

      const rivalConfig: CarConfig = {
        ...carConfig,
        id: rival.id,
        name: rival.name,
        bodyColor: rival.bodyColor,
        accentColor: rival.accentColor,
        neonColor: rival.neonColor ?? rival.bodyColor,
      };
      const skill = this.aiConfig.skills[rival.skill];

      const rivalCar = new Car(
        this.scene,
        this.world,
        rivalConfig,
        this.vehicle,
        rivalSpawn,
      );
      const rivalController = new CarController(
        rivalCar,
        this.handling,
        rivalConfig,
      );
      const driver = new AIController(
        rivalCar,
        track.path,
        this.handling,
        rivalConfig,
        skill,
      );

      this.aiEntries.push({
        id: rival.id,
        car: rivalCar,
        carController: rivalController,
        driver,
      });
      racers.push({
        id: rival.id,
        name: rival.name,
        car: rivalCar,
        spawn: rivalSpawn,
        isPlayer: false,
      });
    });

    this.race = new RaceManager(racers, track.path, this.raceConfig, {
      onPlayerLap: (lapSeconds) => {
        this.options.onLapComplete?.({
          trackId: trackConfig.id,
          lapSeconds,
        });
      },
    });
    this.cameraRig = new CameraRig(this.camera, this.settings.camera, this.car);
    this.input = new Input(this.controls);
    this.hud = new HUD(this.container, {
      username: this.options.username,
      onSignOut: this.options.onSignOut,
    });
    this.hud.setTrack(track.path);
    this.mirror = new Mirror(this.container, this.scene);
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private onResize = (): void => {
    if (!this.renderer || !this.camera) return;

    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, this.qualityPreset.pixelRatioCap),
    );
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer?.setPixelRatio(
      Math.min(window.devicePixelRatio, this.qualityPreset.pixelRatioCap),
    );
    this.composer?.setSize(window.innerWidth, window.innerHeight);
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) this.setPaused(true);
  };

  private setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.hud.setPaused(paused);
  }

  private animate = (time: number): void => {
    requestAnimationFrame(this.animate);

    const dt = Math.min((time - this.lastTime) / 1000, 0.1);
    this.lastTime = time;

    this.fpsAccumulator += dt;
    this.fpsFrames += 1;
    if (this.fpsAccumulator >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAccumulator;
      this.fpsAccumulator = 0;
      this.fpsFrames = 0;
    }

    this.input.update();
    if (this.input.consumePauseToggle()) this.setPaused(!this.paused);
    if (this.input.consumeRestart()) this.restartRace();

    if (!this.paused) {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= this.fixedDt && steps < this.maxSubSteps) {
        const controls = this.race.controlsLocked
          ? this.race.state.phase === 'finished'
            ? FINISH_INPUT
            : ZERO_INPUT
          : this.input.state;

        const playerProgress = this.race.getPlayerProgress();
        for (const entry of this.aiEntries) {
          const gap = this.race.getRacerProgress(entry.id) - playerProgress;
          entry.driver.setProgressGap(gap);

          const aiControls =
            this.race.controlsLocked || this.race.isRacerFinished(entry.id)
              ? ZERO_INPUT
              : entry.driver.update();
          entry.carController.update(aiControls, this.fixedDt);
        }

        this.controller.update(controls, this.fixedDt);
        this.world.step();
        this.race.update(this.fixedDt);
        this.accumulator -= this.fixedDt;
        steps += 1;
      }
      if (steps === this.maxSubSteps) this.accumulator = 0;
    } else {
      this.accumulator = 0;
    }

    // When paused, dt = 0 freezes wheel spin, lean and camera motion.
    const visualDt = this.paused ? 0 : dt;
    this.trackUpdate(visualDt);
    this.car.syncVisuals(
      visualDt,
      this.controller.steer,
      this.controller.speed,
      this.controller.speedRatio,
      this.controller.nitroActive,
    );
    for (const entry of this.aiEntries) {
      entry.car.syncVisuals(
        visualDt,
        entry.carController.steer,
        entry.carController.speed,
        entry.carController.speedRatio,
      );
    }
    this.cameraRig.update(
      visualDt,
      this.controller.speedRatio,
      this.controller.nitroActive,
    );
    this.hud.update(
      Math.abs(this.controller.speed) * 3.6,
      this.controller.nitroAmount,
      this.fps,
      this.controller.nitroActive,
    );
    this.hud.updateRace(this.race.state);
    this.hud.updateMinimap(
      this.car.group.position.x,
      this.car.group.position.z,
      this.car.group.rotation.y,
    );

    if (!this.paused) this.mirror.update(this.car);

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  };

  private restartRace(): void {
    this.race.reset();
    this.controller.reset();
    for (const entry of this.aiEntries) {
      entry.carController.reset();
      entry.driver.reset();
    }
    this.cameraRig.snap();
  }
}
