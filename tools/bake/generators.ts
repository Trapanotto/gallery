// Offline generators for the procedural textures in public/tex. Run via tools/bake/run.mjs.
import * as THREE from 'three';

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


function smoothstepJS(e0: number, e1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// Fast deterministic 2D value noise & ridged multifractal noise for dramatic serrated Swiss Alps!
function hash2D(ix: number, iz: number, seed: number) {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x: number, z: number, seed: number) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}


export function generateTextures(): Record<string, THREE.Texture> {
  const aniso = 1;
  const track = <T,>(x: T): T => x;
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


  const pierCan = document.createElement('canvas');
  pierCan.width = pierCan.height = 1024;
  const pCtx2 = pierCan.getContext('2d')!;
  pCtx2.fillStyle = '#1f160f';
  pCtx2.fillRect(0, 0, 1024, 1024);
  const plankCount = 10;
  const plankH = 1024 / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const tone = 0.84 + (hash2D(p, 3, 19.1) - 0.5) * 0.24;
    pCtx2.fillStyle = `rgb(${Math.round(96 * tone)},${Math.round(72 * tone)},${Math.round(50 * tone)})`;
    pCtx2.fillRect(0, y0 + 3, 1024, plankH - 6);
    for (let g = 0; g < 36; g++) {
      pCtx2.strokeStyle = g % 2 === 0 ? 'rgba(24,16,10,0.18)' : 'rgba(154,122,90,0.12)';
      pCtx2.lineWidth = 1.6 + (g % 2) * 0.9;
      pCtx2.beginPath();
      const gy = y0 + 8 + hash2D(p, g, 7.3) * (plankH - 18);
      pCtx2.moveTo(0, gy);
      pCtx2.bezierCurveTo(340, gy + Math.sin(g + p) * 4.4, 680, gy - Math.cos(g * 1.3 + p) * 4.4, 1024, gy);
      pCtx2.stroke();
    }
    // Crisp dark stainless plank fasteners near outer deck edges
    pCtx2.fillStyle = 'rgba(42,38,34,0.72)';
    for (const bx of [52, 972]) {
      for (const by of [y0 + 26, y0 + plankH - 26]) {
        pCtx2.beginPath(); pCtx2.arc(bx, by, 4.2, 0, Math.PI * 2); pCtx2.fill();
      }
    }
    pCtx2.fillStyle = '#120d08';
    pCtx2.fillRect(0, y0, 1024, 4.5);
  }
  const pierTex = new THREE.CanvasTexture(pierCan);
  pierTex.wrapS = pierTex.wrapT = THREE.RepeatWrapping;
  pierTex.repeat.set(1.0, 3.0);
  pierTex.colorSpace = THREE.SRGBColorSpace;
  pierTex.anisotropy = 16;

  // Crisp height/crevice-masked 1024×1024 crystalline wind-blown snow drifts + roughness + clear normal map
  const pierSnowCan = document.createElement('canvas');
  pierSnowCan.width = pierSnowCan.height = 1024;
  const psCtx = pierSnowCan.getContext('2d')!;
  psCtx.drawImage(pierCan, 0, 0);
  const psImg = psCtx.getImageData(0, 0, 1024, 1024);
  const psData = psImg.data;
  const pierRoughCan = document.createElement('canvas');
  pierRoughCan.width = pierRoughCan.height = 1024;
  const prCtx = pierRoughCan.getContext('2d')!;
  const prImg = prCtx.createImageData(1024, 1024);
  const prData = prImg.data;
  const snowHeight = new Float32Array(1024 * 1024);
  const clearHeight = new Float32Array(1024 * 1024);
  for (let py = 0; py < 1024; py++) {
    const v = py / 1024;
    const pv = (v * plankCount) % 1;
    const seamDist = Math.min(pv, 1 - pv);
    for (let px = 0; px < 1024; px++) {
      const u = px / 1024;
      const edgeDist = Math.min(u, 1.0 - u);
      const nA = noise2D(u * 6.5, Math.sin(v * Math.PI * 2) * 1.5 + 2.5, 41.2);
      const nB = noise2D(u * 16.0, Math.cos(v * Math.PI * 2) * 2.5 + 4.1, 77.7);
      const nC = noise2D(u * 38.0, v * 38.0, 113.5);
      const n = nA * 0.48 + nB * 0.30 + nC * 0.22;
      const scallop = Math.sin(v * Math.PI * 2) * 0.075 + Math.cos(v * Math.PI * 4 + 1.2) * 0.048;
      const windEdge = (u < 0.5 ? edgeDist * 0.88 : edgeDist * 1.06) - scallop;
      const driftField = (1.0 - Math.max(0, windEdge) * 3.15) + (n - 0.5) * 0.62;
      const edgeSnow = smoothstepJS(0.22, 0.78, driftField + (nC - 0.5) * 0.24);
      const frostHalo = smoothstepJS(0.12, 0.42, driftField) * 0.28 * (1 - edgeSnow);
      const seamFrost = smoothstepJS(0.068, 0.01, seamDist) * smoothstepJS(0.32, 0.62, nB) * 0.85 * (edgeSnow > 0.08 ? 1.0 : 0.25);
      const scatter = edgeSnow > 0.15 ? smoothstepJS(0.76, 0.86, nC * 0.6 + nB * 0.4) * 0.45 : 0.0;
      const bollardHalo = smoothstepJS(0.09, 0.02, Math.abs(u - 0.05) + Math.abs((v * 3) % 1 - 0.5) * 0.45) * 0.62
        + smoothstepJS(0.09, 0.02, Math.abs(u - 0.95) + Math.abs((v * 3) % 1 - 0.5) * 0.45) * 0.62;
      const snow = Math.max(0, Math.min(1, Math.max(edgeSnow, seamFrost, bollardHalo, frostHalo) + scatter * 0.35));
      const wetBorder = smoothstepJS(0.28, 0.44, driftField) * (1.0 - snow);
      const idx = (py * 1024 + px) * 4;
      snowHeight[py * 1024 + px] = snow * 0.24 + nC * 0.14 * snow - (1.0 - snow) * smoothstepJS(0.045, 0.0, seamDist) * 0.45;
      clearHeight[py * 1024 + px] = psData[idx] / 255;
      const sCol = 204 + nC * 20;
      const dryScale = 1.0 - wetBorder * 0.22;
      psData[idx] = Math.round(psData[idx] * dryScale * (1 - snow) + (sCol - 10) * snow);
      psData[idx + 1] = Math.round(psData[idx + 1] * dryScale * (1 - snow) + (sCol - 2) * snow);
      psData[idx + 2] = Math.round(psData[idx + 2] * dryScale * (1 - snow) + (sCol + 14) * snow);
      const woodRough = 0.86 * (1 - wetBorder) + 0.78 * wetBorder;
      const rv = Math.round((woodRough * (1 - snow) + 0.95 * snow) * 255);
      prData[idx] = prData[idx + 1] = prData[idx + 2] = rv;
      prData[idx + 3] = 255;
    }
  }
  psCtx.putImageData(psImg, 0, 0);
  prCtx.putImageData(prImg, 0, 0);
  const buildPierNorm = (hArr: Float32Array, scale: number) => {
    const nc = document.createElement('canvas');
    nc.width = nc.height = 1024;
    const nctx = nc.getContext('2d')!;
    const nimg = nctx.createImageData(1024, 1024);
    const nd = nimg.data;
    const sh = (x: number, y: number) => hArr[((y + 1024) & 1023) * 1024 + ((x + 1024) & 1023)];
    for (let py = 0; py < 1024; py++) {
      for (let px = 0; px < 1024; px++) {
        const gx = (sh(px + 1, py - 1) + 2 * sh(px + 1, py) + sh(px + 1, py + 1)) - (sh(px - 1, py - 1) + 2 * sh(px - 1, py) + sh(px - 1, py + 1));
        const gy = (sh(px - 1, py + 1) + 2 * sh(px, py + 1) + sh(px + 1, py + 1)) - (sh(px - 1, py - 1) + 2 * sh(px, py - 1) + sh(px + 1, py - 1));
        const invLen = 1.0 / Math.hypot(-gx * scale, -gy * scale, 1.0);
        const idx = (py * 1024 + px) * 4;
        nd[idx] = Math.round((-gx * scale * invLen * 0.5 + 0.5) * 255);
        nd[idx + 1] = Math.round((-gy * scale * invLen * 0.5 + 0.5) * 255);
        nd[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
        nd[idx + 3] = 255;
      }
    }
    nctx.putImageData(nimg, 0, 0);
    const t = new THREE.CanvasTexture(nc);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1.0, 3.0);
    t.anisotropy = 8;
    return t;
  };
  const pierSnowNormalTex = buildPierNorm(snowHeight, 2.4);
  const pierClearNormalTex = buildPierNorm(clearHeight, 3.2);
  const pierSnowTex = new THREE.CanvasTexture(pierSnowCan);
  pierSnowTex.wrapS = pierSnowTex.wrapT = THREE.RepeatWrapping;
  pierSnowTex.repeat.set(1.0, 3.0);
  pierSnowTex.colorSpace = THREE.SRGBColorSpace;
  pierSnowTex.anisotropy = 16;
  const pierSnowRoughTex = new THREE.CanvasTexture(pierRoughCan);
  pierSnowRoughTex.wrapS = pierSnowRoughTex.wrapT = THREE.RepeatWrapping;
  pierSnowRoughTex.repeat.set(1.0, 3.0);
  pierSnowRoughTex.anisotropy = 8;

  const oak = createOakParquetMaps(512, aniso, [168, 130, 88], 91);
  const basaltTile = createBasaltMaps(1024, aniso, true, 203);
  const basaltSolid = createBasaltMaps(1024, aniso, false, 241);
  const birch = createBarkMaps(1024, aniso, 'birch');
  const slab = buildValserMaps(true, 809);
  const mono = buildValserMaps(false, 853);
  const out: Record<string, THREE.Texture> = {
    micro_normal: microNormTex,
    brushed_normal: brushedMetalNorm,
    brushed_arm: brushedMetalRough,
    pier_albedo: pierTex,
    pier_normal: pierClearNormalTex,
    pier_snow_albedo: pierSnowTex,
    pier_snow_normal: pierSnowNormalTex,
    pier_snow_arm: pierSnowRoughTex,
  };
  for (const [name, set] of Object.entries({ oak, basalt_tile: basaltTile, basalt_wall: basaltSolid, birch, valser_slab: slab, valser_mono: mono })) {
    out[name + '_albedo'] = set.map;
    out[name + '_normal'] = set.normalMap;
    out[name + '_arm'] = set.roughnessMap;
  }
  return out;
}
