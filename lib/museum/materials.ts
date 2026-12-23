import * as THREE from 'three';
import { assetUrl } from '../assets.ts';

export interface MaterialLibrary {
  travertine: THREE.MeshStandardMaterial;
  travertineDark: THREE.MeshStandardMaterial;
  travertineSmooth: THREE.MeshStandardMaterial;
  travertineFloor: THREE.MeshPhysicalMaterial;
  valserQuartzite: THREE.MeshPhysicalMaterial;
  valserMonolith: THREE.MeshPhysicalMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  plasterDark: THREE.MeshStandardMaterial;
  oakParquet: THREE.MeshPhysicalMaterial;
  oakBench: THREE.MeshStandardMaterial;
  basaltFloor: THREE.MeshPhysicalMaterial;
  basaltWall: THREE.MeshStandardMaterial;
  pierDeck: THREE.MeshPhysicalMaterial;
  bronze: THREE.MeshPhysicalMaterial;
  bronzeDark: THREE.MeshStandardMaterial;
  brass: THREE.MeshPhysicalMaterial;
  glassLowIron: THREE.MeshPhysicalMaterial;
  glassSkylight: THREE.MeshPhysicalMaterial;
  cofferedConcrete: THREE.MeshStandardMaterial;
  louverOak: THREE.MeshStandardMaterial;
  canvasNormal: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  iesLightWashTex: THREE.CanvasTexture;
  gravel: THREE.MeshStandardMaterial;
  barkOlive: THREE.MeshStandardMaterial;
  barkBirch: THREE.MeshStandardMaterial;
  pebbleBed: THREE.MeshStandardMaterial;
  boulderStone: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTileNoise(size: number, seed: number) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const sample = (x: number, y: number) => {
    const xi = ((Math.floor(x) % size) + size) % size;
    const yi = ((Math.floor(y) % size) + size) % size;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const x1 = (xi + 1) % size;
    const y1 = (yi + 1) % size;
    const a = grid[yi * size + xi];
    const b = grid[yi * size + x1];
    const c = grid[yi * 0 + y1 * size + xi];
    const d = grid[y1 * size + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  return (u: number, v: number, octaves = 5, baseFreq = 4) => {
    let val = 0;
    let amp = 0.5;
    let freq = baseFreq;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      val += amp * sample(u * freq, v * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return val / norm;
  };
}

function buildNormalFromHeight(height: Float32Array, size: number, strength: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvasTex(size: number, painter: (ctx: CanvasRenderingContext2D, size: number) => void, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  painter(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function configTex<T extends THREE.Texture>(tex: T, rx: number, ry: number, aniso: number): T {
  tex.repeat.set(rx, ry);
  tex.anisotropy = aniso;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Refined honed Jura limestone / Roman travertine: subtle organic sedimentary bedding,
 * soft clouding, whisper-fine recessed ashlar joints — zero wavy zebra artifacts!
 */
function createTravertineMaps(size: number, aniso: number, seed: number, warmTint: [number, number, number], rows = 4, cols = 2) {
  const fbm = makeTileNoise(16, seed);
  const fine = makeTileNoise(32, seed + 17);
  const height = new Float32Array(size * size);
  const colorData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(v * rows);
    const rv = (v * rows) % 1;
    const rowOffset = (row % 2) * 0.5;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const su = (u * cols + rowOffset) % cols;
      const col = Math.floor(su);
      const ru = su % 1;
      const blockHash = Math.sin(row * 17.3 + col * 31.7 + seed) * 0.5 + 0.5;
      const blockTone = (blockHash - 0.5) * 0.065;
      const shiftU = blockHash * 0.43;
      const shiftV = (Math.cos(row * 11.1 + col * 7.3) * 0.5 + 0.5) * 0.37;

      // Soft natural limestone clouding & delicate stretched bedding
      const nBroad = fbm(u * 0.8 + shiftU, v * 0.3 + shiftV, 5, 3);
      const nBed = fbm(u * 0.65 + shiftU, v * 2.8 + shiftV, 4, 4);
      const nGrain = fine(u * 1.5, v * 1.5, 3, 12);
      const poreMask = nGrain < 0.21 ? (0.21 - nGrain) * 2.2 : 0;

      // Whisper-fine architectural mortar joint
      const jU = Math.min(ru, 1 - ru);
      const jV = Math.min(rv, 1 - rv);
      const joint = jU < 0.0038 || jV < 0.006 ? 1.0 : 0.0;
      const bevel = Math.min(1, Math.min(jU / 0.012, jV / 0.018));

      height[y * size + x] = (0.5 + (nBed - 0.5) * 0.09 - poreMask * 0.22) * (0.88 + 0.12 * bevel) - joint * 0.26;

      const shade = 0.94 + blockTone + (nBroad - 0.5) * 0.09 + (nBed - 0.5) * 0.065 - poreMask * 0.055;
      const jDark = joint > 0.5 ? 0.80 : 0.97 + 0.03 * bevel;
      const idx = (y * size + x) * 4;
      colorData[idx] = Math.min(255, Math.max(0, Math.round(warmTint[0] * shade * jDark)));
      colorData[idx + 1] = Math.min(255, Math.max(0, Math.round(warmTint[1] * shade * jDark)));
      colorData[idx + 2] = Math.min(255, Math.max(0, Math.round(warmTint[2] * shade * jDark)));
      colorData[idx + 3] = 255;

      const rough = Math.min(255, Math.max(70, Math.round((0.58 + poreMask * 0.26 + joint * 0.24 - (nBroad - 0.5) * 0.08) * 255)));
      roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = rough;
      roughData[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = aniso;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.anisotropy = aniso;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  const normalMap = buildNormalFromHeight(height, size, 2.2);
  normalMap.anisotropy = aniso;
  return { map, normalMap, roughnessMap };
}

/**
 * Refined European wide-plank smoked oak parquet: natural soft grain, delicate micro-seams.
 */
function createOakParquetMaps(size: number, aniso: number, baseRgb: [number, number, number], seed = 91) {
  const fbm = makeTileNoise(24, seed);
  const height = new Float32Array(size * size);
  const colorData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  const boardsX = 8;
  const boardsY = 2;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const bx = Math.floor(u * boardsX);
      const bu = (u * boardsX) % 1;
      const stagger = ((bx * 37) % 13) / 13;
      const bv = (v * boardsY + stagger) % 1;
      const by = Math.floor(v * boardsY + stagger);

      const boardVar = (Math.sin(bx * 12.7 + by * 5.3 + seed) * 0.5 + 0.5 - 0.5) * 0.14;
      const grainWarp = fbm(u * 0.45 + bx * 0.17, v * 0.14 + by * 0.31, 4, 4);
      const fiber = Math.sin((bu * 18 + grainWarp * 5.5 + bx * 1.9) * Math.PI) * 0.5 + 0.5;
      const fine = fbm(u * 6.0 + bx * 0.3, v * 0.8 + by * 0.2, 3, 6);
      const grain = fiber * 0.52 + fine * 0.48;

      const jU = Math.min(bu, 1 - bu);
      const jV = Math.min(bv, 1 - bv);
      const joint = jU < 0.007 || jV < 0.0035 ? 1.0 : 0.0;
      const bevel = Math.min(1, Math.min(jU / 0.022, jV / 0.01));

      height[y * size + x] = (0.5 + grain * 0.045) * (0.85 + 0.15 * bevel) - joint * 0.22;

      const shade = (0.86 + boardVar + grain * 0.14) * (joint > 0.5 ? 0.68 : 0.94 + 0.06 * bevel);
      const idx = (y * size + x) * 4;
      colorData[idx] = Math.min(255, Math.max(0, Math.round(baseRgb[0] * shade)));
      colorData[idx + 1] = Math.min(255, Math.max(0, Math.round(baseRgb[1] * shade)));
      colorData[idx + 2] = Math.min(255, Math.max(0, Math.round(baseRgb[2] * shade)));
      colorData[idx + 3] = 255;

      const rough = Math.min(255, Math.max(85, Math.round((0.46 + (1 - grain) * 0.14 + joint * 0.25) * 255)));
      roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = rough;
      roughData[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = aniso;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.anisotropy = aniso;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  const normalMap = buildNormalFromHeight(height, size, 1.8);
  normalMap.anisotropy = aniso;
  return { map, normalMap, roughnessMap };
}

/**
 * Velvety honed Nero Assoluto basalt stone — deep architectural charcoal with delicate calcite veins.
 */
function createBasaltMaps(size: number, aniso: number, tiled: boolean, seed = 203) {
  const fbm = makeTileNoise(24, seed);
  const fine = makeTileNoise(32, seed + 41);
  const height = new Float32Array(size * size);
  const colorData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbm(u, v, 5, 4);
      const sp = fine(u, v, 3, 14);
      const vein = Math.pow(Math.max(0, 1 - Math.abs(Math.sin((u * 2.1 + v * 1.3 + n * 2.4) * Math.PI))), 32);

      let joint = 0;
      let bevel = 1;
      let tileVar = 0;
      if (tiled) {
        const tu = (u * 2) % 1;
        const tv = (v * 2) % 1;
        const tx = Math.floor(u * 2);
        const ty = Math.floor(v * 2);
        tileVar = ((tx * 3 + ty * 7) % 5 - 2) * 0.006;
        const jU = Math.min(tu, 1 - tu);
        const jV = Math.min(tv, 1 - tv);
        joint = jU < 0.008 || jV < 0.008 ? 1 : 0;
        bevel = 1;
      }

      height[y * size + x] = 0.5 + n * 0.04 + vein * 0.02 - (joint > 0.5 ? 0.14 : 0.0);

      const base = 24 + n * 14 + sp * 5 + tileVar * 255;
      const vGlow = vein * (tiled ? 12 : 26);
      const jDark = joint > 0.5 ? (tiled ? 0.38 : 0.65) : 1.0;
      const idx = (y * size + x) * 4;
      colorData[idx] = Math.min(255, Math.max(0, Math.round((base * 0.96 + vGlow * 0.95) * jDark)));
      colorData[idx + 1] = Math.min(255, Math.max(0, Math.round((base * 1.0 + vGlow * 0.94) * jDark)));
      colorData[idx + 2] = Math.min(255, Math.max(0, Math.round((base * 1.12 + vGlow * 0.85) * jDark)));
      colorData[idx + 3] = 255;

      const baseRough = tiled ? 0.74 + n * 0.14 + (sp - 0.5) * 0.12 : 0.44 + n * 0.18 + (sp - 0.5) * 0.10;
      const rough = Math.min(255, Math.max(60, Math.round((joint > 0.5 && tiled ? 0.96 : baseRough - vein * 0.08) * 255)));
      roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = rough;
      roughData[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = aniso;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.anisotropy = aniso;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  const normalMap = buildNormalFromHeight(height, size, 1.5);
  normalMap.anisotropy = aniso;
  return { map, normalMap, roughnessMap };
}

function createPlasterMaps(size: number, aniso: number, baseRgb: [number, number, number], seed: number, isDark: boolean) {
  const fbm = makeTileNoise(16, seed);
  const fine = makeTileNoise(32, seed + 55);
  const height = new Float32Array(size * size);
  const colorData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const trowel = fbm(u, v, 5, 4);
      const grain = fine(u, v, 3, 16);
      const swirl = fbm(u + trowel * 0.18, v - trowel * 0.12, 3, 6);
      height[y * size + x] = trowel * 0.3 + swirl * 0.22 + grain * 0.14;

      const delta = (trowel - 0.5) * (isDark ? 0.28 : 0.06) + (swirl - 0.5) * (isDark ? 0.18 : 0.04) + (grain - 0.5) * 0.03;
      const idx = (y * size + x) * 4;
      colorData[idx] = Math.min(255, Math.max(0, Math.round(baseRgb[0] * (1 + delta))));
      colorData[idx + 1] = Math.min(255, Math.max(0, Math.round(baseRgb[1] * (1 + delta))));
      colorData[idx + 2] = Math.min(255, Math.max(0, Math.round(baseRgb[2] * (1 + delta))));
      colorData[idx + 3] = 255;

      const rough = Math.min(255, Math.max(120, Math.round(((isDark ? 0.78 : 0.90) + (grain - 0.5) * 0.1) * 255)));
      roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = rough;
      roughData[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = aniso;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.anisotropy = aniso;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  const normalMap = buildNormalFromHeight(height, size, 1.3);
  normalMap.anisotropy = aniso;
  return { map, normalMap, roughnessMap };
}

function createBarkMaps(size: number, aniso: number, style: 'olive' | 'birch') {
  const fbm = makeTileNoise(24, style === 'olive' ? 307 : 419);
  const fine = makeTileNoise(32, style === 'olive' ? 313 : 421);
  const height = new Float32Array(size * size);
  const colorData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      if (style === 'olive') {
        // Authentic organic fissured Mediterranean olive bark (no repetitive sine stripes!)
        const f1 = fbm(u * 2.2, v * 0.55, 5, 5);
        const f2 = fine(u * 4.5 + f1 * 0.35, v * 1.1, 4, 8);
        const furrow = Math.pow(f1 * 0.65 + f2 * 0.35, 1.8);
        const lichen = fbm(u * 1.4, v * 1.4, 3, 6);
        height[y * size + x] = furrow;
        const shade = 0.42 + furrow * 0.72;
        const moss = lichen > 0.72 ? (lichen - 0.72) * 1.8 : 0;
        colorData[idx] = Math.min(255, Math.round((86 * shade) * (1 - moss) + 104 * moss));
        colorData[idx + 1] = Math.min(255, Math.round((79 * shade) * (1 - moss) + 112 * moss));
        colorData[idx + 2] = Math.min(255, Math.round((68 * shade) * (1 - moss) + 86 * moss));
        roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = Math.round((0.88 + (1 - furrow) * 0.1) * 255);
      } else {
        // Authentic organic silver birch bark: irregular papery patches & sparse dark lenticels (no candy-cane rings!)
        const n = fbm(u * 1.4, v * 0.9, 5, 4);
        const knot = fbm(u * 3.1 + n * 0.6, v * 2.2, 3, 5);
        const lentMask = fbm(u * 1.8, v * 3.6, 3, 6) > 0.56 ? 1.0 : 0.0;
        const lentDash = Math.pow(Math.max(0, Math.sin(v * 48 + n * 18.0 + u * 6.0)), 14.0) * lentMask;
        const darkDiamond = knot < 0.24 ? (0.24 - knot) * 2.8 : 0.0;
        const darkBase = v < 0.16 ? 0.52 + (v / 0.16) * 0.48 : 1.0;
        height[y * size + x] = 0.78 - lentDash * 0.35 - darkDiamond * 0.45;
        const shade = (1.0 - lentDash * 0.58 - Math.min(0.65, darkDiamond)) * darkBase;
        const bright = (182 + n * 28) * shade;
        colorData[idx] = Math.min(255, Math.max(24, Math.round(bright * 1.01)));
        colorData[idx + 1] = Math.min(255, Math.max(24, Math.round(bright * 0.99)));
        colorData[idx + 2] = Math.min(255, Math.max(22, Math.round(bright * 0.94)));
        roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = Math.round((lentDash > 0.2 ? 0.95 : 0.80) * 255);
      }
      colorData[idx + 3] = 255;
      roughData[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = aniso;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.anisotropy = aniso;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  const normalMap = buildNormalFromHeight(height, size, 4.8);
  normalMap.anisotropy = aniso;
  return { map, normalMap, roughnessMap };
}

function createGravelAndPebbleMaps(size: number, aniso: number, dark: boolean, seed: number) {
  const rand = mulberry32(seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = dark ? '#181c20' : '#6c685f';
  ctx.fillRect(0, 0, size, size);

  const height = new Float32Array(size * size);
  const count = dark ? 1500 : 3400;
  for (let i = 0; i < count; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = dark ? 5 + rand() * 14 : 2.5 + rand() * 6.5;
    const ry = rx * (0.62 + rand() * 0.45);
    const ang = rand() * Math.PI * 2;
    const shade = dark ? 24 + rand() * 48 : 96 + rand() * 58;
    const tint = (rand() - 0.5) * 16;
    const fill = `rgb(${Math.round(shade + tint)},${Math.round(shade + tint * 0.4)},${Math.round(shade - tint * 0.5)})`;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + rx < 0 || px - rx > size || py + ry < 0 || py - ry > size) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.ellipse(rx * 0.14, ry * 0.18, rx * 0.92, ry * 0.88, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(-rx * 0.04, -ry * 0.04, rx * 0.88, ry * 0.84, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
  const imgData = ctx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < height.length; i++) height[i] = imgData[i * 4] / 255;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = aniso;
  const normalMap = buildNormalFromHeight(height, size, 4.5);
  normalMap.anisotropy = aniso;
  return { map, normalMap };
}

export function createMaterialLibrary(renderer: THREE.WebGLRenderer): MaterialLibrary {
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const disposables: Array<{ dispose: () => void }> = [];
  const disposableSet = new Set<{ dispose: () => void }>();
  const track = <T extends { dispose: () => void }>(x: T): T => {
    if (!disposableSet.has(x)) {
      disposableSet.add(x);
      disposables.push(x);
    }
    return x;
  };

  // Upgraded crisp high-res procedural PBR map sets (instant sharp surface relief before & alongside 2K Poly Haven streams!)
  const trav = createTravertineMaps(512, aniso, 11, [212, 204, 190], 3, 2);
  const oak = createOakParquetMaps(512, aniso, [168, 130, 88], 91);
  const basaltTile = createBasaltMaps(1024, aniso, true, 203);
  const basaltSolid = createBasaltMaps(1024, aniso, false, 241);
  const plasterShared = createPlasterMaps(256, aniso, [228, 224, 218], 71, false);

  // Authentic Peter-Zumthor Therme Vals Quartzite: cool silver-blue-green horizontal sedimentary strata
  // Variant A: large-format architectural wall slabs (3 courses x 2 wide slabs, ZERO brick look or repeating W-vein)
  // Variant B: 100% seamless joint-free monolithic honed stone for plinths, curbs, altars & vanities
  const buildValserMaps = (slabbed: boolean, seed: number) => {
    const sz = 1024;
    const fbm = makeTileNoise(24, seed);
    const fine = makeTileNoise(32, seed + 17);
    const h = new Float32Array(sz * sz);
    const c = new Uint8Array(sz * sz * 4);
    const r = new Uint8Array(sz * sz * 4);
    const courses = 3;
    const cols = 2;
    for (let y = 0; y < sz; y++) {
      const v = y / sz;
      const row = Math.floor(v * courses);
      const bv = (v * courses) % 1;
      const rowOff = (row % 2) * 0.5;
      const hj = slabbed && bv < 0.0055 ? 1 : 0;
      for (let x = 0; x < sz; x++) {
        const u = x / sz;
        const su = (u * cols + rowOff) % cols;
        const col = Math.floor(su);
        const bu = su % 1;
        const vj = slabbed && bu < 0.004 ? 1 : 0;
        const blockHash = slabbed ? Math.sin(row * 17.1 + col * 29.7 + 4.3) * 0.5 + 0.5 : 0.5;
        const blockTone = slabbed ? (blockHash - 0.5) * 10 : 0;
        // Pure anisotropic horizontal sedimentary banding (ZERO sinusoidal W-curves!)
        const n1 = fbm(u * 1.1 + (slabbed ? blockHash * 0.35 : 0), v * 4.5 + (slabbed ? row * 0.21 : 0), 5, 4);
        const n2 = fbm(u * 2.4 + n1 * 0.25, v * 10.0 + n1 * 0.12, 4, 5);
        const strata = fbm(u * 0.65, v * 18.0 + n1 * 0.3, 3, 4);
        const sp = fine(u * 3.0, v * 3.0, 3, 12);
        const mica = sp > 0.72 ? (sp - 0.72) * 0.72 : 0;
        const j = hj || vj ? 1 : 0;
        h[y * sz + x] = (0.5 + (n1 - 0.5) * 0.18 + (n2 - 0.5) * 0.14 + (strata - 0.5) * 0.10 + mica * 0.09) * (j ? 0.66 : 1);
        const shade = (84 + blockTone + (n1 - 0.5) * 22 + (n2 - 0.5) * 14 + (strata - 0.5) * 12 + mica * 22) * (j ? 0.72 : 1);
        const idx = (y * sz + x) * 4;
        // True cool silver-blue-green Alpine Peter-Zumthor Valser Quartzite (stays cool even under warm light!)
        c[idx] = Math.min(255, Math.max(0, Math.round(shade * 0.72)));
        c[idx + 1] = Math.min(255, Math.max(0, Math.round(shade * 0.88)));
        c[idx + 2] = Math.min(255, Math.max(0, Math.round(shade * 1.00)));
        c[idx + 3] = 255;
        const baseR = slabbed ? 0.70 : 0.66;
        const rv = Math.min(255, Math.max(106, Math.round((baseR - (strata - 0.5) * 0.16 - mica * 0.24 + j * 0.14) * 255)));
        r[idx] = r[idx + 1] = r[idx + 2] = rv;
        r[idx + 3] = 255;
      }
    }
    const map = new THREE.DataTexture(c, sz, sz, THREE.RGBAFormat);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.needsUpdate = true;
    const roughnessMap = new THREE.DataTexture(r, sz, sz, THREE.RGBAFormat);
    roughnessMap.anisotropy = aniso; roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.needsUpdate = true;
    const normalMap = buildNormalFromHeight(h, sz, slabbed ? 2.0 : 1.75);
    normalMap.anisotropy = aniso;
    return { map, normalMap, roughnessMap };
  };
  const valserMaps = buildValserMaps(true, 809);
  const valserMonolithMaps = buildValserMaps(false, 853);
  track(valserMaps.map);
  track(valserMaps.normalMap);
  track(valserMaps.roughnessMap);
  track(valserMonolithMaps.map);
  track(valserMonolithMaps.normalMap);
  track(valserMonolithMaps.roughnessMap);

  const barkOl = createBarkMaps(256, aniso, 'olive');
  const barkBi = createBarkMaps(1024, aniso, 'birch');
  const gravelMaps = createGravelAndPebbleMaps(256, aniso, false, 501);
  const pebbleMaps = createGravelAndPebbleMaps(256, aniso, true, 607);
  // Mossy Alpine granite boulder maps (layered mineral speckling + olive-moss patina)
  const boulderMaps = (() => {
    const sz = 512;
    const fbm = makeTileNoise(24, 701);
    const mossN = makeTileNoise(16, 733);
    const h = new Float32Array(sz * sz);
    const c = new Uint8Array(sz * sz * 4);
    const r = new Uint8Array(sz * sz * 4);
    for (let y = 0; y < sz; y++) {
      const v = y / sz;
      for (let x = 0; x < sz; x++) {
        const u = x / sz;
        const n = fbm(u, v, 5, 6);
        const m = mossN(u, v, 4, 4);
        const moss = m > 0.56 ? Math.min(1, (m - 0.56) * 2.8) : 0;
        const g = 92 + n * 54;
        const idx = (y * sz + x) * 4;
        c[idx] = Math.round(g * (1 - moss) + 64 * moss);
        c[idx + 1] = Math.round((g - 2) * (1 - moss) + 84 * moss);
        c[idx + 2] = Math.round((g - 8) * (1 - moss) + 48 * moss);
        c[idx + 3] = 255;
        h[y * sz + x] = n * 0.75 + moss * 0.25;
        const rv = Math.round((0.80 + n * 0.14 + moss * 0.1) * 255);
        r[idx] = r[idx + 1] = r[idx + 2] = rv;
        r[idx + 3] = 255;
      }
    }
    const map = new THREE.DataTexture(c, sz, sz, THREE.RGBAFormat);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.needsUpdate = true;
    const roughnessMap = new THREE.DataTexture(r, sz, sz, THREE.RGBAFormat);
    roughnessMap.anisotropy = aniso; roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.needsUpdate = true;
    const normalMap = buildNormalFromHeight(h, sz, 4.2);
    normalMap.anisotropy = aniso;
    return { map, normalMap, roughnessMap };
  })();

  [trav, oak, basaltTile, basaltSolid, plasterShared, barkOl, barkBi, boulderMaps].forEach((set) => {
    track(set.map);
    track(set.normalMap);
    track(set.roughnessMap);
  });
  track(gravelMaps.map);
  track(gravelMaps.normalMap);
  track(pebbleMaps.map);
  track(pebbleMaps.normalMap);

  const canvasNormal = track(
    makeCanvasTex(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#8080ff';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 2) {
          for (let x = 0; x < s; x += 2) {
            const weave = ((x + y) % 4 === 0) ? 14 : -14;
            const r = 128 + ((x % 4 === 0) ? 12 : -12);
            const g = 128 + weave;
            ctx.fillStyle = `rgb(${r},${g},248)`;
            ctx.fillRect(x, y, 2, 2);
          }
        }
      },
      false,
    ),
  );
  configTex(canvasNormal, 10, 10, aniso);

  const contactShadowTex = track(
    makeCanvasTex(
      128,
      (ctx, s) => {
        const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.08, s / 2, s / 2, s * 0.5);
        g.addColorStop(0, 'rgba(8,10,14,0.52)');
        g.addColorStop(0.55, 'rgba(8,10,14,0.22)');
        g.addColorStop(1, 'rgba(8,10,14,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
      },
      true,
    ),
  );
  contactShadowTex.wrapS = contactShadowTex.wrapT = THREE.ClampToEdgeWrapping;

  // True soft elliptical museum halogen wall-wash light scallop (zero sharp pointed Gothic edges!)
  const iesLightWashTex = track(
    makeCanvasTex(
      256,
      (ctx, s) => {
        ctx.clearRect(0, 0, s, s);
        ctx.save();
        ctx.translate(s * 0.5, s * 0.42);
        ctx.scale(1.0, 1.38);
        const g = ctx.createRadialGradient(0, 0, s * 0.02, 0, 0, s * 0.46);
        g.addColorStop(0.0, 'rgba(255,230,192,0.42)');
        g.addColorStop(0.32, 'rgba(255,218,168,0.20)');
        g.addColorStop(0.65, 'rgba(255,208,150,0.06)');
        g.addColorStop(1.0, 'rgba(255,204,144,0.0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.46, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      },
      true,
    ),
  );
  iesLightWashTex.wrapS = iesLightWashTex.wrapT = THREE.ClampToEdgeWrapping;

  const valserQuartzite = track(
    new THREE.MeshPhysicalMaterial({
      map: configTex(valserMaps.map, 1.2, 1.2, aniso),
      normalMap: configTex(valserMaps.normalMap, 1.2, 1.2, aniso),
      roughnessMap: configTex(valserMaps.roughnessMap, 1.2, 1.2, aniso),
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.74,
      metalness: 0.06,
      clearcoat: 0.04,
      clearcoatRoughness: 0.52,
      envMapIntensity: 0.42,
    }),
  );
  const valserMonolith = track(
    new THREE.MeshPhysicalMaterial({
      map: configTex(valserMonolithMaps.map, 1.0, 1.0, aniso),
      normalMap: configTex(valserMonolithMaps.normalMap, 1.0, 1.0, aniso),
      roughnessMap: configTex(valserMonolithMaps.roughnessMap, 1.0, 1.0, aniso),
      normalScale: new THREE.Vector2(0.52, 0.52),
      roughness: 0.68,
      metalness: 0.07,
      clearcoat: 0.06,
      clearcoatRoughness: 0.48,
      envMapIntensity: 0.44,
    }),
  );

  const travertine = track(
    new THREE.MeshStandardMaterial({
      map: configTex(trav.map.clone(), 1.5, 1.5, aniso),
      normalMap: configTex(trav.normalMap.clone(), 1.5, 1.5, aniso),
      roughnessMap: configTex(trav.roughnessMap.clone(), 1.5, 1.5, aniso),
      color: '#ebe2d2',
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.48,
    }),
  );
  const travertineDark = track(
    new THREE.MeshStandardMaterial({
      map: configTex(trav.map.clone(), 1.5, 1.5, aniso),
      normalMap: configTex(trav.normalMap.clone(), 1.5, 1.5, aniso),
      roughnessMap: configTex(trav.roughnessMap.clone(), 1.5, 1.5, aniso),
      color: '#c8bcab',
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.72,
      metalness: 0.03,
      envMapIntensity: 0.52,
    }),
  );
  const travertineSmooth = track(
    new THREE.MeshStandardMaterial({
      map: configTex(plasterShared.map.clone(), 2, 2, aniso),
      normalMap: configTex(plasterShared.normalMap.clone(), 2, 2, aniso),
      roughnessMap: configTex(plasterShared.roughnessMap.clone(), 2, 2, aniso),
      color: '#b4a896',
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.76,
      metalness: 0.02,
      envMapIntensity: 0.42,
    }),
  );
  const travertineFloor = track(
    new THREE.MeshPhysicalMaterial({
      map: configTex(trav.map.clone(), 5, 5, aniso),
      normalMap: configTex(trav.normalMap.clone(), 5, 5, aniso),
      roughnessMap: configTex(trav.roughnessMap.clone(), 5, 5, aniso),
      color: '#e2dacb',
      normalScale: new THREE.Vector2(0.20, 0.20),
      roughness: 0.56,
      metalness: 0.02,
      clearcoat: 0.06,
      clearcoatRoughness: 0.52,
      envMapIntensity: 0.34,
    }),
  );
  const plasterWarm = track(
    new THREE.MeshStandardMaterial({
      map: configTex(plasterShared.map.clone(), 3, 2, aniso),
      normalMap: configTex(plasterShared.normalMap.clone(), 3, 2, aniso),
      roughnessMap: configTex(plasterShared.roughnessMap.clone(), 3, 2, aniso),
      color: '#f2ece2',
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.35,
    }),
  );
  const plasterDark = track(
    new THREE.MeshStandardMaterial({
      map: configTex(plasterShared.map.clone(), 3, 2, aniso),
      normalMap: configTex(plasterShared.normalMap.clone(), 3, 2, aniso),
      roughnessMap: configTex(plasterShared.roughnessMap.clone(), 3, 2, aniso),
      color: '#4f5666',
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.60,
    }),
  );
  const oakParquet = track(
    new THREE.MeshPhysicalMaterial({
      map: configTex(oak.map.clone(), 5.5, 6.5, aniso),
      normalMap: configTex(oak.normalMap.clone(), 5.5, 6.5, aniso),
      roughnessMap: null,
      color: '#e8dcc8',
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.78,
      metalness: 0.0,
      clearcoat: 0.08,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.22,
    }),
  );
  const oakBench = track(
    new THREE.MeshStandardMaterial({
      map: configTex(oak.map.clone(), 1.2, 1.0, aniso),
      normalMap: configTex(oak.normalMap.clone(), 1.2, 1.0, aniso),
      roughnessMap: configTex(oak.roughnessMap.clone(), 1.2, 1.0, aniso),
      color: '#a88664',
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.54,
      metalness: 0.01,
      envMapIntensity: 0.35,
    }),
  );
  const basaltFloor = track(
    new THREE.MeshPhysicalMaterial({
      map: configTex(basaltTile.map.clone(), 6, 7, aniso),
      normalMap: configTex(basaltTile.normalMap.clone(), 6, 7, aniso),
      roughnessMap: configTex(basaltTile.roughnessMap.clone(), 6, 7, aniso),
      color: '#525a68',
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughness: 0.94,
      metalness: 0.02,
      clearcoat: 0.0,
      envMapIntensity: 0.10,
    }),
  );
  const basaltWall = track(
    new THREE.MeshStandardMaterial({
      map: configTex(basaltSolid.map.clone(), 2, 2, aniso),
      normalMap: configTex(basaltSolid.normalMap.clone(), 2, 2, aniso),
      roughnessMap: configTex(basaltSolid.roughnessMap.clone(), 2, 2, aniso),
      color: '#3e4452',
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.62,
      metalness: 0.04,
      envMapIntensity: 0.48,
    }),
  );
  // Shared seamless 512×512 high-frequency mineral micro-grain normal map for close-up razor sharpness!
  const microNormTex = track((() => {
    const mSz = 512;
    const mNoise = makeTileNoise(32, 919);
    const mFine = makeTileNoise(64, 977);
    const mh = new Float32Array(mSz * mSz);
    for (let y = 0; y < mSz; y++) {
      const v = y / mSz;
      for (let x = 0; x < mSz; x++) {
        const u = x / mSz;
        mh[y * mSz + x] = mNoise(u, v, 3, 12) * 0.55 + mFine(u, v, 2, 24) * 0.45;
      }
    }
    const tex = buildNormalFromHeight(mh, mSz, 1.85);
    tex.anisotropy = aniso;
    return tex;
  })());

  // Safe multi-scale micro-detail + macro-patina + optional wall-base contact darkening / floor wear modulation
  const attachMicroDetail = (mat: THREE.MeshStandardMaterial, scale = 14.0, strength = 0.24, wallBasePatina = false, floorWear = false) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMicroNorm = { value: microNormTex };
      shader.uniforms.uMicroScale = { value: scale };
      shader.uniforms.uMicroStrength = { value: strength };
      shader.uniforms.uWallBase = { value: wallBasePatina ? 1.0 : 0.0 };
      shader.uniforms.uFloorWear = { value: floorWear ? 1.0 : 0.0 };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vMicroWPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vMicroWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
           #else
             vMicroWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           #endif`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uMicroNorm;
           uniform float uMicroScale;
           uniform float uMicroStrength;
           uniform float uWallBase;
           uniform float uFloorWear;
           varying vec3 vMicroWPos;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           if (uWallBase > 0.5) {
             float localH = vMicroWPos.y > 5.4 ? (vMicroWPos.y - 5.6) : vMicroWPos.y;
             float baseAO = mix(0.84, 1.0, smoothstep(0.0, 0.48, max(0.0, localH)));
             diffuseColor.rgb *= baseAO;
           }
           if (uFloorWear > 0.5) {
             float wNoise = sin(vMicroWPos.x * 0.27 + sin(vMicroWPos.z * 0.19) * 1.4) * cos(vMicroWPos.z * 0.23 - vMicroWPos.x * 0.13);
             diffuseColor.rgb *= 1.0 + wNoise * 0.032;
           }`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           #ifdef USE_MAP
             vec3 microN = texture2D(uMicroNorm, vMapUv * uMicroScale).xyz * 2.0 - 1.0;
             normal = normalize(normal + vec3(microN.xy, 0.0) * uMicroStrength);
             float macroP = sin(vMicroWPos.x * 0.65 + vMicroWPos.z * 0.55) * cos(vMicroWPos.y * 0.85 - vMicroWPos.x * 0.35);
             float wearMod = 0.0;
             if (uFloorWear > 0.5) {
               wearMod = sin(vMicroWPos.x * 0.31 + cos(vMicroWPos.z * 0.27) * 1.8) * cos(vMicroWPos.z * 0.29 + vMicroWPos.x * 0.17) * 0.14;
             }
             roughnessFactor = clamp(roughnessFactor + microN.x * 0.09 + macroP * 0.06 + wearMod, 0.14, 0.98);
           #endif`,
        );
    };
  };

  // Weathered Smoked-Larch Timber Deck (1024x1024 grain + matching normal map + plank joints + stainless bolts) for North Lake Pier!
  const pierDeckHeight = new Float32Array(1024 * 1024);
  const pierDeckMap = track(
    makeCanvasTex(1024, (ctx, sz) => {
      ctx.fillStyle = '#241a12';
      ctx.fillRect(0, 0, sz, sz);
      const planks = 10;
      const ph = sz / planks;
      for (let p = 0; p < planks; p++) {
        const y0 = p * ph;
        const tone = 0.82 + Math.sin(p * 3.7) * 0.14;
        ctx.fillStyle = `rgb(${Math.round(92 * tone)},${Math.round(68 * tone)},${Math.round(48 * tone)})`;
        ctx.fillRect(0, y0 + 3, sz, ph - 6);
        for (let i = 0; i < 42; i++) {
          const gy = y0 + 6 + ((i * 23 + p * 11) % (ph - 12));
          const a = 0.08 + ((i * 17 + p * 13) % 10) * 0.015;
          ctx.strokeStyle = i % 2 === 0 ? `rgba(24,16,10,${a})` : `rgba(148,116,86,${a * 0.7})`;
          ctx.lineWidth = 1.2 + (i % 2);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(sz * 0.33, gy + Math.sin(i + p) * 3.2, sz * 0.66, gy - Math.cos(i * 1.4) * 3.2, sz, gy);
          ctx.stroke();
        }
        const jx = ((p * 297 + 140) % (sz - 120)) + 60;
        ctx.fillStyle = '#160f0a';
        ctx.fillRect(jx, y0 + 3, 3, ph - 6);
        ctx.fillRect(0, y0, sz, 4);
        ctx.fillStyle = 'rgba(182,188,196,0.6)';
        for (const dx of [-12, 15]) for (const fy of [0.3, 0.7]) {
          ctx.beginPath(); ctx.arc(jx + dx, y0 + ph * fy, 2.8, 0, Math.PI * 2); ctx.fill();
        }
      }
      const pImg = ctx.getImageData(0, 0, sz, sz).data;
      for (let i = 0; i < pierDeckHeight.length; i++) {
        pierDeckHeight[i] = pImg[i * 4] / 255;
      }
    }, true),
  );
  const pierDeckNormalMap = track(buildNormalFromHeight(pierDeckHeight, 1024, 3.8));
  pierDeckNormalMap.anisotropy = aniso;
  const pierDeck = track(
    new THREE.MeshPhysicalMaterial({
      map: configTex(pierDeckMap, 2.2, 2.8, aniso),
      normalMap: configTex(pierDeckNormalMap, 2.2, 2.8, aniso),
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: '#e6d8c8',
      roughness: 0.62,
      metalness: 0.02,
      clearcoat: 0.14,
      clearcoatRoughness: 0.48,
      envMapIntensity: 0.55,
    }),
  );
  // Anisotropic 256×256 brushed-metal Normal & Roughness maps for brass, bronze & dark anodized bronze!
  const brushedMetalNorm = track((() => {
    const bSz = 256;
    const bNoise = makeTileNoise(32, 613);
    const bh = new Float32Array(bSz * bSz);
    for (let y = 0; y < bSz; y++) {
      const v = y / bSz;
      for (let x = 0; x < bSz; x++) {
        const u = x / bSz;
        bh[y * bSz + x] = bNoise(u * 0.25, v, 3, 28) * 0.78 + bNoise(u, v, 2, 16) * 0.22;
      }
    }
    const tex = buildNormalFromHeight(bh, bSz, 1.35);
    tex.anisotropy = aniso;
    return tex;
  })());
  const brushedMetalRough = track((() => {
    const bSz = 256;
    const bNoise = makeTileNoise(32, 647);
    const rData = new Uint8Array(bSz * bSz * 4);
    for (let y = 0; y < bSz; y++) {
      const v = y / bSz;
      for (let x = 0; x < bSz; x++) {
        const u = x / bSz;
        const n = bNoise(u * 0.25, v, 3, 24);
        const val = Math.min(255, Math.max(40, Math.round((0.76 + (n - 0.5) * 0.36) * 255)));
        const idx = (y * bSz + x) * 4;
        rData[idx] = rData[idx + 1] = rData[idx + 2] = val;
        rData[idx + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(rData, bSz, bSz, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    return tex;
  })());

  const bronze = track(
    new THREE.MeshPhysicalMaterial({
      color: '#a88248',
      normalMap: brushedMetalNorm,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: brushedMetalRough,
      metalness: 0.90,
      roughness: 0.28,
      clearcoat: 0.2,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.25,
    }),
  );
  const bronzeDark = track(
    new THREE.MeshStandardMaterial({
      color: '#3a3835',
      emissive: '#100f0e',
      emissiveIntensity: 0.45,
      normalMap: brushedMetalNorm,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: brushedMetalRough,
      metalness: 0.84,
      roughness: 0.34,
      envMapIntensity: 1.0,
    }),
  );
  const brass = track(
    new THREE.MeshPhysicalMaterial({
      color: '#cfa660',
      normalMap: brushedMetalNorm,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughnessMap: brushedMetalRough,
      metalness: 0.94,
      roughness: 0.27,
      clearcoat: 0.20,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.30,
    }),
  );
  // Ultra-clear low-iron museum glazing — crystal clear with crisp whisper edge reflection (zero milky haze or sun-blob!)
  const glassLowIron = track(
    new THREE.MeshPhysicalMaterial({
      color: '#d8ecef',
      transparent: true,
      opacity: 0.018,
      roughness: 0.008,
      metalness: 0.0,
      clearcoat: 0.0,
      reflectivity: 0.08,
      depthWrite: false,
      envMapIntensity: 0.06,
      side: THREE.DoubleSide,
    }),
  );
  const glassSkylight = track(
    new THREE.MeshPhysicalMaterial({
      color: '#dce9f2',
      transparent: true,
      opacity: 0.22,
      roughness: 0.18,
      metalness: 0.0,
      emissive: '#cfe0ee',
      emissiveIntensity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const cofferedConcrete = track(
    new THREE.MeshStandardMaterial({
      map: configTex(trav.map.clone(), 4, 2, aniso),
      normalMap: configTex(trav.normalMap.clone(), 4, 2, aniso),
      roughnessMap: configTex(trav.roughnessMap.clone(), 4, 2, aniso),
      color: '#d5cbb9',
      roughness: 0.86,
      metalness: 0.01,
      envMapIntensity: 0.42,
      side: THREE.DoubleSide,
    }),
  );
  const louverOak = track(
    new THREE.MeshStandardMaterial({
      color: '#a88a64',
      normalMap: configTex(oak.normalMap.clone(), 1.5, 1.0, aniso),
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughnessMap: configTex(oak.roughnessMap.clone(), 1.5, 1.0, aniso),
      roughness: 0.74,
      metalness: 0.02,
      envMapIntensity: 0.42,
    }),
  );
  const gravel = track(
    new THREE.MeshStandardMaterial({
      map: configTex(gravelMaps.map, 6, 7, aniso),
      normalMap: configTex(gravelMaps.normalMap, 6, 7, aniso),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
  );
  const pebbleBed = track(
    new THREE.MeshStandardMaterial({
      map: configTex(pebbleMaps.map, 4, 4, aniso),
      normalMap: configTex(pebbleMaps.normalMap, 4, 4, aniso),
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.58,
      metalness: 0.04,
    }),
  );
  const boulderStone = track(
    new THREE.MeshStandardMaterial({
      map: configTex(boulderMaps.map, 2, 2, aniso),
      normalMap: configTex(boulderMaps.normalMap, 2, 2, aniso),
      roughnessMap: configTex(boulderMaps.roughnessMap, 2, 2, aniso),
      color: '#9a9e96',
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  const barkOlive = track(
    new THREE.MeshStandardMaterial({
      map: configTex(barkOl.map, 2, 4, aniso),
      normalMap: configTex(barkOl.normalMap, 2, 4, aniso),
      roughnessMap: configTex(barkOl.roughnessMap, 2, 4, aniso),
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const barkBirch = track(
    new THREE.MeshStandardMaterial({
      map: configTex(barkBi.map, 1.5, 4, aniso),
      normalMap: configTex(barkBi.normalMap, 1.5, 4, aniso),
      roughnessMap: configTex(barkBi.roughnessMap, 1.5, 4, aniso),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.82,
      metalness: 0.0,
    }),
  );

  [travertine, travertineDark, travertineSmooth, travertineFloor, plasterWarm, plasterDark, oakParquet, oakBench, basaltFloor, basaltWall, cofferedConcrete].forEach((m) => {
    if (m.map) track(m.map);
    if (m.normalMap) track(m.normalMap);
    if (m.roughnessMap) track(m.roughnessMap);
  });

  // Attach crisp multi-scale mineral micro-detail + macro-patina (+ wall-base contact patina on vertical walls!)
  attachMicroDetail(travertine, 14.0, 0.24, true);
  attachMicroDetail(travertineDark, 14.0, 0.24, true);
  attachMicroDetail(travertineSmooth, 12.0, 0.20, false);
  attachMicroDetail(travertineFloor, 18.0, 0.18, false, true);
  attachMicroDetail(valserQuartzite, 14.0, 0.28, true);
  attachMicroDetail(valserMonolith, 12.0, 0.26, false);
  attachMicroDetail(basaltFloor, 16.0, 0.22, false, true);
  attachMicroDetail(basaltWall, 12.0, 0.26, true);
  attachMicroDetail(plasterWarm, 16.0, 0.20, true);
  attachMicroDetail(plasterDark, 16.0, 0.22, true);
  attachMicroDetail(cofferedConcrete, 14.0, 0.26, false);
  attachMicroDetail(oakParquet, 10.0, 0.14, false, true);

  // Stream REAL CC0 Poly Haven 2K Photogrammetry PBR textures seamlessly in-place!
  const texLoader = new THREE.TextureLoader();
  const applyPolyHavenSet = (
    name: string,
    targets: Array<{ mat: THREE.MeshStandardMaterial; rx: number; ry: number; normScale: number; rough?: number; skipArm?: boolean }>,
  ) => {
    const loadMap = (suffix: string, srgb: boolean, cb: (t: THREE.Texture) => void) => {
      texLoader.load(
        assetUrl(`/pbr/${name}_${suffix}.webp`),
        (tex) => {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.anisotropy = aniso;
          track(tex);
          cb(tex);
        },
        undefined,
        () => {},
      );
    };
    loadMap('albedo', true, (base) => {
      for (const { mat, rx, ry } of targets) {
        const c = base.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; track(c);
        mat.map = c; mat.needsUpdate = true;
      }
    });
    loadMap('normal', false, (base) => {
      for (const { mat, rx, ry, normScale } of targets) {
        const c = base.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; track(c);
        mat.normalMap = c; mat.normalScale.set(normScale, normScale); mat.needsUpdate = true;
      }
    });
    if (targets.some((t) => !t.skipArm)) {
      loadMap('arm', false, (base) => {
        for (const { mat, rx, ry, rough, skipArm } of targets) {
          if (skipArm) continue;
          const c = base.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; track(c);
          mat.roughnessMap = c;
          if (rough !== undefined) mat.roughness = rough;
          mat.needsUpdate = true;
        }
      });
    }
  };

  applyPolyHavenSet('travertine', [
    { mat: travertine, rx: 1.4, ry: 1.4, normScale: 0.72, rough: 0.80 },
    { mat: travertineDark, rx: 1.4, ry: 1.4, normScale: 0.72, rough: 0.74 },
    { mat: travertineFloor, rx: 4.5, ry: 4.5, normScale: 0.34, rough: 0.56 },
  ]);
  applyPolyHavenSet('concrete', [
    { mat: cofferedConcrete, rx: 3.5, ry: 2.0, normScale: 0.78, rough: 0.88 },
  ]);
  // Note: Keep crisp 1K procedural horizontal Valser Quarzit, dark honed basaltWall/basaltFloor & seamless herringbone oak!
  applyPolyHavenSet('plaster', [
    { mat: plasterWarm, rx: 3.2, ry: 2.2, normScale: 0.42, rough: 0.92 },
    { mat: plasterDark, rx: 3.2, ry: 2.2, normScale: 0.44, rough: 0.86 },
    { mat: travertineSmooth, rx: 2.0, ry: 2.0, normScale: 0.28, rough: 0.74 },
  ]);
  applyPolyHavenSet('pebbles', [
    { mat: gravel, rx: 5.5, ry: 6.5, normScale: 1.05, rough: 0.94 },
    { mat: pebbleBed, rx: 3.5, ry: 3.5, normScale: 1.05, rough: 0.62 },
  ]);
  applyPolyHavenSet('bark', [
    { mat: barkOlive, rx: 2.0, ry: 4.0, normScale: 1.15, rough: 0.92 },
  ]);
  applyPolyHavenSet('parquet', [
    { mat: oakParquet, rx: 5.0, ry: 6.0, normScale: 0.56, rough: 0.80, skipArm: false },
  ]);
  applyPolyHavenSet('basalt', [
    { mat: boulderStone, rx: 2.2, ry: 2.2, normScale: 1.25, rough: 0.88 },
  ]);

  return {
    travertine,
    travertineDark,
    travertineSmooth,
    travertineFloor,
    valserQuartzite,
    valserMonolith,
    plasterWarm,
    plasterDark,
    oakParquet,
    oakBench,
    basaltFloor,
    basaltWall,
    pierDeck,
    bronze,
    bronzeDark,
    brass,
    glassLowIron,
    glassSkylight,
    cofferedConcrete,
    louverOak,
    canvasNormal,
    contactShadowTex,
    iesLightWashTex,
    gravel,
    barkOlive,
    barkBirch,
    pebbleBed,
    boulderStone,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
