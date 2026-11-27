// Shared config types. Every tunable value in the game comes from the JSON files
// in this folder, so gameplay can be changed without touching code.

export type QualityLevel = 'low' | 'medium' | 'high';

export interface HandlingConfig {
  engineAcceleration: number;
  reverseAcceleration: number;
  brakeDeceleration: number;
  maxSpeed: number;
  maxReverseSpeed: number;
  coastDeceleration: number;
  overSpeedDecay: number;
  steerResponse: number;
  maxYawRate: number;
  steerFullSpeed: number;
  highSpeedSteerReduction: number;
  grip: number;
  handbrakeGrip: number;
  handbrakeYawBoost: number;
  nitroAccelerationMultiplier: number;
  nitroMaxSpeedMultiplier: number;
  nitroDrainPerSecond: number;
  nitroRegenPerSecond: number;
  nitroActivationThreshold: number;
}

export interface CarConfig {
  id: string;
  name: string;
  description: string;
  speedMultiplier: number;
  accelerationMultiplier: number;
  gripMultiplier: number;
  mass: number;
  health: number;
  bodyColor: string;
  accentColor: string;
  neonColor?: string;
}

export interface CarsFile {
  cars: CarConfig[];
}

export type AISkillLevel = 'easy' | 'normal' | 'hard';

// Tunables for a single AI difficulty. The controller reads these every step,
// so rivals can share one implementation but behave very differently.
export interface AISkillConfig {
  label: string;
  speedFactor: number;
  cornerBrakePenalty: number;
  accelResponse: number;
  steerGain: number;
  lookAheadBase: number;
  lookAheadPerSpeed: number;
  brakeMargin: number;
  laneBias: number;
  rubberBandMin: number;
  rubberBandMax: number;
}

export interface AIRivalConfig {
  id: string;
  name: string;
  skill: AISkillLevel;
  bodyColor: string;
  accentColor: string;
  neonColor?: string;
}

export interface AIFile {
  rivals: AIRivalConfig[];
  skills: Record<AISkillLevel, AISkillConfig>;
}

export interface VehicleConfig {
  colliderHalfWidth: number;
  colliderHalfHeight: number;
  colliderHalfLength: number;
  bodyWidth: number;
  bodyHeight: number;
  bodyLength: number;
  bodyCenterY: number;
  cabinWidth: number;
  cabinHeight: number;
  cabinLength: number;
  cabinCenterY: number;
  cabinOffsetZ: number;
  wheelRadius: number;
  wheelWidth: number;
  wheelHalfTrack: number;
  wheelHalfBase: number;
  wheelCenterY: number;
  spawnHeight: number;
  leanFactor: number;
  leanResponse: number;
  maxVisualSteer: number;
}

export interface TrackPoint {
  x: number;
  z: number;
}

export interface TrackColors {
  road: string;
  shoulder: string;
  line: string;
  ground: string;
  wall: string;
  wallAccent: string;
  neonPrimary: string;
  neonSecondary: string;
  building: string;
  buildingLit: string;
  skyTop: string;
  skyBottom: string;
}

export interface SpawnConfig {
  rows: number;
  columns: number;
  startOffset: number;
  rowSpacing: number;
  columnSpacing: number;
}

export interface TrackConfig {
  id: string;
  name: string;
  roadWidth: number;
  shoulderWidth: number;
  wallHeight: number;
  wallThickness: number;
  wallSpacing: number;
  roadSamples: number;
  colors: TrackColors;
  spawn: SpawnConfig;
  points: TrackPoint[];
}

export interface TracksFile {
  tracks: TrackConfig[];
}

export type KeyAction =
  | 'throttle'
  | 'brake'
  | 'steerLeft'
  | 'steerRight'
  | 'handbrake'
  | 'nitro'
  | 'pause'
  | 'restart';

export type KeyboardBindings = Record<KeyAction, string[]>;

export interface GamepadBindings {
  deadzone: number;
  steerAxis: number;
  throttleButton: number;
  brakeButton: number;
  handbrakeButton: number;
  nitroButton: number;
  pauseButton: number;
}

export interface ControlsConfig {
  keyboard: KeyboardBindings;
  gamepad: GamepadBindings;
}

export interface RaceConfig {
  totalLaps: number;
  checkpointCount: number;
  countdownSeconds: number;
  goFlashSeconds: number;
  checkpointGateMargin: number;
  wrongWayDotThreshold: number;
  wrongWayGraceSeconds: number;
  offTrackShoulderFraction: number;
  offTrackGraceSeconds: number;
  stuckSpeedThreshold: number;
  stuckGraceSeconds: number;
  respawnHeight: number;
  respawnCooldownSeconds: number;
}

export interface CameraSettings {
  baseFov: number;
  maxFov: number;
  nitroFovBoost: number;
  fovLerp: number;
  chaseDistance: number;
  chaseHeight: number;
  lookAhead: number;
  lookHeight: number;
  positionLerp: number;
  lookLerp: number;
}

export interface QualityPreset {
  pixelRatioCap: number;
  shadowMapSize: number;
  shadows: boolean;
  antialias: boolean;
  bloom: boolean;
}

export interface GraphicsSettings {
  quality: QualityLevel;
  presets: Record<QualityLevel, QualityPreset>;
}

export interface PhysicsSettings {
  fixedTimestep: number;
  maxSubSteps: number;
}

export interface GameSettings {
  camera: CameraSettings;
  graphics: GraphicsSettings;
  physics: PhysicsSettings;
}
