import { GPUMesh, loadImageTexture, uploadCanvasTexture, type GLContext } from '../engine/gl.ts';
import { GeometryBuilder } from '../engine/geometry.ts';
import { loadGLB, type LoadedGLB } from '../engine/glb.ts';
import { aabbEmpty, aabbExpand, clamp, damp, m4, rayIntersectAABB, type Mat4, type Ray, type Vec3 } from '../engine/math.ts';
import type { LocalPointLight, PBRMaterial, RenderItem, RenderSettings } from '../engine/renderer.ts';
import {
  CATEGORIES,
  DIMENSIONS,
  PAINTING_SLOTS,
  SCULPTURES,
  type LightingMood,
  type PaintingSlot,
  type QualityPreset,
  type WeatherMode,
} from '../museum/architecture-spec.ts';
import type { SoundEffectKind } from '../museum/audio.ts';
import { assetUrl } from '../assets.ts';
import { loadSceneTextures, makeFriezeTexture, makeSignTexture, type SceneTextures } from './materials.ts';
import { buildMuseumGeometry, type ArchBucketKey } from './museum-geometry.ts';

export interface ArtItem {
  id: string;
  category: number;
  title: string;
  src: string;
  thumb?: string;
  description?: string;
}

export interface InteractiveTarget {
  id: string;
  title: string;
  getLabel: () => string;
  getCenter: () => Vec3;
  halfExtents: Vec3;
  maxDist: number;
  onInteract: () => void;
}

export interface MountedPainting {
  slot: PaintingSlot;
  art: ArtItem;
  item: RenderItem;
  loadedLevel: 'none' | 'thumb' | 'full';
  worldCenter: Vec3;
  halfExtents: Vec3;
}

export interface MuseumScene {
  renderItems: RenderItem[];
  paintings: MountedPainting[];
  interactables: InteractiveTarget[];
  getSettings: () => RenderSettings;
  getLights: () => LocalPointLight[];
  getDoorStates: () => { wcOpen: boolean; vaultOpen: boolean; vaultDiscovered: boolean; courtyardOpen: boolean; northOpen: boolean; southOpen: boolean; pedestalY: number };
  setCallbacks: (cbs: { onSfx?: (k: SoundEffectKind) => void; onVaultDiscovered?: () => void }) => void;
  setMood: (m: LightingMood) => void;
  setWeather: (w: WeatherMode) => void;
  setQuality: (q: QualityPreset) => void;
  setPhotoParams: (p: { dofEnabled?: boolean; focus?: number; aperture?: number; exposure?: number; fov?: number }) => void;
  updateProgressiveTextures: (camPos: Vec3) => void;
  pickPainting: (ray: Ray, maxDist?: number) => MountedPainting | null;
  pickInteractable: (ray: Ray) => InteractiveTarget | null;
  getLoadedStats: () => { thumbs: number; full: number; total: number };
  update: (dt: number, time: number, camPos: Vec3) => void;
  dispose: () => void;
}

function hash2(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}
function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function ridgedFbm(x: number, y: number, seed: number, oct = 5): number {
  let sum = 0, amp = 0.5, freq = 1, w = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(noise2(x * freq, y * freq, seed + i * 3.1) * 2 - 1);
    n = n * n * w;
    w = Math.min(1, Math.max(0.2, n * 1.4));
    sum += n * amp;
    freq *= 2.08; amp *= 0.48;
  }
  return sum;
}

function buildMountainMesh(gl: WebGL2RenderingContext, width: number, depth: number, sx: number, sz: number, zPos: number, peakScale: number, seed: number, carve = false): GPUMesh {
  const b = new GeometryBuilder();
  const base = 0;
  for (let iz = 0; iz <= sz; iz++) {
    const vz = iz / sz;
    const z = (vz - 0.5) * depth;
    const zNorm = 1 - Math.abs(z / (depth * 0.5));
    for (let ix = 0; ix <= sx; ix++) {
      const vx = ix / sx;
      const x = (vx - 0.5) * width;
      const r1 = ridgedFbm(x * 0.0085, z * 0.015, seed, 5);
      const r2 = ridgedFbm(x * 0.022, z * 0.028, seed + 11.7, 3);
      const t = carve ? clamp((Math.abs(x) - 34) / 74, 0, 1) : clamp((Math.abs(x) - 22) / 96, 0, 1);
      const sm = t * t * (3 - 2 * t);
      const prof = carve ? sm : 0.62 + 0.55 * sm;
      const h = (r1 * 0.76 + r2 * 0.24) * peakScale * Math.pow(Math.max(0, zNorm), 0.68) * prof;
      b.addVertex(x, Math.max(-2.6, h - 2.6), z + zPos, 0, 1, 0, vx, vz);
    }
  }
  const stride = sx + 1;
  for (let iz = 0; iz < sz; iz++) for (let ix = 0; ix < sx; ix++) {
    const a = base + iz * stride + ix;
    b.addQuad(a, a + stride, a + stride + 1, a + 1);
  }
  // Smooth terrain normals
  const pos = b.positions;
  const nrm = b.normals;
  const idx = b.indices;
  nrm.fill(0);
  for (let i = 0; i < idx.length; i += 3) {
    const i0 = idx[i] * 3, i1 = idx[i + 1] * 3, i2 = idx[i + 2] * 3;
    const e1x = pos[i1] - pos[i0], e1y = pos[i1 + 1] - pos[i0 + 1], e1z = pos[i1 + 2] - pos[i0 + 2];
    const e2x = pos[i2] - pos[i0], e2y = pos[i2 + 1] - pos[i0 + 1], e2z = pos[i2 + 2] - pos[i0 + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    for (const k of [i0, i1, i2]) { nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz; }
  }
  for (let i = 0; i < nrm.length; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l;
  }
  return new GPUMesh(gl, b.build());
}

function drawPlacardCell(ctx: CanvasRenderingContext2D, idx: number, title: string, code: string, dark: boolean) {
  const cols = 5, rows = 20;
  const cw = 1024 / cols, ch = 1024 / rows;
  const x = (idx % cols) * cw, y = Math.floor(idx / cols) * ch;
  ctx.fillStyle = dark ? '#1a1e25' : '#eae4d8';
  ctx.fillRect(x + 1, y + 1, cw - 2, ch - 2);
  ctx.strokeStyle = dark ? '#8d7854' : '#b4ac9e';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 2, y + 2, cw - 4, ch - 4);
  ctx.fillStyle = dark ? '#d1be98' : '#585044';
  ctx.font = '600 10px Inter, Arial, sans-serif';
  ctx.fillText(code, x + 8, y + 16, cw - 16);
  ctx.fillStyle = dark ? '#f6f1e8' : '#181b19';
  ctx.font = '600 13px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, x + 8, y + 36, cw - 16);
  return { u0: (x + 1) / 1024, u1: (x + cw - 1) / 1024, v0: 1 - (y + ch - 1) / 1024, v1: 1 - (y + 1) / 1024 };
}

function makeMoodSettings(mood: LightingMood, tex: SceneTextures): RenderSettings {
  if (mood === 'golden') {
    return {
      sunDir: [-0.72, 0.24, -0.65],
      sunColor: [1.0, 0.56, 0.24],
      sunIntensity: 3.8,
      skyZenith: [0.18, 0.28, 0.54],
      skyHorizon: [0.98, 0.52, 0.26],
      cloudColor: [1.0, 0.68, 0.42],
      cloudShadow: [0.34, 0.24, 0.34],
      fogColor: [0.80, 0.52, 0.36],
      fogRange: [120, 430],
      ambientColor: [0.58, 0.44, 0.48],
      ambientLift: 0.09,
      nightFactor: 0.0,
      exposure: 1.15,
      contrast: 1.07,
      saturation: 1.14,
      vignette: 0.18,
      warmTint: [1.08, 0.97, 0.88],
      coolShadow: [0.90, 0.96, 1.08],
      bloomStrength: 0.18,
      bloomThreshold: 1.12,
      lightmapTex: tex.lightmaps.golden,
      envMapTex: tex.hdri,
      aoEnabled: true,
      aoStrength: 0.55,
      planarEnabled: true,
      fxaaEnabled: false,
      dofEnabled: false,
      dofFocus: 11.4,
      dofAperture: 0.0004,
      pixelRatio: 1.25,
    };
  }
  if (mood === 'evening') {
    return {
      sunDir: [-0.35, 0.35, -0.87],
      sunColor: [0.36, 0.52, 0.90],
      sunIntensity: 0.35,
      skyZenith: [0.02, 0.05, 0.13],
      skyHorizon: [0.10, 0.16, 0.30],
      cloudColor: [0.18, 0.24, 0.38],
      cloudShadow: [0.05, 0.07, 0.14],
      fogColor: [0.06, 0.09, 0.18],
      fogRange: [105, 390],
      ambientColor: [0.14, 0.20, 0.36],
      ambientLift: 0.045,
      nightFactor: 1.0,
      exposure: 1.08,
      contrast: 1.08,
      saturation: 1.10,
      vignette: 0.22,
      warmTint: [1.08, 0.98, 0.88],
      coolShadow: [0.88, 0.94, 1.08],
      bloomStrength: 0.26,
      bloomThreshold: 0.95,
      lightmapTex: tex.lightmaps.evening,
      envMapTex: tex.hdri,
      aoEnabled: true,
      aoStrength: 0.54,
      planarEnabled: true,
      fxaaEnabled: false,
      dofEnabled: false,
      dofFocus: 11.4,
      dofAperture: 0.0004,
      pixelRatio: 1.25,
    };
  }
  return {
    sunDir: [0.66, 0.42, -0.62],
    sunColor: [1.0, 0.93, 0.82],
    sunIntensity: 3.2,
    skyZenith: [0.14, 0.34, 0.68],
    skyHorizon: [0.72, 0.82, 0.94],
    cloudColor: [0.98, 0.99, 1.0],
    cloudShadow: [0.56, 0.64, 0.76],
    fogColor: [0.70, 0.80, 0.90],
    fogRange: [125, 440],
    ambientColor: [0.40, 0.52, 0.70],
    ambientLift: 0.12,
    nightFactor: 0.0,
    exposure: 1.18,
    contrast: 1.06,
    saturation: 1.08,
    vignette: 0.16,
    warmTint: [1.03, 1.0, 0.96],
    coolShadow: [0.94, 0.98, 1.04],
    bloomStrength: 0.14,
    bloomThreshold: 1.22,
    lightmapTex: tex.lightmaps.morning,
    envMapTex: tex.hdri,
    aoEnabled: true,
    aoStrength: 0.52,
    planarEnabled: true,
    fxaaEnabled: false,
    dofEnabled: false,
    dofFocus: 11.4,
    dofAperture: 0.0004,
    pixelRatio: 1.25,
  };
}

export async function buildMuseumScene(
  ctx: GLContext,
  onProgress?: (pct: number) => void,
  onGlbLoaded?: () => void,
): Promise<MuseumScene> {
  const gl = ctx.gl;
  const ownedMeshes: GPUMesh[] = [];
  const ownedTex: WebGLTexture[] = [];
  const loadedGLBs: LoadedGLB[] = [];
  const renderItems: RenderItem[] = [];
  const interactables: InteractiveTarget[] = [];
  const paintings: MountedPainting[] = [];

  const trackMesh = (m: GPUMesh) => { ownedMeshes.push(m); return m; };
  const trackTex = (t: WebGLTexture) => { ownedTex.push(t); return t; };

  const textures = await loadSceneTextures(ctx, onProgress);
  const manifestRes = await fetch(assetUrl('/art/manifest.json'));
  const manifest = (await manifestRes.json()) as ArtItem[];
  onProgress?.(68);

  const byCat = new Map<number, ArtItem[]>();
  for (const it of manifest) {
    if (!byCat.has(it.category)) byCat.set(it.category, []);
    byCat.get(it.category)!.push(it);
  }

  // Material lookup mapping CAD geometry buckets to REAL Poly Haven CC0 1K photogrammetry textures!
  const matForBucket = (k: ArchBucketKey): PBRMaterial => {
    switch (k) {
      case 'travertine': return { albedoTex: textures.travertine.albedo, normalTex: textures.travertine.normal, armTex: textures.travertine.arm, baseColor: [0.92, 0.88, 0.82], roughness: 0.72, metallic: 0.02, normalScale: 0.85, useLightmap: true, lightmapStrength: 0.85, envIntensity: 0.6, castShadow: true };
      case 'travertineDark': return { albedoTex: textures.travertine.albedo, normalTex: textures.travertine.normal, armTex: textures.travertine.arm, baseColor: [0.76, 0.71, 0.64], roughness: 0.62, metallic: 0.04, normalScale: 0.72, useLightmap: true, lightmapStrength: 0.85, envIntensity: 0.68, castShadow: false };
      case 'travertineFloor': return { albedoTex: textures.travertine.albedo, normalTex: textures.travertine.normal, armTex: textures.travertine.arm, baseColor: [0.86, 0.83, 0.78], roughness: 0.34, metallic: 0.04, normalScale: 0.38, useLightmap: true, lightmapStrength: 0.88, envIntensity: 0.65, planarReflect: true, planarReflStrength: 0.22 };
      case 'concrete': return { albedoTex: textures.concrete.albedo, normalTex: textures.concrete.normal, armTex: textures.concrete.arm, baseColor: [0.84, 0.81, 0.76], roughness: 0.86, metallic: 0.0, normalScale: 0.9, useLightmap: true, lightmapStrength: 0.95, envIntensity: 0.42 };
      case 'parquet': return { albedoTex: textures.parquet.albedo, normalTex: textures.parquet.normal, armTex: textures.parquet.arm, baseColor: [0.92, 0.82, 0.68], roughness: 0.56, metallic: 0.0, normalScale: 0.35, useLightmap: true, lightmapStrength: 0.9, envIntensity: 0.42 };
      case 'basaltFloor': return { albedoTex: textures.basalt.albedo, normalTex: textures.basalt.normal, armTex: textures.basalt.arm, baseColor: [0.36, 0.38, 0.44], roughness: 0.28, metallic: 0.06, normalScale: 0.42, useLightmap: true, lightmapStrength: 0.75, envIntensity: 0.72, planarReflect: true, planarReflStrength: 0.34 };
      case 'slate': return { albedoTex: textures.slate.albedo, normalTex: textures.slate.normal, armTex: textures.slate.arm, baseColor: [0.46, 0.49, 0.54], roughness: 0.54, metallic: 0.08, normalScale: 0.85, useLightmap: false, envIntensity: 0.65, castShadow: true };
      case 'plasterWarm': return { albedoTex: textures.plaster.albedo, normalTex: textures.plaster.normal, armTex: textures.plaster.arm, baseColor: [0.95, 0.92, 0.87], roughness: 0.92, metallic: 0.0, normalScale: 0.45, useLightmap: true, lightmapStrength: 0.95, envIntensity: 0.38, castShadow: true };
      case 'plasterDark': return { albedoTex: textures.plaster.albedo, normalTex: textures.plaster.normal, armTex: textures.plaster.arm, baseColor: [0.22, 0.24, 0.30], roughness: 0.82, metallic: 0.04, normalScale: 0.45, useLightmap: true, lightmapStrength: 0.70, envIntensity: 0.44, castShadow: true };
      case 'brass': return { baseColor: [0.84, 0.66, 0.36], roughness: 0.22, metallic: 0.92, envIntensity: 1.15 };
      case 'bronze': return { baseColor: [0.62, 0.46, 0.25], roughness: 0.30, metallic: 0.88, envIntensity: 1.0 };
      case 'bronzeDark': return { baseColor: [0.16, 0.14, 0.12], roughness: 0.38, metallic: 0.82, envIntensity: 0.72, castShadow: true };
      case 'warmCove': return { baseColor: [1, 0.9, 0.72], emissiveColor: [1.0, 0.82, 0.52], emissiveIntensity: 1.65, unlit: true };
      case 'coolCove': return { baseColor: [0.92, 0.95, 1.0], emissiveColor: [0.82, 0.90, 1.0], emissiveIntensity: 1.1, unlit: true };
      case 'skylightGlow': return { baseColor: [0.95, 0.97, 1.0], emissiveColor: [0.88, 0.94, 1.0], emissiveIntensity: 1.35, unlit: true };
      case 'louverOak': return { albedoTex: textures.parquet.albedo, baseColor: [0.76, 0.60, 0.42], roughness: 0.72, envIntensity: 0.35 };
      case 'gravel': return { albedoTex: textures.pebbles.albedo, normalTex: textures.pebbles.normal, armTex: textures.pebbles.arm, baseColor: [0.86, 0.85, 0.82], roughness: 0.88, normalScale: 1.2, useLightmap: true, lightmapStrength: 0.9 };
      case 'pierWood': return { albedoTex: textures.pierDeck, normalTex: textures.bark.normal, armTex: textures.bark.arm, baseColor: [1.0, 0.88, 0.74], uvScale: [1.2, 1.2], roughness: 0.74, normalScale: 0.28, envIntensity: 0.52 };
      case 'glass': return { baseColor: [0.84, 0.91, 0.95], roughness: 0.08, metallic: 0.02, opacity: 0.075, transparent: true, doubleSide: true, envIntensity: 0.65 };
      case 'ceramic': return { baseColor: [0.96, 0.94, 0.90], roughness: 0.14, metallic: 0.02, envIntensity: 0.9 };
    }
  };

  // Upload CAD Museum Geometry Buckets (~20 total draw calls for the ENTIRE museum!)
  const archBuckets = buildMuseumGeometry();
  const ident = m4.create();
  for (const [key, b] of archBuckets.entries()) {
    if (b.builder.vertexCount === 0) continue;
    const mesh = trackMesh(new GPUMesh(gl, b.builder.build()));
    renderItems.push({ id: `arch-${key}`, mesh, model: ident, material: matForBucket(key) });
  }

  // Sky Dome
  const skyB = new GeometryBuilder();
  skyB.addSphere(460, 28, 18, 0, 0, 0, true);
  renderItems.push({ kind: 'sky', mesh: trackMesh(new GPUMesh(gl, skyB.build())), model: ident, material: {} });

  // Serrated Ridged-Multifractal Swiss Alps
  for (const [w, d, sx, sz, z, peak, seed, carve] of [
    [820, 145, 160, 40, -312, 128, 2.1, false],
    [640, 105, 120, 30, -218, 76, 6.4, false],
    [520, 96, 96, 24, -138, 34, 9.2, true],
  ] as const) {
    renderItems.push({ kind: 'mountain', mesh: trackMesh(buildMountainMesh(gl, w, d, sx, sz, z, peak, seed, carve)), model: ident, material: {} });
  }

  // Exterior Green Lawn behind South Forecourt Plaza
  const lawnB = new GeometryBuilder();
  lawnB.addPlaneXZ(520, 260, 0, -1.12, 85, 0.1);
  renderItems.push({ mesh: trackMesh(new GPUMesh(gl, lawnB.build())), model: ident, material: { baseColor: [0.18, 0.25, 0.16], roughness: 0.96, envIntensity: 0.25 } });

  // Water Surfaces (Rotunda Pool, Helvetia Rill, Oneiric Mirror Pool, Plaza Fountain, Alpine Lake!)
  const addWater = (id: string, b: GeometryBuilder, w: NonNullable<RenderItem['water']>) => {
    const it: RenderItem = { id, kind: 'water', mesh: trackMesh(new GPUMesh(gl, b.build())), model: ident, material: { transparent: true }, water: w };
    renderItems.push(it);
    return it;
  };
  const rotWB = new GeometryBuilder(); rotWB.addDiskXZ(DIMENSIONS.ROTUNDA_POOL_R + 0.08, 48, 0, -0.04, 0, 0.1);
  addWater('water-rotunda', rotWB, { deepColor: [0.03, 0.09, 0.14], shallowColor: [0.09, 0.20, 0.26], reflectivity: 0.94, opacity: 0.88, rippleFreq: 0.38, rippleStrength: 0.85 });
  const rillWB = new GeometryBuilder(); rillWB.addPlaneXZ(3.8, 10.6, -36.3, 0.04, -6.2, 0.2);
  addWater('water-rill', rillWB, { deepColor: [0.05, 0.14, 0.18], shallowColor: [0.16, 0.30, 0.34], reflectivity: 0.88, opacity: 0.82, rippleFreq: 0.55, rippleStrength: 1.4 });
  const mirWB = new GeometryBuilder(); mirWB.addPlaneXZ(11.72, 13.72, 36.0, -0.06, -6.0, 0.2);
  addWater('water-mirror', mirWB, { deepColor: [0.008, 0.012, 0.022], shallowColor: [0.016, 0.024, 0.038], reflectivity: 0.96, opacity: 0.96, rippleFreq: 0.28, rippleStrength: 0.38 });
  const lakeWB = new GeometryBuilder(); lakeWB.addPlaneXZ(740, 340, 0, -1.6, -188, 0.05);
  addWater('water-lake', lakeWB, { deepColor: [0.04, 0.10, 0.18], shallowColor: [0.10, 0.20, 0.30], reflectivity: 0.94, opacity: 0.96, isLake: true, rippleFreq: 0.06, rippleStrength: 0.95 });
  const fntWB = new GeometryBuilder(); fntWB.addDiskXZ(3.15, 36, 0, -0.30, 38.5, 0.2);
  addWater('water-fountain', fntWB, { deepColor: [0.05, 0.16, 0.24], shallowColor: [0.12, 0.28, 0.36], reflectivity: 0.90, opacity: 0.90, rippleFreq: 0.85, rippleStrength: 1.4 });

  // Volumetric Fresnel God-Ray Shafts (Oculus, Courtyard, WC Temple, Secret Vault!)
  const addRay = (topR: number, botR: number, h: number, pos: Vec3, col: Vec3, opacity: number) => {
    const rb = new GeometryBuilder();
    rb.addCylinder(topR, botR, h, 32, 0, 0, 0, { openEnded: true });
    const mod = m4.create(); m4.fromEulerYXZ(mod, pos[0], pos[1], pos[2], 0, 0, 0);
    const it: RenderItem = { kind: 'godray', mesh: trackMesh(new GPUMesh(gl, rb.build())), model: mod, material: { transparent: true }, godray: { color: col, opacity } };
    renderItems.push(it);
    return it;
  };
  const oculusRay = addRay(3.9, 6.2, 19.6, [0.4, 9.4, -0.4], [1.0, 0.94, 0.82], 0.075);
  const ctRay = addRay(4.2, 5.4, 12.2, [-36.0, 5.8, -6.2], [1.0, 0.95, 0.84], 0.055);
  addRay(1.4, 2.2, 5.4, [13.6, 2.7, 20.9], [1.0, 0.86, 0.58], 0.095);
  addRay(1.0, 2.0, 5.4, [-13.2, 2.7, 20.9], [1.0, 0.84, 0.54], 0.11);

  // Entry & Exterior Stone Friezes + Engraved Salon Signage
  const intFriezeTex = trackTex(makeFriezeTexture(ctx, 'KUNSTHALLE   TRAPANOTTO', '#dfd5c5', '#211c16'));
  const intFB = new GeometryBuilder(); intFB.addPlaneXY(8.6, 0.92, 0, 4.98, 16.84);
  renderItems.push({ mesh: trackMesh(new GPUMesh(gl, intFB.build())), model: ident, material: { albedoTex: intFriezeTex, roughness: 0.72, unlit: false } });
  const extFriezeTex = trackTex(makeFriezeTexture(ctx, 'KUNSTHALLE   TRAPANOTTO', '#dfd6c7', '#17120d'));
  const extFB = new GeometryBuilder(); extFB.addPlaneXY(11.0, 1.08, 0, 6.1, 26.86);
  renderItems.push({ mesh: trackMesh(new GPUMesh(gl, extFB.build())), model: ident, material: { albedoTex: extFriezeTex, roughness: 0.68 } });

  for (const cat of CATEGORIES) {
    const isD = cat.wing === 'oneiric';
    const tex = trackTex(makeSignTexture(ctx, `${isD ? 'Oneiric' : 'Helvetia'} · ${cat.floor === 0 ? 'EG' : 'OG'} · Saal ${String(cat.id + 1).padStart(2, '0')}`, cat.name, cat.accent, isD));
    const sb = new GeometryBuilder(); sb.addPlaneXY(3.0, 0.56);
    const mod = m4.create();
    const [nx, , nz] = cat.labelNormal;
    m4.fromPosRotY(mod, cat.labelPos[0] + nx * 0.045, cat.labelPos[1], cat.labelPos[2] + nz * 0.045, Math.atan2(nx, nz));
    renderItems.push({ mesh: trackMesh(new GPUMesh(gl, sb.build())), model: mod, material: { albedoTex: tex, transparent: true, unlit: true, polygonOffset: true } });
  }

  // Botanical Courtyard Olive & Silver Birch Trees (multi-order tapered bark + instanced foliage cards!)
  const addTree = (species: 'olive' | 'birch', tx: number, tz: number, h: number) => {
    const tb = new GeometryBuilder();
    tb.addCylinder(0.20, 0.34, h * 0.44, 12, tx, h * 0.22, tz);
    const leafMats: number[] = [];
    const leafCols: number[] = [];
    const limbs = species === 'olive' ? 6 : 5;
    for (let i = 0; i < limbs; i++) {
      const a = (i / limbs) * Math.PI * 2 + (species === 'olive' ? 0.2 : 0.6);
      const r = species === 'olive' ? 2.1 : 1.7;
      const topY = h * (species === 'olive' ? 0.82 : 0.90);
      const p0: Vec3 = [tx, h * 0.38, tz];
      const p1: Vec3 = [tx + Math.cos(a) * r * 0.55, h * 0.62, tz + Math.sin(a) * r * 0.55];
      const p2: Vec3 = [tx + Math.cos(a) * r, topY, tz + Math.sin(a) * r];
      tb.addTube([p0, p1, p2], species === 'olive' ? 0.11 : 0.075, 6);
      for (let k = 0; k < 38; k++) {
        const t = 0.28 + (k % 13) * 0.06;
        const px = p1[0] + (p2[0] - p1[0]) * t + Math.sin(k * 5.7 + i) * 1.1;
        const py = p1[1] + (p2[1] - p1[1]) * t + Math.cos(k * 3.1 + i) * 0.65;
        const pz = p1[2] + (p2[2] - p1[2]) * t + Math.cos(k * 4.9 - i) * 1.1;
        const mat = m4.create();
        const sc = 0.92 + ((k * 13) % 10) * 0.065;
        m4.fromEulerYXZ(mat, px, py, pz, (k % 3 - 1) * 0.42, k * 1.15 + i, 0, sc, sc, sc);
        leafMats.push(...mat);
        const shade = 0.68 + ((k * 7) % 10) * 0.038;
        leafCols.push(shade, shade, shade);
      }
    }
    renderItems.push({
      mesh: trackMesh(new GPUMesh(gl, tb.build())),
      model: ident,
      material: species === 'olive'
        ? { albedoTex: textures.bark.albedo, normalTex: textures.bark.normal, armTex: textures.bark.arm, baseColor: [0.68, 0.64, 0.56], roughness: 0.92, useLightmap: true }
        : { albedoTex: textures.plaster.albedo, baseColor: [0.88, 0.86, 0.82], roughness: 0.82, useLightmap: true },
    });
    const cb = new GeometryBuilder(); cb.addPlaneXY(0.82, 0.88);
    const leafMesh = trackMesh(new GPUMesh(gl, cb.build()));
    leafMesh.attachInstances(new Float32Array(leafMats), new Float32Array(leafCols));
    renderItems.push({
      mesh: leafMesh,
      model: ident,
      material: { albedoTex: species === 'olive' ? textures.oliveSprig : textures.birchSprig, alphaTest: 0.42, doubleSide: true, roughness: 0.66, windAmp: 0.018 },
    });
  };
  addTree('olive', -33.4, -7.6, 6.6);
  addTree('birch', -39.6, -3.2, 8.2);

  // 340 Instanced Feathery Alpine Spruces lining Lakeshore + Terrace/Plaza Planters!
  const spruceCardB = new GeometryBuilder();
  spruceCardB.addPlaneXY(5.6, 8.8, 0, 4.4, 0);
  const crossM = m4.create(); m4.fromPosRotY(crossM, 0, 0, 0, Math.PI / 2);
  const spCross = new GeometryBuilder(); spCross.addPlaneXY(5.6, 8.8, 0, 4.4, 0);
  spruceCardB.appendTransformed(spCross, crossM);
  const spMats: number[] = [];
  const spCols: number[] = [];
  for (let i = 0; i < 340; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tx = side * (42 + ((i * 17.3) % 148));
    const tz = -108 - ((i * 9.7) % 62);
    const sc = 0.85 + ((i * 0.37) % 1.15);
    const el = -1.2 + Math.max(0, (Math.abs(tx) - 42) * 0.14);
    const mat = m4.create();
    m4.fromPosRotY(mat, tx, el, tz, i * 1.13, sc * 0.92, sc * (0.98 + (i % 3) * 0.15), sc * 0.92);
    spMats.push(...mat);
    const sh = 0.44 + ((i * 0.14) % 0.24);
    spCols.push(sh * 0.86, sh, sh * 0.90);
  }
  for (const [tx, ty, tz, sc] of [[-11.3, 0.56, -46.8, 0.38], [-10.3, 0.56, -46.8, 0.30], [10.3, 0.56, -46.8, 0.38], [11.3, 0.56, -46.8, 0.30], [-15.2, -0.02, 42.5, 0.44], [15.2, -0.02, 42.5, 0.44]]) {
    const mat = m4.create(); m4.fromPosRotY(mat, tx, ty, tz, tx * 0.4, sc, sc, sc);
    spMats.push(...mat); spCols.push(0.95, 1.0, 0.95);
  }
  const spruceInst = trackMesh(new GPUMesh(gl, spruceCardB.build()));
  spruceInst.attachInstances(new Float32Array(spMats), new Float32Array(spCols));
  renderItems.push({ mesh: spruceInst, model: ident, material: { albedoTex: textures.spruceCard, alphaTest: 0.42, doubleSide: true, roughness: 0.9 } });

  // Outdoor Weather Particles (single-draw-call snow / fireflies!)
  const wCount = 800;
  const wPos = new Float32Array(wCount * 3);
  const wNorm = new Float32Array(wCount * 3);
  const wUv = new Float32Array(wCount * 2);
  const wBox = aabbEmpty();
  for (let i = 0; i < wCount; i++) {
    const zp = i % 3;
    wPos[i * 3] = zp === 2 ? -42 + ((i * 3.7) % 12) : ((i * 7.3) % 44) - 22;
    wPos[i * 3 + 1] = ((i * 1.9) % 13) - 0.5;
    wPos[i * 3 + 2] = zp === 0 ? -38 - ((i * 4.7) % 28) : zp === 1 ? 26 + ((i * 5.3) % 22) : -13 + ((i * 4.1) % 14);
    aabbExpand(wBox, wPos[i * 3], wPos[i * 3 + 1], wPos[i * 3 + 2]);
  }
  const weatherMesh = trackMesh(new GPUMesh(gl, { positions: wPos, normals: wNorm, uvs: wUv, aabb: wBox }));
  const weatherItem: RenderItem = { kind: 'points', mesh: weatherMesh, model: ident, visible: false, material: { transparent: true }, points: { color: [0.95, 0.97, 1.0], opacity: 0.85, size: 0.22 } };
  renderItems.push(weatherItem);

  // =========================================================================
  // ALL 200 FRAMED PAINTINGS (Merged Oak/Bronze Frames + 2×1024 Placard Atlases + Progressive Textures!)
  // =========================================================================
  const fw = DIMENSIONS.ART_FRAME_W, fh = DIMENSIONS.ART_FRAME_H;
  const backLightB = new GeometryBuilder(), backDarkB = new GeometryBuilder();
  const oakFrameB = new GeometryBuilder(), bronzeFrameB = new GeometryBuilder();
  const shadowLightB = new GeometryBuilder(), shadowDarkB = new GeometryBuilder();
  const iesLightB = new GeometryBuilder(), iesDarkB = new GeometryBuilder();
  const placLightB = new GeometryBuilder(), placDarkB = new GeometryBuilder();

  const aLightCan = document.createElement('canvas'); aLightCan.width = aLightCan.height = 1024;
  const aLightCtx = aLightCan.getContext('2d')!;
  const aDarkCan = document.createElement('canvas'); aDarkCan.width = aDarkCan.height = 1024;
  const aDarkCtx = aDarkCan.getContext('2d')!;
  let li = 0, di = 0;

  const canvasProto = trackMesh(new GPUMesh(gl, (() => { const b = new GeometryBuilder(); b.addPlaneXY(fw, fh); return b.build(); })()));

  for (const slot of PAINTING_SLOTS) {
    const art = (byCat.get(slot.category) ?? [])[slot.indexInCategory];
    if (!art) continue;
    const isD = slot.wing === 'oneiric';
    const hm = m4.create();
    const rotY = Math.atan2(slot.normal[0], slot.normal[2]);
    m4.fromPosRotY(hm, slot.position[0], slot.position[1], slot.position[2], rotY);

    const tmp = new GeometryBuilder();
    tmp.addBox(fw + 0.16, fh + 0.16, 0.055, 0, 0, -0.0275);
    (isD ? backDarkB : backLightB).appendTransformed(tmp, hm);

    const fB = slot.frameStyle === 'oak' ? oakFrameB : bronzeFrameB;
    const ft = new GeometryBuilder();
    ft.addBox(fw + 0.22, 0.065, 0.105, 0, fh / 2 + 0.08, 0.008);
    ft.addBox(fw + 0.22, 0.065, 0.105, 0, -fh / 2 - 0.08, 0.008);
    ft.addBox(0.065, fh + 0.03, 0.105, -fw / 2 - 0.08, 0, 0.008);
    ft.addBox(0.065, fh + 0.03, 0.105, fw / 2 + 0.08, 0, 0.008);
    fB.appendTransformed(ft, hm);

    const shT = new GeometryBuilder(); shT.addPlaneXY(fw + 0.26, fh + 0.26, 0, 0, -0.044);
    (isD ? shadowDarkB : shadowLightB).appendTransformed(shT, hm);

    const iesT = new GeometryBuilder(); iesT.addPlaneXY(fw + 1.4, fh + 2.1, 0, 0.12, -0.038);
    (isD ? iesDarkB : iesLightB).appendTransformed(iesT, hm);

    const code = `KT-${String(slot.category + 1).padStart(2, '0')}.${String(slot.indexInCategory + 1).padStart(2, '0')}`;
    const uvs = isD ? drawPlacardCell(aDarkCtx, di++, art.title, code, true) : drawPlacardCell(aLightCtx, li++, art.title, code, false);
    const pT = new GeometryBuilder(); pT.addPlaneXY(0.48, 0.14, 0, -fh / 2 - 0.25, -0.028, uvs.u0, uvs.v0, uvs.u1, uvs.v1);
    (isD ? placDarkB : placLightB).appendTransformed(pT, hm);

    const cm = m4.create();
    const locT = m4.create(); m4.fromEulerYXZ(locT, 0, 0, 0.012, 0, 0, 0);
    m4.multiply(cm, hm, locT);
    const artItem: RenderItem = {
      mesh: canvasProto,
      model: cm,
      material: { baseColor: isD ? [0.22, 0.24, 0.28] : [0.76, 0.74, 0.70], roughness: 0.80, emissiveColor: [1, 1, 1], emissiveIntensity: isD ? 0.04 : 0.015, envIntensity: 0.14 },
    };
    renderItems.push(artItem);
    const halfX = Math.abs(slot.normal[0]) > 0.5 ? 0.2 : fw * 0.5;
    const halfZ = Math.abs(slot.normal[2]) > 0.5 ? 0.2 : fw * 0.5;
    paintings.push({ slot, art, item: artItem, loadedLevel: 'none', worldCenter: slot.position, halfExtents: [halfX, fh * 0.5, halfZ] });
  }

  const pushB = (b: GeometryBuilder, mat: PBRMaterial) => {
    if (b.vertexCount === 0) return;
    renderItems.push({ mesh: trackMesh(new GPUMesh(gl, b.build())), model: ident, material: mat });
  };
  pushB(backLightB, { baseColor: [0.90, 0.87, 0.82], roughness: 0.9 });
  pushB(backDarkB, { baseColor: [0.11, 0.12, 0.14], roughness: 0.85 });
  pushB(oakFrameB, { albedoTex: textures.parquet.albedo, baseColor: [0.68, 0.52, 0.36], roughness: 0.55 });
  pushB(bronzeFrameB, { baseColor: [0.64, 0.48, 0.25], roughness: 0.30, metallic: 0.88, envIntensity: 1.0 });
  pushB(shadowLightB, { baseColor: [0.06, 0.07, 0.08], opacity: 0.22, transparent: true, unlit: true, polygonOffset: true });
  pushB(shadowDarkB, { baseColor: [0.03, 0.04, 0.05], opacity: 0.48, transparent: true, unlit: true, polygonOffset: true });
  pushB(iesLightB, { albedoTex: textures.iesWash, baseColor: [1, 0.94, 0.84], opacity: 0.16, transparent: true, additive: true, unlit: true, polygonOffset: true });
  pushB(iesDarkB, { albedoTex: textures.iesWash, baseColor: [1, 0.84, 0.62], opacity: 0.32, transparent: true, additive: true, unlit: true, polygonOffset: true });
  const aLightTex = trackTex(uploadCanvasTexture(ctx, aLightCan, { srgb: true, repeat: false }));
  const aDarkTex = trackTex(uploadCanvasTexture(ctx, aDarkCan, { srgb: true, repeat: false }));
  pushB(placLightB, { albedoTex: aLightTex, unlit: true, polygonOffset: true });
  pushB(placDarkB, { albedoTex: aDarkTex, unlit: true, polygonOffset: true });

  // =========================================================================
  // BESPOKE ROTUNDA ARMILLARY SPHERE + NON-BLOCKING NATIVE GLB SCULPTURES!
  // =========================================================================
  const rotatingItems: Array<{ items: RenderItem[]; baseX: number; baseY: number; baseZ: number; baseRotY: number; speed: number }> = [];
  for (const spec of SCULPTURES) {
    if (spec.pedestalH > 0) {
      const pb = new GeometryBuilder();
      pb.addCylinder(spec.pedestalR * 0.96, spec.pedestalR, spec.pedestalH, 40, spec.x, spec.y + spec.pedestalH / 2, spec.z);
      pushB(pb, matForBucket(spec.pedestalStyle === 'basalt' ? 'slate' : 'travertine'));
      const cb = new GeometryBuilder();
      cb.addTorus(spec.pedestalR * 0.97, 0.022, 8, 32, spec.x, spec.y + spec.pedestalH, spec.z);
      cb.addTorus(spec.pedestalR * 0.97, 0.022, 8, 32, spec.x, spec.y + 0.02, spec.z);
      pushB(cb, matForBucket('brass'));
    }
    if (spec.id === 'hero-glacial') {
      const baseB = new GeometryBuilder();
      baseB.addCylinder(0.42, 0.56, 0.72, 32, 0, 0.36, 0);
      const coreB = new GeometryBuilder(); coreB.addSphere(0.52, 32, 24, 0, 1.88, 0);
      const rB = new GeometryBuilder();
      rB.addCylinder(0.14, 0.24, 0.48, 24, 0, 0.88, 0);
      const r1 = new GeometryBuilder(); r1.addTorus(0.92, 0.048, 12, 56, 0, 0, 0);
      const rm1 = m4.create(); m4.fromEulerYXZ(rm1, 0, 1.88, 0, 0.52, 0.35, 0.18);
      rB.appendTransformed(r1, rm1);
      const r2 = new GeometryBuilder(); r2.addTorus(1.16, 0.036, 12, 64, 0, 0, 0);
      const rm2 = m4.create(); m4.fromEulerYXZ(rm2, 0, 1.88, 0, -0.68, 0.92, 0.42);
      rB.appendTransformed(r2, rm2);
      const heroItems: RenderItem[] = [
        { mesh: trackMesh(new GPUMesh(gl, baseB.build())), model: m4.create(), material: matForBucket('slate') },
        { mesh: trackMesh(new GPUMesh(gl, coreB.build())), model: m4.create(), material: { albedoTex: textures.travertine.albedo, baseColor: [0.95, 0.92, 0.87], roughness: 0.28, envIntensity: 0.9 } },
        { mesh: trackMesh(new GPUMesh(gl, rB.build())), model: m4.create(), material: matForBucket('brass') },
      ];
      heroItems.forEach((h) => renderItems.push(h));
      rotatingItems.push({ items: heroItems, baseX: spec.x, baseY: spec.y + spec.pedestalH, baseZ: spec.z, baseRotY: 0.14, speed: 0.12 });
    } else if (spec.kind === 'glb' && spec.url) {
      loadGLB(ctx, assetUrl(spec.url), spec.targetHeight)
        .then((glb) => {
          loadedGLBs.push(glb);
          const baseRot = spec.id === 'apse-key' ? Math.PI * 0.5 : spec.id === 'oneiric-clock' ? -Math.PI * 0.62 : 0;
          const groupItems: RenderItem[] = [];
          for (const prim of glb.primitives) {
            const mod = m4.create();
            const placement = m4.create();
            m4.fromPosRotY(placement, spec.x, spec.y + spec.pedestalH, spec.z, baseRot);
            m4.multiply(mod, placement, prim.worldMatrix);
            const it: RenderItem = {
              mesh: prim.mesh,
              model: mod,
              material: {
                albedoTex: prim.baseColorTex ?? ctx.whiteTex,
                baseColor: [prim.baseColor[0], prim.baseColor[1], prim.baseColor[2]],
                roughness: prim.roughness,
                metallic: prim.metallic,
                envIntensity: 1.15,
                castShadow: true,
              },
            };
            renderItems.push(it);
            groupItems.push(it);
          }
          void groupItems;
          onGlbLoaded?.();
        })
        .catch(() => {});
    } else {
      const fb = new GeometryBuilder(); fb.addTorus(0.45, 0.14, 14, 48, 0, spec.targetHeight * 0.5, 0);
      const it: RenderItem = { mesh: trackMesh(new GPUMesh(gl, fb.build())), model: m4.create(), material: matForBucket('brass') };
      renderItems.push(it);
      rotatingItems.push({ items: [it], baseX: spec.x, baseY: spec.y + spec.pedestalH, baseZ: spec.z, baseRotY: 0, speed: 0.16 });
    }
  }

  // =========================================================================
  // INTERACTIVE DOORS, WC TEMPLE "THRONSAAL" & SECRET VIP VAULT "SCHATZKAMMER"
  // =========================================================================
  let onSfx: ((k: SoundEffectKind) => void) | undefined;
  let onVaultDiscovered: (() => void) | undefined;
  let wcOpen = false, wcAngle = 0;
  let lidOpen = false, lidAngle = 0;
  let faucetOn = false;
  let flushTimer = 6.0;
  let pedestalY = 0.06;
  let vaultOpen = false, vaultDiscovered = false, vaultSlide = 0;
  let southOpen = true, southAngle = 1.28;
  let northOpen = true, northAngle = -1.28;
  let courtyardOpen = true, courtyardAngle = 1.18;

  const makeBoxItem = (w: number, h: number, d: number, cx: number, cy: number, cz: number, mat: PBRMaterial): RenderItem => {
    const b = new GeometryBuilder(); b.addBox(w, h, d, cx, cy, cz, 0.35);
    const it: RenderItem = { mesh: trackMesh(new GPUMesh(gl, b.build())), model: m4.create(), material: mat };
    renderItems.push(it);
    return it;
  };

  // WC Temple Door
  const wcDoorItem = makeBoxItem(0.14, 3.56, 2.32, 0, 1.78, 1.16, matForBucket('bronzeDark'));
  interactables.push({
    id: 'wc-door', title: 'WC-Tempel · Thronsaal', getLabel: () => (wcOpen ? 'Tür schließen' : 'Tempel betreten'),
    getCenter: () => [8.62, 1.78, 20.6], halfExtents: [0.6, 1.8, 1.2], maxDist: 5.5,
    onInteract: () => { wcOpen = !wcOpen; onSfx?.('door'); },
  });

  // Rising Marble & Brass Throne Pedestal + Ceramic Throne + Lid + Flush + Faucet
  const pedDiscB = new GeometryBuilder(); pedDiscB.addCylinder(1.85, 1.92, 0.48, 48, 0, -0.24, 0);
  const pedDiscItem: RenderItem = { mesh: trackMesh(new GPUMesh(gl, pedDiscB.build())), model: m4.create(), material: matForBucket('travertine') };
  const pedRimB = new GeometryBuilder(); pedRimB.addTorus(1.84, 0.032, 8, 48, 0, 0.005, 0);
  const pedRimItem: RenderItem = { mesh: trackMesh(new GPUMesh(gl, pedRimB.build())), model: m4.create(), material: matForBucket('brass') };
  const bowlB = new GeometryBuilder();
  bowlB.addCylinder(0.24, 0.30, 0.42, 28, 0.92, 0.21, 0);
  bowlB.addTorus(0.24, 0.055, 10, 32, 0.92, 0.44, 0);
  bowlB.addBox(0.28, 0.92, 0.56, 1.28, 0.46, 0);
  const bowlItem: RenderItem = { mesh: trackMesh(new GPUMesh(gl, bowlB.build())), model: m4.create(), material: matForBucket('ceramic') };
  const lidB = new GeometryBuilder(); lidB.addCylinder(0.26, 0.26, 0.035, 28, -0.24, 0.02, 0);
  const lidItem: RenderItem = { mesh: trackMesh(new GPUMesh(gl, lidB.build())), model: m4.create(), material: matForBucket('ceramic') };
  const flushBtnB = new GeometryBuilder(); flushBtnB.addCylinder(0.068, 0.068, 0.04, 20, 1.28, 0.95, 0);
  const flushBtnItem: RenderItem = { mesh: trackMesh(new GPUMesh(gl, flushBtnB.build())), model: m4.create(), material: matForBucket('brass') };
  const swirlB = new GeometryBuilder(); swirlB.addDiskXZ(0.18, 28, 0, 0, 0, 1);
  const swirlItem: RenderItem = { mesh: trackMesh(new GPUMesh(gl, swirlB.build())), model: m4.create(), material: { baseColor: [0.35, 0.65, 0.78], emissiveColor: [0.4, 0.75, 0.9], emissiveIntensity: 0.4, transparent: true, opacity: 0.85, unlit: true } };
  renderItems.push(pedDiscItem, pedRimItem, bowlItem, lidItem, flushBtnItem, swirlItem);

  const faucetStream = makeBoxItem(0.03, 0.34, 0.03, 11.8, 1.05, 24.28, { baseColor: [0.7, 0.9, 0.96], transparent: true, opacity: 0.8, unlit: true });
  faucetStream.visible = false;

  interactables.push(
    { id: 'wc-lid', title: 'Thron-Deckel', getLabel: () => (lidOpen ? 'Deckel schließen' : 'Deckel öffnen'), getCenter: () => [14.5, pedestalY + 0.55, 20.9], halfExtents: [0.5, 0.5, 0.5], maxDist: 4.5, onInteract: () => { lidOpen = !lidOpen; onSfx?.('door'); } },
    { id: 'wc-flush', title: 'Goldene Spülung', getLabel: () => 'Spülen', getCenter: () => [14.88, pedestalY + 0.95, 20.9], halfExtents: [0.4, 0.4, 0.4], maxDist: 4.5, onInteract: () => { if (flushTimer > 4.0) { flushTimer = 0; onSfx?.('flush'); } } },
    { id: 'wc-faucet', title: 'Monolith-Waschbecken', getLabel: () => (faucetOn ? 'Wasser abstellen' : 'Wasser einschalten'), getCenter: () => [11.8, 1.15, 24.22], halfExtents: [0.8, 0.6, 0.5], maxDist: 4.5, onInteract: () => { faucetOn = !faucetOn; faucetStream.visible = faucetOn; onSfx?.('faucet'); } },
  );

  // Secret VIP Vault Door + Golden Emblem + Kinetic Crystal Prism
  const secretDoorItem = makeBoxItem(0.48, 3.6, 2.48, -8.6, 1.8, 20.6, matForBucket('travertine'));
  const emblemItem = makeBoxItem(0.10, 0.44, 0.44, -8.26, 1.56, 18.85, matForBucket('warmCove'));
  const prismB = new GeometryBuilder(); prismB.addSphere(0.52, 36, 28, 0, 0, 0);
  const prismItem: RenderItem = { mesh: trackMesh(new GPUMesh(gl, prismB.build())), model: m4.create(), material: { baseColor: [1.0, 0.78, 0.32], emissiveColor: [0.95, 0.58, 0.14], emissiveIntensity: 0.34, metallic: 0.94, roughness: 0.16, envIntensity: 1.4 } };
  const vrB = new GeometryBuilder(); vrB.addTorus(1.15, 0.032, 10, 48); vrB.addTorus(1.42, 0.02, 8, 48);
  const vrItem: RenderItem = { mesh: trackMesh(new GPUMesh(gl, vrB.build())), model: m4.create(), material: matForBucket('brass') };
  renderItems.push(prismItem, vrItem);

  const toggleVault = () => {
    vaultOpen = !vaultOpen;
    if (vaultOpen && !vaultDiscovered) { vaultDiscovered = true; onSfx?.('chime'); onVaultDiscovered?.(); }
    else onSfx?.('secret');
  };
  interactables.push(
    { id: 'vault-key', title: 'Geheim-Siegel', getLabel: () => (vaultOpen ? 'Schatzkammer versiegeln' : 'Verborgenen Mechanismus auslösen'), getCenter: () => [-8.26, 1.56, 18.85], halfExtents: [0.4, 0.45, 0.45], maxDist: 4.8, onInteract: toggleVault },
    { id: 'vault-door', title: 'Geheimtür', getLabel: () => (vaultOpen ? 'Steinportal schließen' : 'Steinportal öffnen'), getCenter: () => [-8.6, 1.8, 20.6], halfExtents: [0.5, 1.8, 1.3], maxDist: 4.8, onInteract: toggleVault },
  );

  // Openable Outdoor & Courtyard Doors
  const southL = makeBoxItem(2.34, 4.16, 0.14, 1.17, 2.08, 0, matForBucket('bronzeDark'));
  const southR = makeBoxItem(2.34, 4.16, 0.14, -1.17, 2.08, 0, matForBucket('bronzeDark'));
  const northL = makeBoxItem(3.12, 4.3, 0.06, 1.56, 2.15, 0, matForBucket('glass'));
  const northR = makeBoxItem(3.12, 4.3, 0.06, -1.56, 2.15, 0, matForBucket('glass'));
  const ctDoor = makeBoxItem(2.32, 3.52, 0.06, 1.16, 1.76, 0, matForBucket('glass'));

  interactables.push(
    { id: 'door-south', title: 'Haupteingang · Vorplatz', getLabel: () => (southOpen ? 'Portal schließen' : 'Portal öffnen'), getCenter: () => [0, 2.0, 25.25], halfExtents: [2.4, 2.1, 0.6], maxDist: 6.0, onInteract: () => { southOpen = !southOpen; onSfx?.('door'); } },
    { id: 'door-north', title: 'See-Terrasse', getLabel: () => (northOpen ? 'Terrassentür schließen' : 'Nach draußen öffnen'), getCenter: () => [0, 2.1, DIMENSIONS.APSE_Z_MIN], halfExtents: [3.2, 2.2, 0.6], maxDist: 6.0, onInteract: () => { northOpen = !northOpen; onSfx?.('door'); } },
    { id: 'door-courtyard', title: 'Botanischer Lichthof', getLabel: () => (courtyardOpen ? 'Lichthoftür schließen' : 'Lichthof betreten'), getCenter: () => [-36.0, 1.75, 1.0], halfExtents: [1.3, 1.8, 0.5], maxDist: 5.5, onInteract: () => { courtyardOpen = !courtyardOpen; onSfx?.('door'); } },
  );

  // Progressive Artwork Texture Streamer
  let inFlight = 0, thumbs = 0, full = 0;
  const pending = new Set<string>();
  const loadArtTex = (mp: MountedPainting, target: 'thumb' | 'full') => {
    const key = `${mp.art.id}:${target}`;
    if (pending.has(key)) return;
    if (target === 'thumb' && mp.loadedLevel !== 'none') return;
    if (target === 'full' && mp.loadedLevel === 'full') return;
    const url = target === 'thumb' && mp.art.thumb ? assetUrl(mp.art.thumb) : assetUrl(mp.art.src);
    pending.add(key); inFlight++;
    loadImageTexture(ctx, url, { srgb: true, repeat: false })
      .then((tex) => {
        inFlight--; pending.delete(key);
        if (target === 'thumb' && mp.loadedLevel === 'full') { gl.deleteTexture(tex); return; }
        const old = mp.item.material.albedoTex;
        if (old && old !== ctx.whiteTex) gl.deleteTexture(old);
        ownedTex.push(tex);
        mp.item.material.albedoTex = tex;
        mp.item.material.baseColor = [0.98, 0.97, 0.95];
        mp.item.material.roughness = 0.92;
        mp.item.material.envIntensity = 0.08;
        mp.item.material.emissiveColor = [1.0, 0.96, 0.90];
        mp.item.material.emissiveIntensity = mp.slot.wing === 'oneiric' ? 0.12 : 0.02;
        if (target === 'thumb' && mp.loadedLevel === 'none') thumbs++;
        if (target === 'full') { if (mp.loadedLevel === 'thumb') thumbs = Math.max(0, thumbs - 1); full++; }
        mp.loadedLevel = target;
      })
      .catch(() => { inFlight--; pending.delete(key); });
  };

  const updateProgressiveTextures = (camPos: Vec3) => {
    if (inFlight >= 14) return;
    const list = paintings.map((mp) => ({
      mp,
      d: Math.hypot(mp.worldCenter[0] - camPos[0], (mp.worldCenter[1] - camPos[1]) * 1.6, mp.worldCenter[2] - camPos[2]),
    })).sort((a, b) => a.d - b.d);
    for (const { mp, d } of list) {
      if (inFlight >= 14) break;
      if (mp.loadedLevel === 'none') loadArtTex(mp, d < 18 ? 'full' : 'thumb');
      else if (mp.loadedLevel === 'thumb' && d < 24) loadArtTex(mp, 'full');
    }
  };
  updateProgressiveTextures([0, 1.74, 22.8]);

  // Mood, Weather, Quality & Local Light Rig
  let curMood: LightingMood = 'morning';
  let curWeather: WeatherMode = 'clear';
  let curQuality: QualityPreset = 'high';
  let settings = makeMoodSettings('morning', textures);
  let moodBaseExposure = settings.exposure;
  let userExposureMul = 1.0;

  const lights: LocalPointLight[] = [
    { pos: [0, 4.9, 20.4], range: 22, color: [1, 0.87, 0.66], intensity: 2.2 }, // Entry
    { pos: [13.4, 4.6, 20.9], range: 18, color: [1, 0.88, 0.66], intensity: 2.8 }, // WC Temple
    { pos: [-13.2, 4.4, 20.9], range: 15, color: [1, 0.82, 0.50], intensity: 2.4 }, // Secret Vault
    { pos: [0, 12.5, 0], range: 34, color: [1, 0.92, 0.78], intensity: 2.6 }, // Rotunda hero
    { pos: [0, 9.6, -25.0], range: 34, color: [0.9, 0.94, 1.0], intensity: 2.2 }, // Apse
    { pos: [-36, 5.2, -6], range: 46, color: [1, 0.94, 0.84], intensity: 2.1 }, // Helvetia
    { pos: [36, 5.0, -6], range: 48, color: [1, 0.84, 0.64], intensity: 3.4 }, // Oneiric
    { pos: [46.5, 2.55, 9.2], range: 12, color: [1, 0.92, 0.78], intensity: 2.8 }, // Oneiric vitrine pin-spot!
  ];

  const applyWeather = (w: WeatherMode) => {
    curWeather = w;
    weatherItem.visible = w === 'snow';
    if (w === 'mist') settings.fogRange = [24, 148];
    else if (w === 'snow') {
      settings.fogRange = [48, 235];
      weatherItem.points!.color = curMood === 'evening' ? [1.0, 0.84, 0.46] : [0.95, 0.97, 1.0];
      weatherItem.points!.size = curMood === 'evening' ? 0.30 : 0.22;
    } else {
      settings.fogRange = curMood === 'evening' ? [95, 380] : [115, 420];
    }
  };

  const applyQuality = (q: QualityPreset) => {
    curQuality = q;
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    if (q === 'ultra') { settings.pixelRatio = Math.min(dpr, 1.5); settings.aoEnabled = true; settings.planarEnabled = true; settings.fxaaEnabled = true; }
    else if (q === 'high') { settings.pixelRatio = Math.min(dpr, 1.25); settings.aoEnabled = true; settings.planarEnabled = true; settings.fxaaEnabled = false; }
    else { settings.pixelRatio = 1.0; settings.aoEnabled = false; settings.planarEnabled = false; settings.fxaaEnabled = false; }
  };
  applyQuality('high');
  onProgress?.(92);

  return {
    renderItems,
    paintings,
    interactables,
    getSettings: () => settings,
    getLights: () => lights,
    getDoorStates: () => ({ wcOpen, vaultOpen, vaultDiscovered, courtyardOpen, northOpen, southOpen, pedestalY }),
    setCallbacks: (cbs) => { onSfx = cbs.onSfx; onVaultDiscovered = cbs.onVaultDiscovered; },
    setMood: (m) => {
      curMood = m;
      const prevDof = settings.dofEnabled, prevFoc = settings.dofFocus, prevAp = settings.dofAperture;
      settings = makeMoodSettings(m, textures);
      moodBaseExposure = settings.exposure;
      settings.exposure = moodBaseExposure * userExposureMul;
      settings.dofEnabled = prevDof; settings.dofFocus = prevFoc; settings.dofAperture = prevAp;
      applyQuality(curQuality);
      applyWeather(curWeather);
      oculusRay.godray!.opacity = m === 'golden' ? 0.11 : m === 'evening' ? 0.04 : 0.075;
      ctRay.godray!.opacity = m === 'golden' ? 0.08 : m === 'evening' ? 0.03 : 0.055;
      const evBoost = m === 'evening' ? 1.55 : m === 'golden' ? 1.15 : 1.0;
      const baseInt = [2.2, 2.8, 2.4, 2.6, 2.2, 2.1, 3.4, 2.8];
      for (let i = 0; i < lights.length; i++) lights[i].intensity = baseInt[i] * evBoost;
    },
    setWeather: applyWeather,
    setQuality: applyQuality,
    setPhotoParams: (p) => {
      if (p.dofEnabled !== undefined) settings.dofEnabled = p.dofEnabled;
      if (p.focus !== undefined) settings.dofFocus = p.focus;
      if (p.aperture !== undefined) settings.dofAperture = p.aperture;
      if (p.exposure !== undefined) { userExposureMul = p.exposure; settings.exposure = moodBaseExposure * userExposureMul; }
    },
    updateProgressiveTextures,
    pickPainting: (ray, maxDist = 8.5) => {
      let best: MountedPainting | null = null, bestD = maxDist;
      for (const mp of paintings) {
        const d = rayIntersectAABB(ray, {
          minX: mp.worldCenter[0] - mp.halfExtents[0], maxX: mp.worldCenter[0] + mp.halfExtents[0],
          minY: mp.worldCenter[1] - mp.halfExtents[1], maxY: mp.worldCenter[1] + mp.halfExtents[1],
          minZ: mp.worldCenter[2] - mp.halfExtents[2], maxZ: mp.worldCenter[2] + mp.halfExtents[2],
        });
        if (d !== null && d < bestD) { bestD = d; best = mp; }
      }
      return best;
    },
    pickInteractable: (ray) => {
      let best: InteractiveTarget | null = null, bestD = Infinity;
      for (const it of interactables) {
        const c = it.getCenter();
        const d = rayIntersectAABB(ray, {
          minX: c[0] - it.halfExtents[0], maxX: c[0] + it.halfExtents[0],
          minY: c[1] - it.halfExtents[1], maxY: c[1] + it.halfExtents[1],
          minZ: c[2] - it.halfExtents[2], maxZ: c[2] + it.halfExtents[2],
        });
        if (d !== null && d <= it.maxDist && d < bestD) { bestD = d; best = it; }
      }
      return best;
    },
    getLoadedStats: () => ({ thumbs, full, total: paintings.length }),
    update: (dt, time, camPos) => {
      wcAngle = damp(wcAngle, wcOpen ? 1.52 : 0, 6.5, dt);
      m4.fromPosRotY(wcDoorItem.model, 8.62, 0, 19.45, wcAngle);

      lidAngle = damp(lidAngle, lidOpen ? -1.62 : 0, 7.0, dt);
      const onPed = Math.hypot(camPos[0] - 13.6, camPos[2] - 20.9) < 2.25 && camPos[1] < 2.8;
      pedestalY = damp(pedestalY, onPed ? 0.44 : 0.06, 4.2, dt);
      m4.fromPosRotY(pedDiscItem.model, 13.6, pedestalY, 20.9, 0);
      m4.fromPosRotY(pedRimItem.model, 13.6, pedestalY, 20.9, 0);
      m4.fromPosRotY(bowlItem.model, 13.6, pedestalY, 20.9, 0);
      m4.fromPosRotY(flushBtnItem.model, 13.6, pedestalY, 20.9, 0);
      m4.fromEulerYXZ(lidItem.model, 13.6 + 1.14, pedestalY + 0.48, 20.9, 0, 0, lidAngle);
      flushTimer = Math.min(6, flushTimer + dt);
      const sw = flushTimer < 3.6 ? 1 + Math.sin(time * 16) * 0.08 : 0.01;
      m4.fromPosRotY(swirlItem.model, 13.6 + 0.92, pedestalY + 0.40, 20.9, time * 8, sw, 1, sw);
      swirlItem.visible = flushTimer < 3.6;

      vaultSlide = damp(vaultSlide, vaultOpen ? 2.55 : 0, 3.6, dt);
      m4.fromPosRotY(secretDoorItem.model, 0, 0, vaultSlide, 0);
      m4.fromEulerYXZ(prismItem.model, -13.2, 2.35 + Math.sin(time * 1.4) * 0.14, 20.9, time * 0.35, time * 0.55, 0);
      m4.fromEulerYXZ(vrItem.model, -13.2, 2.35, 20.9, time * 0.25, -time * 0.32, 0.4);
      m4.fromEulerYXZ(emblemItem.model, 0, 0, 0, 0, 0, 0);

      southAngle = damp(southAngle, southOpen ? 1.28 : 0, 5.5, dt);
      m4.fromPosRotY(southL.model, -2.36, 0, 25.25, southAngle);
      m4.fromPosRotY(southR.model, 2.36, 0, 25.25, -southAngle);
      northAngle = damp(northAngle, northOpen ? -1.28 : 0, 5.5, dt);
      m4.fromPosRotY(northL.model, -3.16, 0, DIMENSIONS.APSE_Z_MIN, northAngle);
      m4.fromPosRotY(northR.model, 3.16, 0, DIMENSIONS.APSE_Z_MIN, -northAngle);
      courtyardAngle = damp(courtyardAngle, courtyardOpen ? 1.18 : 0, 5.5, dt);
      m4.fromPosRotY(ctDoor.model, -37.16, 0, 1.0, courtyardAngle);

      for (const r of rotatingItems) {
        const mod = m4.create(); m4.fromPosRotY(mod, r.baseX, r.baseY, r.baseZ, r.baseRotY + time * r.speed);
        for (const it of r.items) m4.copy(it.model, mod);
      }

      if (weatherItem.visible) {
        const night = curMood === 'evening';
        for (let i = 0; i < wCount; i++) {
          if (night) {
            wPos[i * 3] += Math.sin(time * 0.9 + i) * 0.008;
            wPos[i * 3 + 1] += Math.cos(time * 0.7 + i) * 0.006;
          } else {
            wPos[i * 3 + 1] -= 0.025 + (i % 7) * 0.005;
            if (wPos[i * 3 + 1] < -0.9) wPos[i * 3 + 1] = 12.2;
          }
        }
        weatherMesh.updatePositions(wPos);
      }
    },
    dispose: () => {
      textures.dispose();
      ownedMeshes.forEach((m) => m.dispose());
      ownedTex.forEach((t) => gl.deleteTexture(t));
      loadedGLBs.forEach((g) => g.dispose());
    },
  };
}
