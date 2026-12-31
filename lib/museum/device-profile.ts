import type * as THREE from 'three';
import type { QualityPreset } from './architecture-spec.ts';

export interface TierProfile {
  preset: QualityPreset;
  label: string;
  maxDpr: number;
  shadowMapSize: number;
  gtaoEnabled: boolean;
  gtaoScale: number;
  gtaoSamples: number;
  bloomEnabled: boolean;
  bloomScale: number;
  smaaEnabled: boolean;
  taaEnabled: boolean;
  contactShadowStrength: number;
  atmosphericDepthEnabled: boolean;
  motionBlurStrength: number;
  casSharpness: number;
  /** Floors mirrored live; otherwise from a picture of the room taken once. */
  floorReflections: boolean;
  floorMirrorSize: number;
  floorUpdateInterval: number;
  /** Mirrors redrawn in one frame at most; the rest wait their turn. */
  mirrorsPerFrame: number;
  poolMirrorEnabled: boolean;
  poolUpdateInterval: number;
  lakeMirrorEnabled: boolean;
  lakeUpdateInterval: number;
  lakeMirrorSize: number;
  showMicroDecor: boolean;
  /** Radius per metre of distance below which a loose object is left out (about a pixel). */
  smallestDetail: number;
  secondaryLights: boolean;
  maxAnisotropy: number;
  artConcurrency: number;
  artFullDist: number;
  maxFullArtTextures: number;
  /** Paintings farther away than this show only their colour swatch. */
  artThumbDist: number;
  dustRatio: number;
  weatherRatio: number;
  showPlazaButterflies: boolean;
}

export const TIER_PROFILES: Record<QualityPreset, TierProfile> = {
  ultra: {
    preset: 'ultra',
    label: 'Ultra',
    maxDpr: 2.0,
    shadowMapSize: 4096,
    gtaoEnabled: true,
    gtaoScale: 0.75,
    gtaoSamples: 12,
    bloomEnabled: true,
    bloomScale: 0.5,
    smaaEnabled: true,
    taaEnabled: true,
    contactShadowStrength: 0.36,
    atmosphericDepthEnabled: true,
    motionBlurStrength: 0.55,
    casSharpness: 0.58,
    floorReflections: true,
    floorMirrorSize: 1536,
    floorUpdateInterval: 1,
    mirrorsPerFrame: 3,
    poolMirrorEnabled: true,
    poolUpdateInterval: 2,
    lakeMirrorEnabled: true,
    lakeUpdateInterval: 1,
    lakeMirrorSize: 1536,
    showMicroDecor: true,
    smallestDetail: 0.0008,
    secondaryLights: true,
    maxAnisotropy: 16,
    artConcurrency: 14,
    artFullDist: 24,
    maxFullArtTextures: 200,
    artThumbDist: 62,
    dustRatio: 1.0,
    weatherRatio: 1.0,
    showPlazaButterflies: true,
  },
  high: {
    preset: 'high',
    label: 'High-End',
    maxDpr: 1.75,
    shadowMapSize: 4096,
    gtaoEnabled: true,
    gtaoScale: 0.62,
    gtaoSamples: 10,
    bloomEnabled: true,
    bloomScale: 0.5,
    smaaEnabled: true,
    taaEnabled: true,
    contactShadowStrength: 0.32,
    atmosphericDepthEnabled: true,
    motionBlurStrength: 0.46,
    casSharpness: 0.58,
    floorReflections: true,
    floorMirrorSize: 1024,
    floorUpdateInterval: 2,
    mirrorsPerFrame: 2,
    poolMirrorEnabled: true,
    poolUpdateInterval: 3,
    lakeMirrorEnabled: true,
    lakeUpdateInterval: 2,
    lakeMirrorSize: 1024,
    showMicroDecor: true,
    smallestDetail: 0.001,
    secondaryLights: true,
    maxAnisotropy: 8,
    artConcurrency: 8,
    artFullDist: 14,
    maxFullArtTextures: 120,
    artThumbDist: 62,
    dustRatio: 1.0,
    weatherRatio: 1.0,
    showPlazaButterflies: true,
  },
  standard: {
    preset: 'standard',
    label: 'Mittel',
    maxDpr: 1.6,
    shadowMapSize: 2048,
    gtaoEnabled: true,
    gtaoScale: 0.45,
    gtaoSamples: 6,
    bloomEnabled: true,
    bloomScale: 0.35,
    smaaEnabled: true,
    taaEnabled: true,
    contactShadowStrength: 0.20,
    atmosphericDepthEnabled: true,
    motionBlurStrength: 0.28,
    casSharpness: 0.40,
    floorReflections: false,
    floorMirrorSize: 256,
    floorUpdateInterval: 4,
    mirrorsPerFrame: 1,
    poolMirrorEnabled: true,
    poolUpdateInterval: 6,
    lakeMirrorEnabled: true,
    lakeUpdateInterval: 2,
    lakeMirrorSize: 768,
    showMicroDecor: true,
    smallestDetail: 0.002,
    secondaryLights: false,
    maxAnisotropy: 4,
    artConcurrency: 5,
    artFullDist: 12,
    maxFullArtTextures: 28,
    artThumbDist: 42,
    dustRatio: 0.65,
    weatherRatio: 0.6,
    showPlazaButterflies: true,
  },
  mobile: {
    preset: 'mobile',
    label: 'Mobil',
    maxDpr: 1.2,
    shadowMapSize: 1024,
    gtaoEnabled: false,
    gtaoScale: 0.4,
    gtaoSamples: 0,
    bloomEnabled: true,
    bloomScale: 0.25,
    smaaEnabled: true,
    taaEnabled: false,
    contactShadowStrength: 0.0,
    atmosphericDepthEnabled: false,
    motionBlurStrength: 0.0,
    casSharpness: 0.30,
    floorReflections: false,
    floorMirrorSize: 128,
    floorUpdateInterval: 4,
    mirrorsPerFrame: 1,
    poolMirrorEnabled: true,
    poolUpdateInterval: 10,
    lakeMirrorEnabled: true,
    lakeUpdateInterval: 4,
    lakeMirrorSize: 384,
    showMicroDecor: true,
    smallestDetail: 0.004,
    secondaryLights: false,
    maxAnisotropy: 2,
    artConcurrency: 3,
    artFullDist: 7,
    maxFullArtTextures: 8,
    artThumbDist: 30,
    dustRatio: 0.25,
    weatherRatio: 0.25,
    showPlazaButterflies: false,
  },
};

export const QUALITY_ORDER: QualityPreset[] = ['ultra', 'high', 'standard', 'mobile'];

export interface DeviceHints {
  userAgent?: string;
  isCoarsePointer?: boolean;
  screenMinDim?: number;
  maxTouchPoints?: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  gpuRenderer?: string;
}

const MOBILE_UA_RE = /Android|iPhone|iPad|iPod|Mobile/i;
const MOBILE_GPU_RE = /Adreno|Mali|PowerVR|Immortalis|Xclipse/i;
const HIGH_END_GPU_RE = /RTX|RX [6789]|RX 5[67]|GTX 16|GTX 20|Radeon Pro|Apple M[2-9] (Pro|Max|Ultra)|Arc A7/i;
const MID_RANGE_GPU_RE = /Intel|UHD|Iris|Vega|MX[0-9]|SwiftShader/i;

export function detectDevicePreset(hints: DeviceHints): QualityPreset {
  const ua = hints.userAgent ?? '';
  const gpu = hints.gpuRenderer ?? '';
  const minDim = hints.screenMinDim ?? 1080;

  if (
    MOBILE_UA_RE.test(ua) ||
    (Boolean(hints.isCoarsePointer) && minDim <= 900) ||
    (Boolean(hints.isCoarsePointer) && /Macintosh/i.test(ua) && (hints.maxTouchPoints ?? 0) > 1) ||
    (/Apple GPU/i.test(gpu) && (hints.maxTouchPoints ?? 1) > 0) ||
    MOBILE_GPU_RE.test(gpu)
  ) {
    return 'mobile';
  }

  // Small integrated GPUs and CPU renderers cannot sustain the depth/temporal pipeline.
  const lowMemory = (hints.deviceMemory ?? Infinity) <= 4;
  const fewCores = (hints.hardwareConcurrency ?? Infinity) <= 4;
  if ((lowMemory && fewCores) || /SwiftShader|llvmpipe|Intel.*(?:(?:UHD|HD) Graphics|RPL-[UP]|Raptor Lake-[UP])|Microsoft Basic Render/i.test(gpu)
    || (MID_RANGE_GPU_RE.test(gpu) && (lowMemory || fewCores))) return 'mobile';

  // A Linux browser may withhold the renderer name despite reporting all eight threads.
  if (/Linux/i.test(ua) && (!gpu || /^(WebKit WebGL|Mozilla)$/i.test(gpu)) && (hints.hardwareConcurrency ?? Infinity) <= 8) return 'standard';

  if (HIGH_END_GPU_RE.test(gpu) && !lowMemory && !fewCores) {
    return 'high';
  }

  if (
    MID_RANGE_GPU_RE.test(gpu) ||
    (hints.deviceMemory !== undefined && hints.deviceMemory <= 4) ||
    (hints.hardwareConcurrency !== undefined && hints.hardwareConcurrency <= 4)
  ) {
    return 'standard';
  }

  return 'high';
}

export function detectBrowserQualityPreset(renderer: THREE.WebGLRenderer): QualityPreset {
  let gpuRenderer = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      gpuRenderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    }
  } catch {
    gpuRenderer = '';
  }

  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { deviceMemory?: number })
    : undefined;
  const win = typeof window !== 'undefined' ? window : undefined;

  return detectDevicePreset({
    userAgent: nav?.userAgent ?? '',
    isCoarsePointer: win?.matchMedia?.('(pointer: coarse)')?.matches ?? false,
    screenMinDim: win ? Math.min(win.screen?.width ?? win.innerWidth, win.screen?.height ?? win.innerHeight) : 1080,
    maxTouchPoints: nav?.maxTouchPoints,
    hardwareConcurrency: nav?.hardwareConcurrency,
    deviceMemory: nav?.deviceMemory,
    gpuRenderer,
  });
}

// A phone capped at 30 Hz should keep its native detail. Restore resolution only
// after two sustained fast windows so isolated fast frames cannot cause oscillation.
export function nextResolutionScale(quality: QualityPreset, scale: number, fps: number, fastWindows: number): number {
  const mobile = quality === 'mobile';
  if (fps < (mobile ? 29 : 48)) {
    return Math.max(mobile ? 0.58 : 0.7, scale * (fps < (mobile ? 23 : 34) ? 0.82 : 0.91));
  }
  if (fastWindows >= 2 && fps >= 56) return Math.min(1, scale + 0.06);
  return scale;
}
