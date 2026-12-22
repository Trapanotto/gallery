import * as THREE from 'three';

export interface MaterialLibrary {
  travertine: THREE.MeshStandardMaterial;
  travertineDark: THREE.MeshStandardMaterial;
  travertineSmooth: THREE.MeshStandardMaterial;
  travertineFloor: THREE.MeshStandardMaterial;
  valserQuartzite: THREE.MeshStandardMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  plasterDark: THREE.MeshStandardMaterial;
  oakParquet: THREE.MeshStandardMaterial;
  oakBench: THREE.MeshStandardMaterial;
  basaltFloor: THREE.MeshStandardMaterial;
  basaltWall: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  bronzeDark: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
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
        joint = jU < 0.004 || jV < 0.004 ? 1 : 0;
        bevel = Math.min(1, Math.min(jU / 0.014, jV / 0.014));
      }

      height[y * size + x] = (0.5 + n * 0.05 + vein * 0.04) * (0.86 + 0.14 * bevel) - joint * 0.25;

      const base = 24 + n * 12 + sp * 5 + tileVar * 255;
      const vGlow = vein * 26;
      const jDark = joint > 0.5 ? 0.65 : 1.0;
      const idx = (y * size + x) * 4;
      colorData[idx] = Math.min(255, Math.max(0, Math.round((base * 0.96 + vGlow * 0.95) * jDark)));
      colorData[idx + 1] = Math.min(255, Math.max(0, Math.round((base * 1.0 + vGlow * 0.94) * jDark)));
      colorData[idx + 2] = Math.min(255, Math.max(0, Math.round((base * 1.12 + vGlow * 0.85) * jDark)));
      colorData[idx + 3] = 255;

      const rough = Math.min(255, Math.max(70, Math.round((0.40 + n * 0.14 - vein * 0.06 + joint * 0.3) * 255)));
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
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  // Grounded natural museum tones at sharp 768×768 PBR resolution
  const trav = createTravertineMaps(768, aniso, 11, [198, 186, 166], 3, 2);
  const travDark = createTravertineMaps(768, aniso, 29, [168, 156, 138], 3, 2);
  const travFloor = createTravertineMaps(768, aniso, 47, [188, 178, 162], 2, 2);
  const oak = createOakParquetMaps(768, aniso, [148, 112, 74], 91);
  const oakDark = createOakParquetMaps(768, aniso, [110, 79, 50], 131);
  const basaltTile = createBasaltMaps(768, aniso, true, 203);
  const basaltSolid = createBasaltMaps(768, aniso, false, 241);
  const plasterW = createPlasterMaps(512, aniso, [218, 212, 202], 71, false);
  // Softened seamless limestone for curved coping rings & monolithic sculpture plinths (zero vertical tile seams!)
  const travSmoothMaps = createPlasterMaps(512, aniso, [168, 158, 142], 313, false);
  track(travSmoothMaps.map);
  track(travSmoothMaps.normalMap);
  track(travSmoothMaps.roughnessMap);

  // Iconic Peter-Zumthor Valser Quartzite: fine horizontal metamorphic silver-slate strata
  const valserMaps = (() => {
    const sz = 512;
    const fbm = makeTileNoise(24, 809);
    const fine = makeTileNoise(32, 821);
    const h = new Float32Array(sz * sz);
    const c = new Uint8Array(sz * sz * 4);
    const r = new Uint8Array(sz * sz * 4);
    for (let y = 0; y < sz; y++) {
      const v = y / sz;
      const band = Math.floor(v * 14);
      const bv = (v * 14) % 1;
      const bandTone = (Math.sin(band * 7.3) * 0.5 + 0.5 - 0.5) * 0.22;
      const j = bv < 0.03 ? 1 : 0;
      for (let x = 0; x < sz; x++) {
        const u = x / sz;
        const n = fbm(u * 0.8, v * 5.2, 4, 5);
        const sp = fine(u * 2.0, v * 4.0, 3, 12);
        const mica = sp > 0.72 ? (sp - 0.72) * 1.4 : 0;
        h[y * sz + x] = (0.5 + (n - 0.5) * 0.25 + mica * 0.15) * (j ? 0.45 : 1);
        const base = (56 + bandTone * 75 + (n - 0.5) * 24 + mica * 38) * (j ? 0.52 : 1);
        const idx = (y * sz + x) * 4;
        c[idx] = Math.min(255, Math.max(0, Math.round(base * 0.94)));
        c[idx + 1] = Math.min(255, Math.max(0, Math.round(base * 0.99)));
        c[idx + 2] = Math.min(255, Math.max(0, Math.round(base * 1.07)));
        c[idx + 3] = 255;
        const rv = Math.min(255, Math.max(60, Math.round((0.52 - mica * 0.22 + j * 0.35) * 255)));
        r[idx] = r[idx + 1] = r[idx + 2] = rv;
        r[idx + 3] = 255;
      }
    }
    const map = new THREE.DataTexture(c, sz, sz, THREE.RGBAFormat);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.needsUpdate = true;
    const roughnessMap = new THREE.DataTexture(r, sz, sz, THREE.RGBAFormat);
    roughnessMap.anisotropy = aniso; roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.needsUpdate = true;
    const normalMap = buildNormalFromHeight(h, sz, 3.6);
    normalMap.anisotropy = aniso;
    return { map, normalMap, roughnessMap };
  })();
  track(valserMaps.map);
  track(valserMaps.normalMap);
  track(valserMaps.roughnessMap);

  const plasterD = createPlasterMaps(512, aniso, [42, 46, 56], 113, true);
  const barkOl = createBarkMaps(512, aniso, 'olive');
  const barkBi = createBarkMaps(512, aniso, 'birch');
  const gravelMaps = createGravelAndPebbleMaps(512, aniso, false, 501);
  const pebbleMaps = createGravelAndPebbleMaps(512, aniso, true, 607);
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

  [trav, travDark, travFloor, oak, oakDark, basaltTile, basaltSolid, plasterW, plasterD, barkOl, barkBi, boulderMaps].forEach((set) => {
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
    new THREE.MeshStandardMaterial({
      map: configTex(valserMaps.map, 2, 3, aniso),
      normalMap: configTex(valserMaps.normalMap, 2, 3, aniso),
      roughnessMap: configTex(valserMaps.roughnessMap, 2, 3, aniso),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.62,
      metalness: 0.12,
      envMapIntensity: 0.62,
    }),
  );

  const travertine = track(
    new THREE.MeshStandardMaterial({
      map: configTex(trav.map.clone(), 1.5, 1.5, aniso),
      normalMap: configTex(trav.normalMap.clone(), 1.5, 1.5, aniso),
      roughnessMap: configTex(trav.roughnessMap.clone(), 1.5, 1.5, aniso),
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.48,
    }),
  );
  const travertineDark = track(
    new THREE.MeshStandardMaterial({
      map: configTex(travDark.map.clone(), 1.5, 1.5, aniso),
      normalMap: configTex(travDark.normalMap.clone(), 1.5, 1.5, aniso),
      roughnessMap: configTex(travDark.roughnessMap.clone(), 1.5, 1.5, aniso),
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.72,
      metalness: 0.03,
      envMapIntensity: 0.52,
    }),
  );
  const travertineSmooth = track(
    new THREE.MeshStandardMaterial({
      map: configTex(travSmoothMaps.map, 2, 2, aniso),
      normalMap: configTex(travSmoothMaps.normalMap, 2, 2, aniso),
      roughnessMap: configTex(travSmoothMaps.roughnessMap, 2, 2, aniso),
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.76,
      metalness: 0.02,
      envMapIntensity: 0.42,
    }),
  );
  const travertineFloor = track(
    new THREE.MeshStandardMaterial({
      map: configTex(travFloor.map.clone(), 5, 5, aniso),
      normalMap: configTex(travFloor.normalMap.clone(), 5, 5, aniso),
      roughnessMap: configTex(travFloor.roughnessMap.clone(), 5, 5, aniso),
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.44,
      metalness: 0.04,
      envMapIntensity: 0.65,
    }),
  );
  const plasterWarm = track(
    new THREE.MeshStandardMaterial({
      map: configTex(plasterW.map.clone(), 3, 2, aniso),
      normalMap: configTex(plasterW.normalMap.clone(), 3, 2, aniso),
      roughnessMap: configTex(plasterW.roughnessMap.clone(), 3, 2, aniso),
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.35,
    }),
  );
  const plasterDark = track(
    new THREE.MeshStandardMaterial({
      map: configTex(plasterD.map.clone(), 3, 2, aniso),
      normalMap: configTex(plasterD.normalMap.clone(), 3, 2, aniso),
      roughnessMap: configTex(plasterD.roughnessMap.clone(), 3, 2, aniso),
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.42,
    }),
  );
  const oakParquet = track(
    new THREE.MeshStandardMaterial({
      map: configTex(oak.map.clone(), 4, 5, aniso),
      normalMap: configTex(oak.normalMap.clone(), 4, 5, aniso),
      roughnessMap: configTex(oak.roughnessMap.clone(), 4, 5, aniso),
      normalScale: new THREE.Vector2(0.06, 0.06),
      roughness: 0.68,
      metalness: 0.0,
      envMapIntensity: 0.28,
    }),
  );
  const oakBench = track(
    new THREE.MeshStandardMaterial({
      map: configTex(oakDark.map.clone(), 1.2, 1.0, aniso),
      normalMap: configTex(oakDark.normalMap.clone(), 1.2, 1.0, aniso),
      roughnessMap: configTex(oakDark.roughnessMap.clone(), 1.2, 1.0, aniso),
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.54,
      metalness: 0.01,
      envMapIntensity: 0.35,
    }),
  );
  const basaltFloor = track(
    new THREE.MeshStandardMaterial({
      map: configTex(basaltTile.map.clone(), 6, 7, aniso),
      normalMap: configTex(basaltTile.normalMap.clone(), 6, 7, aniso),
      roughnessMap: configTex(basaltTile.roughnessMap.clone(), 6, 7, aniso),
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.66,
      metalness: 0.03,
      envMapIntensity: 0.38,
    }),
  );
  const basaltWall = track(
    new THREE.MeshStandardMaterial({
      map: configTex(basaltSolid.map.clone(), 2, 2, aniso),
      normalMap: configTex(basaltSolid.normalMap.clone(), 2, 2, aniso),
      roughnessMap: configTex(basaltSolid.roughnessMap.clone(), 2, 2, aniso),
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.56,
      metalness: 0.06,
      envMapIntensity: 0.55,
    }),
  );
  const bronze = track(
    new THREE.MeshStandardMaterial({
      color: '#9c7742',
      metalness: 0.88,
      roughness: 0.30,
      envMapIntensity: 1.05,
    }),
  );
  const bronzeDark = track(
    new THREE.MeshStandardMaterial({
      color: '#1e1b18',
      metalness: 0.80,
      roughness: 0.42,
      envMapIntensity: 0.65,
    }),
  );
  const brass = track(
    new THREE.MeshStandardMaterial({
      color: '#c29b59',
      metalness: 0.90,
      roughness: 0.24,
      envMapIntensity: 1.1,
    }),
  );
  // Ultra-clear low-iron museum glazing — crystal clear with crisp delicate edge reflection!
  const glassLowIron = track(
    new THREE.MeshPhysicalMaterial({
      color: '#dce8ec',
      transparent: true,
      opacity: 0.045,
      roughness: 0.08,
      metalness: 0.02,
      reflectivity: 0.45,
      depthWrite: false,
      envMapIntensity: 0.28,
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
      roughness: 0.72,
      metalness: 0.02,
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
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.92,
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

  [travertine, travertineDark, travertineFloor, plasterWarm, plasterDark, oakParquet, oakBench, basaltFloor, basaltWall, cofferedConcrete].forEach((m) => {
    if (m.map) track(m.map);
    if (m.normalMap) track(m.normalMap);
    if (m.roughnessMap) track(m.roughnessMap);
  });

  return {
    travertine,
    travertineDark,
    travertineSmooth,
    travertineFloor,
    valserQuartzite,
    plasterWarm,
    plasterDark,
    oakParquet,
    oakBench,
    basaltFloor,
    basaltWall,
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
