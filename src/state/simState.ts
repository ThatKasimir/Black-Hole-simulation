export type QualityPreset = 'performance' | 'balanced' | 'ultra';

export type ViewMode = 0 | 1 | 2 | 3; // 0=Blackbody, 1=g-Factor, 2=Winding, 3=EHT 230GHz

export interface SimulationState {
  // Kerr spacetime
  spin: number;              // a/M in [-0.998, +0.998]

  // Camera in Boyer-Lindquist coordinates
  camR: number;              // r_0 in [r_+ + 0.4, 80]
  camTheta: number;          // polar inclination in [0.06, pi - 0.06]
  camPhi: number;            // azimuthal angle
  camRoll: number;           // roll angle (rad)
  fovDeg: number;            // vertical FOV in degrees

  // Accretion disk & astrophysics
  diskOuter: number;         // outer radius in M (10..28)
  diskTempPeak: number;      // peak effective blackbody temperature (K)
  diskDensity: number;       // optical density multiplier
  diskThickness: number;     // vertical scale height multiplier
  jetPower: number;          // Blandford-Znajek jet power
  starBrightness: number;    // Milky Way + starfield intensity

  // Post-processing
  exposure: number;
  bloomStrength: number;

  // Physics toggles
  enableDisk: boolean;
  enableDoppler: boolean;
  enableGravRedshift: boolean;
  enableJets: boolean;
  enableStars: boolean;
  autoOrbit: boolean;
  paused: boolean;

  // Visualization & performance
  viewMode: ViewMode;
  quality: QualityPreset;
  activePreset: string;
}

export interface QualityConfig {
  label: string;
  renderScale: number;
  maxSteps: number;
  baseStep: number;
}

export const QUALITY_CONFIGS: Record<QualityPreset, QualityConfig> = {
  performance: {
    label: 'Performance',
    renderScale: 0.65,
    maxSteps: 190,
    baseStep: 0.075,
  },
  balanced: {
    label: 'Balanced',
    renderScale: 0.85,
    maxSteps: 280,
    baseStep: 0.052,
  },
  ultra: {
    label: 'Ultra',
    renderScale: 1.0,
    maxSteps: 380,
    baseStep: 0.036,
  },
};

export interface CinematicPreset {
  id: string;
  name: string;
  subtitle: string;
  values: Partial<SimulationState>;
}

export const CINEMATIC_PRESETS: CinematicPreset[] = [
  {
    id: 'gargantua',
    name: 'Gargantua',
    subtitle: 'a/M = 0.998 · Near-Extremal Kerr',
    values: {
      spin: 0.998,
      camR: 22.0,
      camTheta: 1.43,
      camPhi: 0.2,
      camRoll: -0.11,
      fovDeg: 46,
      diskOuter: 20.0,
      diskTempPeak: 7200,
      diskDensity: 1.15,
      diskThickness: 1.0,
      jetPower: 0.18,
      enableDisk: true,
      enableDoppler: true,
      enableGravRedshift: true,
      enableJets: false,
      enableStars: true,
      viewMode: 0,
      exposure: 1.05,
      bloomStrength: 0.36,
    },
  },
  {
    id: 'schwarzschild',
    name: 'Schwarzschild',
    subtitle: 'a/M = 0.000 · Static Exact GR',
    values: {
      spin: 0.0,
      camR: 25.5,
      camTheta: 1.38,
      camPhi: 0.0,
      camRoll: 0.0,
      fovDeg: 46,
      diskOuter: 22.0,
      diskTempPeak: 6400,
      diskDensity: 1.1,
      diskThickness: 1.0,
      jetPower: 0.0,
      enableDisk: true,
      enableDoppler: true,
      enableGravRedshift: true,
      enableJets: false,
      enableStars: true,
      viewMode: 0,
      exposure: 1.1,
      bloomStrength: 0.34,
    },
  },
  {
    id: 'm87',
    name: 'M87* Relativistic Jet',
    subtitle: 'a/M = 0.940 · Blandford-Znajek',
    values: {
      spin: 0.94,
      camR: 28.0,
      camTheta: 1.08,
      camPhi: 0.6,
      camRoll: 0.18,
      fovDeg: 50,
      diskOuter: 19.0,
      diskTempPeak: 8800,
      diskDensity: 1.0,
      diskThickness: 1.25,
      jetPower: 1.15,
      enableDisk: true,
      enableDoppler: true,
      enableGravRedshift: true,
      enableJets: true,
      enableStars: true,
      viewMode: 0,
      exposure: 1.0,
      bloomStrength: 0.44,
    },
  },
  {
    id: 'retrograde',
    name: 'Retrograde Disk',
    subtitle: 'a/M = -0.950 · Wide ISCO (8.85M)',
    values: {
      spin: -0.95,
      camR: 31.0,
      camTheta: 1.30,
      camPhi: -0.4,
      camRoll: 0.0,
      fovDeg: 48,
      diskOuter: 26.0,
      diskTempPeak: 5800,
      diskDensity: 1.25,
      diskThickness: 1.05,
      jetPower: 0.45,
      enableDisk: true,
      enableDoppler: true,
      enableGravRedshift: true,
      enableJets: false,
      enableStars: true,
      viewMode: 0,
      exposure: 1.15,
      bloomStrength: 0.35,
    },
  },
  {
    id: 'eht',
    name: 'EHT 230 GHz',
    subtitle: 'a/M = 0.900 · Radio Interferometry',
    values: {
      spin: 0.9,
      camR: 23.0,
      camTheta: 0.46,
      camPhi: 0.0,
      camRoll: 0.0,
      fovDeg: 42,
      diskOuter: 16.0,
      diskTempPeak: 7500,
      diskDensity: 1.05,
      diskThickness: 1.15,
      jetPower: 0.35,
      enableDisk: true,
      enableDoppler: true,
      enableGravRedshift: true,
      enableJets: false,
      enableStars: true,
      viewMode: 3,
      exposure: 1.25,
      bloomStrength: 0.45,
    },
  },
  {
    id: 'ergosphere',
    name: 'Ergosphere Skim',
    subtitle: 'a/M = 0.998 · Extreme Frame-Dragging',
    values: {
      spin: 0.998,
      camR: 8.6,
      camTheta: 1.48,
      camPhi: 0.3,
      camRoll: -0.18,
      fovDeg: 58,
      diskOuter: 22.0,
      diskTempPeak: 7600,
      diskDensity: 1.15,
      diskThickness: 0.95,
      jetPower: 0.35,
      enableDisk: true,
      enableDoppler: true,
      enableGravRedshift: true,
      enableJets: false,
      enableStars: true,
      viewMode: 0,
      exposure: 0.95,
      bloomStrength: 0.38,
    },
  },
];

export function createInitialState(): SimulationState {
  const base: SimulationState = {
    spin: 0.998,
    camR: 22.0,
    camTheta: 1.43,
    camPhi: 0.2,
    camRoll: -0.11,
    fovDeg: 46,
    diskOuter: 20.0,
    diskTempPeak: 7200,
    diskDensity: 1.15,
    diskThickness: 1.0,
    jetPower: 0.18,
    starBrightness: 1.0,
    exposure: 1.05,
    bloomStrength: 0.36,
    enableDisk: true,
    enableDoppler: true,
    enableGravRedshift: true,
    enableJets: false,
    enableStars: true,
    autoOrbit: true,
    paused: false,
    viewMode: 0,
    quality: 'balanced',
    activePreset: 'gargantua',
  };
  return base;
}
