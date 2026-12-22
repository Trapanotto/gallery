import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createAlpineLakeSurface, type AnimatedWaterSurface } from './water.ts';
import { loadPHModel } from './ph-models.ts';
import { assetUrl } from '../assets.ts';
import type { LightingMood, WeatherMode } from './architecture-spec.ts';

export interface EnvironmentSystem {
  group: THREE.Group;
  lake: AnimatedWaterSurface;
  setMood: (mood: LightingMood) => {
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    skyHorizon: THREE.Color;
    skyZenith: THREE.Color;
  };
  setWeather: (mode: WeatherMode) => void;
  update: (time: number) => void;
  dispose: () => void;
}

const MOOD_PRESETS: Record<
  LightingMood,
  {
    sunDir: [number, number, number];
    sunColor: string;
    skyZenith: string;
    skyHorizon: string;
    cloudColor: string;
    cloudShadow: string;
    fogColor: string;
  }
> = {
  morning: {
    sunDir: [0.74, 0.30, -0.60],
    sunColor: '#ffe9c4',
    skyZenith: '#215292',
    skyHorizon: '#bdd7ed',
    cloudColor: '#f7f9fc',
    cloudShadow: '#7b97b7',
    fogColor: '#bcd3e7',
  },
  golden: {
    sunDir: [-0.72, 0.24, -0.65],
    sunColor: '#ffa95c',
    skyZenith: '#213a66',
    skyHorizon: '#e59962',
    cloudColor: '#ffd4a3',
    cloudShadow: '#6b4d5a',
    fogColor: '#d09e7d',
  },
  evening: {
    sunDir: [-0.35, 0.10, -0.93],
    sunColor: '#6f96cf',
    skyZenith: '#0a1428',
    skyHorizon: '#233652',
    cloudColor: '#2f4463',
    cloudShadow: '#111c2e',
    fogColor: '#1a2840',
  },
};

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

function ridgedFbm(x: number, z: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = noise2D(x * freq, z * freq, seed + i * 19.3);
    // Crisp ridge fold (sharp Matterhorn-style arêtes)
    let r = 1.0 - Math.abs(n * 2.0 - 1.0);
    r = r * r * weight;
    weight = Math.max(0.25, Math.min(1.0, r * 1.9));
    sum += r * amp;
    // Domain rotation reduces axial grid artifacts
    const nx = x * 0.8 + z * 0.6;
    const nz = -x * 0.6 + z * 0.8;
    x = nx;
    z = nz;
    freq *= 2.06;
    amp *= 0.48;
  }
  return sum;
}

export function createAlpineEnvironment(): EnvironmentSystem {
  const group = new THREE.Group();

  // 1. Physical Procedural Sky Dome with drifting layered cumulus clouds
  const skyGeo = new THREE.SphereGeometry(520, 48, 28);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(...MOOD_PRESETS.morning.sunDir).normalize() },
      uSunColor: { value: new THREE.Color(MOOD_PRESETS.morning.sunColor) },
      uZenith: { value: new THREE.Color(MOOD_PRESETS.morning.skyZenith) },
      uHorizon: { value: new THREE.Color(MOOD_PRESETS.morning.skyHorizon) },
      uCloudColor: { value: new THREE.Color(MOOD_PRESETS.morning.cloudColor) },
      uCloudShadow: { value: new THREE.Color(MOOD_PRESETS.morning.cloudShadow) },
      uNightFactor: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uCloudColor;
      uniform vec3 uCloudShadow;
      uniform float uNightFactor;
      varying vec3 vDir;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * vnoise(p);
          p = r * p * 2.02 + vec2(4.3, 1.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float elev = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(elev, 0.54));

        float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
        // Smooth atmospheric Mie scatter glow without a hard floating white pinprick dot behind window glass
        col += uSunColor * pow(sunCos, 6.0) * 0.22;
        col += uSunColor * pow(sunCos, 48.0) * 0.14;

        if (d.y > 0.02) {
          vec2 cuv = d.xz / (d.y + 0.16);
          float drift = uTime * 0.008;
          float n1 = fbm(cuv * 0.92 + vec2(drift, drift * 0.35));
          float n2 = fbm(cuv * 1.85 + vec2(-drift * 0.6, drift * 0.45) + n1 * 0.55);
          float density = smoothstep(0.47, 0.78, n1 * 0.68 + n2 * 0.36);
          density *= smoothstep(0.02, 0.20, d.y);
          float lightSide = smoothstep(0.32, 0.78, n2 + sunCos * 0.35);
          vec3 cloudCol = mix(uCloudShadow, uCloudColor, lightSide);
          col = mix(col, cloudCol, density * 0.82);
        }

        if (uNightFactor > 0.05 && d.y > 0.08) {
          vec2 sg = floor(d.xz / (d.y + 0.15) * 120.0);
          float s = hash2(sg);
          float star = smoothstep(0.9965, 0.9999, s) * uNightFactor * smoothstep(0.08, 0.45, d.y);
          col += vec3(0.9, 0.95, 1.0) * star * 1.4;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.userData.skipGTAO = true;
  group.add(skyDome);

  // 2. Vast Swiss Alpine Lake outside the North Belvedere panoramic window
  const lake = createAlpineLakeSurface(720, 340);
  lake.mesh.position.set(0, -1.6, -188);
  lake.mesh.userData.skipGTAO = true;
  group.add(lake.mesh);

  // 3. Serrated Ridged-Multifractal Swiss Alps Mountain Ranges
  const mountainMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(...MOOD_PRESETS.morning.sunDir).normalize() },
      uSunColor: { value: new THREE.Color(MOOD_PRESETS.morning.sunColor) },
      uFogColor: { value: new THREE.Color(MOOD_PRESETS.morning.fogColor) },
      uAmbientColor: { value: new THREE.Color('#6a86a8') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform vec3 uAmbientColor;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      float mHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float mNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x),
          mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float mFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * mNoise(p);
          p = r * p * 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 baseN = normalize(vNormalW);
        // High-frequency procedural rock-strata micro-normal perturbation
        float sA = mFbm(vec2(vWorldPos.x * 0.08, vWorldPos.y * 0.28 + vWorldPos.z * 0.05));
        float sB = mFbm(vec2(vWorldPos.x * 0.08 + 1.4, vWorldPos.y * 0.28 + vWorldPos.z * 0.05));
        float sC = mFbm(vec2(vWorldPos.x * 0.08, vWorldPos.y * 0.28 + vWorldPos.z * 0.05 + 1.4));
        vec3 microPerturb = vec3((sB - sA) * 0.92, (sC - sA) * 0.42, (sC - sB) * 0.92);
        vec3 N = normalize(baseN + microPerturb);

        float slope = 1.0 - clamp(N.y, 0.0, 1.0);
        float elev = vWorldPos.y;
        float texN = mFbm(vWorldPos.xz * 0.11);
        float canopyTex = mFbm(vWorldPos.xz * 0.46);
        float strata = sin(vWorldPos.y * 0.85 + texN * 5.2) * 0.5 + 0.5;

        // Shoreline wet rock skirt near lake edge
        vec3 shore = mix(vec3(0.18, 0.19, 0.18), vec3(0.29, 0.28, 0.26), texN);
        // Mottled dark alpine conifer timberline
        vec3 forest = mix(vec3(0.04, 0.10, 0.06), vec3(0.10, 0.19, 0.10), canopyTex * 0.8 + texN * 0.2);
        // Stratified craggy Swiss granite
        vec3 rock = mix(vec3(0.14, 0.16, 0.20), vec3(0.37, 0.38, 0.42), texN * 0.68 + strata * 0.32);
        // Crisp sunlit snow & glacial couloirs
        vec3 snow = mix(vec3(0.76, 0.83, 0.92), vec3(0.96, 0.98, 1.0), texN);

        float shoreMask = smoothstep(-1.4, 2.2, elev);
        float rockMask = smoothstep(0.12, 0.36, slope + (elev - 17.0) * 0.017 + (texN - 0.5) * 0.12);
        // Couloirs / snow gullies cling to high concave faces and flatter high ridges
        float gully = smoothstep(0.35, 0.72, mNoise(vec2(vWorldPos.x * 0.045, vWorldPos.z * 0.045)));
        float snowLine = smoothstep(20.0, 38.0, elev + (texN - 0.5) * 16.0 - slope * 21.0 + gully * 10.0);

        vec3 albedo = mix(shore, forest, shoreMask);
        albedo = mix(albedo, rock, rockMask);
        albedo = mix(albedo, snow, snowLine * (1.0 - smoothstep(0.46, 0.70, slope)));

        float diff = max(dot(N, normalize(uSunDir)), 0.0);
        // Subtle cool alpine sky bounce in shadow faces
        vec3 shadowTint = uAmbientColor * mix(0.42, 0.64, snowLine);
        vec3 lit = albedo * (shadowTint + uSunColor * diff * 1.18);

        // Crisp aerial perspective separating near, mid, and far mountain layers
        float dist = length(cameraPosition - vWorldPos);
        float fog = smoothstep(145.0, 480.0, dist);
        lit = mix(lit, uFogColor, clamp(fog * 0.72, 0.0, 0.74));

        gl_FragColor = vec4(lit, 1.0);
      }
    `,
  });

  const ridgeMesh = (
    width: number,
    depth: number,
    segX: number,
    segZ: number,
    zPos: number,
    peakScale: number,
    seed: number,
    carveChannel = false,
  ) => {
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const zNorm = 1.0 - Math.abs(z / (depth * 0.5));
      const baseRidge = ridgedFbm(x * 0.0085, z * 0.015, seed, 5);
      const spurDetail = ridgedFbm(x * 0.022, z * 0.028, seed + 11.7, 3);
      // Dramatic twin framing peaks left & right with deep glacial notch at center
      const massifProfile = carveChannel
        ? smoothstepJS(34, 108, Math.abs(x))
        : 0.62 + 0.55 * smoothstepJS(22, 118, Math.abs(x));
      const edgeTaper = Math.pow(Math.max(0, zNorm), 0.68);
      const h = (baseRidge * 0.76 + spurDetail * 0.24) * peakScale * edgeTaper * massifProfile;
      pos.setY(i, Math.max(-2.6, h - 2.6));
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mountainMat);
    m.position.set(0, 0, zPos);
    group.add(m);
    return geo;
  };

  const ridgeGeos = [
    // Far high-resolution snow-capped Swiss Alps massif
    ridgeMesh(820, 145, 220, 56, -312, 128, 2.1, false),
    // Mid craggy granite range flanking the lake
    ridgeMesh(640, 105, 160, 40, -218, 76, 6.4, false),
    // Near forested shoreline headlands carving a broad natural bay across the lake
    ridgeMesh(520, 96, 128, 32, -138, 34, 9.2, true),
  ];

  // Near exterior stone terrace extending smoothly beyond the Belvedere panoramic window (large-format honed limestone pavers!)
  const pCan = document.createElement('canvas');
  pCan.width = pCan.height = 512;
  const pCtx = pCan.getContext('2d')!;
  const tiles = 4;
  const tileSz = 512 / tiles;
  pCtx.fillStyle = '#5c5750';
  pCtx.fillRect(0, 0, 512, 512);
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const hVal = hash2D(tx, ty, 31.4);
      const tone = 0.92 + hVal * 0.14;
      const r = Math.round(142 * tone);
      const g = Math.round(135 * tone);
      const b = Math.round(124 * tone);
      pCtx.fillStyle = `rgb(${r},${g},${b})`;
      pCtx.fillRect(tx * tileSz + 2, ty * tileSz + 2, tileSz - 4, tileSz - 4);
      // Subtle mineral flecks & limestone variation inside each slab
      for (let k = 0; k < 55; k++) {
        const fx = tx * tileSz + 4 + hash2D(tx * 17 + k, ty * 13, 5.1) * (tileSz - 8);
        const fy = ty * tileSz + 4 + hash2D(tx * 11, ty * 23 + k, 8.7) * (tileSz - 8);
        const dark = k % 2 === 0;
        pCtx.fillStyle = dark ? 'rgba(62,56,48,0.08)' : 'rgba(232,226,216,0.09)';
        pCtx.fillRect(fx, fy, 4 + (k % 9), 2 + (k % 4));
      }
      // Whisper-subtle inner chamfer highlight
      pCtx.strokeStyle = 'rgba(232,226,216,0.16)';
      pCtx.lineWidth = 1;
      pCtx.strokeRect(tx * tileSz + 2.5, ty * tileSz + 2.5, tileSz - 5, tileSz - 5);
    }
  }
  const pTex = new THREE.CanvasTexture(pCan);
  pTex.colorSpace = THREE.SRGBColorSpace;
  pTex.wrapS = pTex.wrapT = THREE.RepeatWrapping;
  pTex.repeat.set(7.5, 2.5);
  pTex.anisotropy = 8;
  const terraceMat = new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.86, metalness: 0.02 });
  const copingMat = new THREE.MeshStandardMaterial({ color: '#3b3935', roughness: 0.68, metalness: 0.08 });
  const bronzeRailMat = new THREE.MeshStandardMaterial({ color: '#32302d', metalness: 0.84, roughness: 0.32, envMapIntensity: 0.95 });

  const terraceGeo = new THREE.BoxGeometry(36, 0.8, 12);
  const terrace = new THREE.Mesh(terraceGeo, terraceMat);
  terrace.position.set(0, -0.45, -43.0);
  terrace.receiveShadow = true;
  group.add(terrace);

  // Subtle recessed architectural terrace edge drainage border
  const drainGeo = new THREE.BoxGeometry(36, 0.04, 0.55);
  const drain = new THREE.Mesh(drainGeo, copingMat);
  drain.position.set(0, -0.04, -37.55);
  group.add(drain);

  // Low dark-coping architectural parapet split cleanly around x in [-2.4, +2.4] leading to Alpine Pier!
  const parapetSideGeo = new THREE.BoxGeometry(15.6, 0.56, 0.62);
  const copingSideGeo = new THREE.BoxGeometry(15.72, 0.09, 0.72);
  const topRailSideGeo = new THREE.BoxGeometry(15.6, 0.045, 0.055);
  for (const side of [-1, 1]) {
    const cx = side * 10.2;
    const pSide = new THREE.Mesh(parapetSideGeo, terraceMat);
    pSide.position.set(cx, 0.24, -48.7);
    group.add(pSide);
    const cSide = new THREE.Mesh(copingSideGeo, copingMat);
    cSide.position.set(cx, 0.56, -48.7);
    group.add(cSide);
    const rSide = new THREE.Mesh(topRailSideGeo, bronzeRailMat);
    rSide.position.set(cx, 1.04, -48.7);
    group.add(rSide);
  }
  const postGeo = new THREE.BoxGeometry(0.045, 0.48, 0.045);
  for (let px = -16.5; px <= 16.51; px += 3.0) {
    if (Math.abs(px) < 2.2) continue;
    const post = new THREE.Mesh(postGeo, bronzeRailMat);
    post.position.set(px, 0.80, -48.7);
    group.add(post);
  }

  // Stone descending steps onto Weathered Smoked-Larch Wooden Alpine Pier (Holzsteg, z in [-64.0, -50.8], y = -0.85)
  const pierCan = document.createElement('canvas');
  pierCan.width = pierCan.height = 512;
  const pCtx2 = pierCan.getContext('2d')!;
  pCtx2.fillStyle = '#1f160f';
  pCtx2.fillRect(0, 0, 512, 512);
  const plankCount = 10;
  const plankH = 512 / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const tone = 0.84 + (hash2D(p, 3, 19.1) - 0.5) * 0.24;
    pCtx2.fillStyle = `rgb(${Math.round(96 * tone)},${Math.round(72 * tone)},${Math.round(50 * tone)})`;
    pCtx2.fillRect(0, y0 + 2, 512, plankH - 3.5);
    for (let g = 0; g < 22; g++) {
      pCtx2.strokeStyle = g % 2 === 0 ? 'rgba(24,16,10,0.16)' : 'rgba(154,122,90,0.10)';
      pCtx2.lineWidth = 1 + (g % 2) * 0.6;
      pCtx2.beginPath();
      const gy = y0 + 4 + hash2D(p, g, 7.3) * (plankH - 9);
      pCtx2.moveTo(0, gy);
      pCtx2.bezierCurveTo(170, gy + Math.sin(g + p) * 2.2, 340, gy - Math.cos(g * 1.3 + p) * 2.2, 512, gy);
      pCtx2.stroke();
    }
    // Subtle dark stainless plank fasteners near outer deck edges
    pCtx2.fillStyle = 'rgba(42,38,34,0.65)';
    for (const bx of [26, 486]) {
      for (const by of [y0 + 13, y0 + plankH - 13]) {
        pCtx2.beginPath(); pCtx2.arc(bx, by, 2.2, 0, Math.PI * 2); pCtx2.fill();
      }
    }
    pCtx2.fillStyle = '#120d08';
    pCtx2.fillRect(0, y0, 512, 2.5);
  }
  const pierTex = new THREE.CanvasTexture(pierCan);
  pierTex.wrapS = pierTex.wrapT = THREE.RepeatWrapping;
  pierTex.repeat.set(1.0, 3.0);
  pierTex.colorSpace = THREE.SRGBColorSpace;
  pierTex.anisotropy = 8;

  // Crisp height/crevice-masked crystalline wind-blown snow drifts + roughness map (repeat.x = 1.0 -> ZERO airbrush fog or seam!)
  const pierSnowCan = document.createElement('canvas');
  pierSnowCan.width = pierSnowCan.height = 512;
  const psCtx = pierSnowCan.getContext('2d')!;
  psCtx.drawImage(pierCan, 0, 0);
  const psImg = psCtx.getImageData(0, 0, 512, 512);
  const psData = psImg.data;
  const pierRoughCan = document.createElement('canvas');
  pierRoughCan.width = pierRoughCan.height = 512;
  const prCtx = pierRoughCan.getContext('2d')!;
  const prImg = prCtx.createImageData(512, 512);
  const prData = prImg.data;
  const snowHeight = new Float32Array(512 * 512);
  for (let py = 0; py < 512; py++) {
    const v = py / 512;
    const pv = (v * plankCount) % 1;
    const seamDist = Math.min(pv, 1 - pv);
    for (let px = 0; px < 512; px++) {
      const u = px / 512;
      const edgeDist = Math.min(u, 1.0 - u);
      const nA = noise2D(u * 6.5, Math.sin(v * Math.PI * 2) * 1.5 + 2.5, 41.2);
      const nB = noise2D(u * 16.0, Math.cos(v * Math.PI * 2) * 2.5 + 4.1, 77.7);
      const nC = noise2D(u * 38.0, v * 38.0, 113.5);
      const n = nA * 0.48 + nB * 0.30 + nC * 0.22;
      // Strongly scalloped organic wind-blown snow-drift lip curving naturally across timber planks!
      const scallop = Math.sin(v * Math.PI * 2) * 0.075 + Math.cos(v * Math.PI * 4 + 1.2) * 0.048;
      const windEdge = (u < 0.5 ? edgeDist * 0.88 : edgeDist * 1.06) - scallop;
      const driftField = (1.0 - Math.max(0, windEdge) * 3.15) + (n - 0.5) * 0.62;
      const edgeSnow = smoothstepJS(0.42, 0.56, driftField);
      const seamFrost = smoothstepJS(0.068, 0.01, seamDist) * smoothstepJS(0.32, 0.62, nB) * 0.85;
      const scatter = smoothstepJS(0.76, 0.86, nC * 0.6 + nB * 0.4) * 0.55;
      const snow = Math.max(0, Math.min(1, Math.max(edgeSnow, seamFrost) + scatter * 0.35));
      snowHeight[py * 512 + px] = snow * 0.82 + nC * 0.18 * snow - (1.0 - snow) * smoothstepJS(0.04, 0.0, seamDist) * 0.65;
      const idx = (py * 512 + px) * 4;
      const sparkle = nC > 0.84 ? 22 : 0;
      const sCol = 212 + nC * 20 + sparkle;
      psData[idx] = Math.round(psData[idx] * (1 - snow) + (sCol - 8) * snow);
      psData[idx + 1] = Math.round(psData[idx + 1] * (1 - snow) + (sCol - 1) * snow);
      psData[idx + 2] = Math.round(psData[idx + 2] * (1 - snow) + (sCol + 16) * snow);
      const rv = Math.round((0.74 * (1 - snow) + (sparkle > 0 ? 0.26 : 0.44) * snow) * 255);
      prData[idx] = prData[idx + 1] = prData[idx + 2] = rv;
      prData[idx + 3] = 255;
    }
  }
  psCtx.putImageData(psImg, 0, 0);
  prCtx.putImageData(prImg, 0, 0);
  // Crisp Sobel normal map capturing sculpted drift edges & recessed plank crevices!
  const pierNormCan = document.createElement('canvas');
  pierNormCan.width = pierNormCan.height = 512;
  const pnCtx = pierNormCan.getContext('2d')!;
  const pnImg = pnCtx.createImageData(512, 512);
  const pnData = pnImg.data;
  const sampleH = (x: number, y: number) => snowHeight[((y + 512) & 511) * 512 + ((x + 512) & 511)];
  for (let py = 0; py < 512; py++) {
    for (let px = 0; px < 512; px++) {
      const gx = (sampleH(px + 1, py - 1) + 2 * sampleH(px + 1, py) + sampleH(px + 1, py + 1))
        - (sampleH(px - 1, py - 1) + 2 * sampleH(px - 1, py) + sampleH(px - 1, py + 1));
      const gy = (sampleH(px - 1, py + 1) + 2 * sampleH(px, py + 1) + sampleH(px + 1, py + 1))
        - (sampleH(px - 1, py - 1) + 2 * sampleH(px, py - 1) + sampleH(px + 1, py - 1));
      const nx = -gx * 2.2;
      const ny = -gy * 2.2;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (py * 512 + px) * 4;
      pnData[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      pnData[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      pnData[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      pnData[idx + 3] = 255;
    }
  }
  pnCtx.putImageData(pnImg, 0, 0);
  const pierSnowNormalTex = new THREE.CanvasTexture(pierNormCan);
  pierSnowNormalTex.wrapS = pierSnowNormalTex.wrapT = THREE.RepeatWrapping;
  pierSnowNormalTex.repeat.set(1.0, 3.0);
  pierSnowNormalTex.anisotropy = 4;
  const pierSnowTex = new THREE.CanvasTexture(pierSnowCan);
  pierSnowTex.wrapS = pierSnowTex.wrapT = THREE.RepeatWrapping;
  pierSnowTex.repeat.set(1.0, 3.0);
  pierSnowTex.colorSpace = THREE.SRGBColorSpace;
  pierSnowTex.anisotropy = 8;
  const pierSnowRoughTex = new THREE.CanvasTexture(pierRoughCan);
  pierSnowRoughTex.wrapS = pierSnowRoughTex.wrapT = THREE.RepeatWrapping;
  pierSnowRoughTex.repeat.set(1.0, 3.0);
  pierSnowRoughTex.anisotropy = 4;
  const pierWoodMat = new THREE.MeshPhysicalMaterial({ map: pierTex, color: '#eadbc8', roughness: 0.66, metalness: 0.02, clearcoat: 0.14, clearcoatRoughness: 0.45 });
  const pilingMat = new THREE.MeshStandardMaterial({ color: '#24211e', roughness: 0.92, metalness: 0.0 });
  const bollardGlowMat = new THREE.MeshStandardMaterial({ color: '#ffdfaa', emissive: '#ffbc6b', emissiveIntensity: 1.5, roughness: 0.3 });
  for (let st = 0; st < 4; st++) {
    const sy = -0.21 * (st + 1);
    const sz = -48.6 - st * 0.58;
    const step = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.22, 0.62), copingMat);
    step.position.set(0, sy + 0.1, sz);
    step.receiveShadow = true;
    group.add(step);
  }
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.22, 13.4), pierWoodMat);
  pierDeck.position.set(0, -0.96, -57.3);
  pierDeck.receiveShadow = true;
  group.add(pierDeck);
  // Heavy weathered Swiss timber outer fascia stringer beams & far-end rim (solid lakeside carpentry!)
  const fasciaMat = new THREE.MeshStandardMaterial({ color: '#2b221a', roughness: 0.90, metalness: 0.02 });
  const sideFasciaGeo = new THREE.BoxGeometry(0.20, 0.34, 13.6);
  for (const sx of [-2.60, 2.60]) {
    const sf = new THREE.Mesh(sideFasciaGeo, fasciaMat);
    sf.position.set(sx, -1.04, -57.3);
    group.add(sf);
  }
  const endFascia = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.34, 0.20), fasciaMat);
  endFascia.position.set(0, -1.04, -64.05);
  group.add(endFascia);
  const wetCollarMat = new THREE.MeshStandardMaterial({ color: '#171410', roughness: 0.35, metalness: 0.04 });
  for (const [px, pz] of [[-2.48, -52.5], [2.48, -52.5], [-2.48, -57.5], [2.48, -57.5], [-2.48, -63.2], [2.48, -63.2]]) {
    const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 2.8, 12), pilingMat);
    pile.position.set(px, -2.0, pz);
    const wetCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.42, 12), wetCollarMat);
    wetCollar.position.set(px, -1.52, pz);
    const baseCollar = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.08, 0.19), bronzeRailMat);
    baseCollar.position.set(px, -0.81, pz);
    const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.62, 0.10), bronzeRailMat);
    bollard.position.set(px, -0.46, pz);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.11), bollardGlowMat);
    lamp.position.set(px, -0.10, pz);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.045, 0.17), bronzeRailMat);
    cap.position.set(px, 0.0, pz);
    group.add(pile, wetCollar, baseCollar, bollard, lamp, cap);
    if (pz > -60) {
      const bLight = new THREE.PointLight('#ffca82', 4.5, 7.5, 2.0);
      bLight.position.set(px, 0.06, pz);
      group.add(bLight);
    }
  }
  // Cool-blue shadowed alpine snow caps on bench + 6 bollards + softly tapered snow drift collars (ZERO worm mounds or black pucks!)
  const snowEdgeMat = new THREE.MeshStandardMaterial({ color: '#d6e2f0', roughness: 0.72, metalness: 0.0, envMapIntensity: 0.20 });
  const snowTrimGroup = new THREE.Group();
  const benchSnow = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.026, 0.44), snowEdgeMat);
  benchSnow.position.set(0, -0.368, -62.5);
  snowTrimGroup.add(benchSnow);
  const bolCapSnowGeo = new THREE.BoxGeometry(0.165, 0.032, 0.165);
  const bolCollarSnowGeo = new THREE.CylinderGeometry(0.13, 0.34, 0.085, 16);
  for (const [px, pz] of [[-2.48, -52.5], [2.48, -52.5], [-2.48, -57.5], [2.48, -57.5], [-2.48, -63.2], [2.48, -63.2]]) {
    const bc = new THREE.Mesh(bolCapSnowGeo, snowEdgeMat);
    bc.position.set(px, 0.038, pz);
    const collar = new THREE.Mesh(bolCollarSnowGeo, snowEdgeMat);
    collar.position.set(px, -0.828, pz);
    collar.scale.set(1.12, 1.0, 1.25);
    snowTrimGroup.add(bc, collar);
  }
  snowTrimGroup.visible = false;
  group.add(snowTrimGroup);
  // Outdoor Bronze Ring Sculpture on West North Terrace
  const terPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.86, 0.92, 32), copingMat);
  terPlinth.position.set(-12.5, 0.42, -42.5);
  const terRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.085, 16, 64), new THREE.MeshStandardMaterial({ color: '#9c7742', metalness: 0.88, roughness: 0.28 }));
  terRing.position.set(-12.5, 1.85, -42.5);
  terRing.rotation.y = 0.42;
  group.add(terPlinth, terRing);

  // MONUMENTAL SOUTH FORECOURT PLAZA (x in [-22, 22], z in [25.0, 46.0])
  const southPorch = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.4, 3.2), terraceMat);
  southPorch.position.set(0, -0.205, 26.6);
  southPorch.receiveShadow = true;
  group.add(southPorch);
  for (let st = 0; st < 4; st++) {
    const sy = -0.15 * (st + 1);
    const sz = 28.0 + st * 0.65;
    const sStep = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.16, 0.68), terraceMat);
    sStep.position.set(0, sy + 0.075, sz);
    sStep.receiveShadow = true;
    group.add(sStep);
  }
  const southPlaza = new THREE.Mesh(new THREE.BoxGeometry(44.0, 0.5, 16.0), terraceMat);
  southPlaza.position.set(0, -0.85, 38.4);
  southPlaza.receiveShadow = true;
  group.add(southPlaza);
  // Crisp textured 512x512 multi-tone Alpine meadow grass extending behind plaza (zero blurry olive smear!)
  const lawnCan = document.createElement('canvas');
  lawnCan.width = lawnCan.height = 512;
  const lctx = lawnCan.getContext('2d')!;
  lctx.fillStyle = '#2d3b27'; lctx.fillRect(0, 0, 512, 512);
  for (let k = 0; k < 6500; k++) {
    const gx = hash2D(k, 1, 11.3) * 512;
    const gy = hash2D(k, 2, 27.9) * 512;
    lctx.fillStyle = k % 4 === 0 ? 'rgba(66,86,48,0.48)' : k % 4 === 1 ? 'rgba(24,34,20,0.52)' : k % 4 === 2 ? 'rgba(92,108,62,0.34)' : 'rgba(52,48,36,0.28)';
    lctx.fillRect(gx, gy, 2 + (k % 3), 5 + (k % 6));
  }
  const lawnTex = new THREE.CanvasTexture(lawnCan);
  lawnTex.colorSpace = THREE.SRGBColorSpace;
  lawnTex.wrapS = lawnTex.wrapT = THREE.RepeatWrapping;
  lawnTex.repeat.set(48, 24);
  lawnTex.anisotropy = 8;
  const outerLawn = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 260),
    new THREE.MeshStandardMaterial({ map: lawnTex, roughness: 0.96, metalness: 0.0 }),
  );
  outerLawn.rotation.x = -Math.PI / 2;
  outerLawn.position.set(0, -1.12, 85.0);
  outerLawn.receiveShadow = true;
  group.add(outerLawn);
  // Plaza low stone border curbs
  const plazaCurbSide = new THREE.BoxGeometry(0.45, 0.36, 15.8);
  for (const side of [-1, 1]) {
    const pc = new THREE.Mesh(plazaCurbSide, copingMat);
    pc.position.set(side * 21.8, -0.42, 38.4);
    group.add(pc);
  }
  const plazaCurbSouth = new THREE.Mesh(new THREE.BoxGeometry(44.0, 0.36, 0.45), copingMat);
  plazaCurbSouth.position.set(0, -0.42, 46.2);
  group.add(plazaCurbSouth);
  // Crisp dark coping flanking cheeks separating South Plaza steps & lawn borders cleanly
  const stepCheekGeo = new THREE.BoxGeometry(0.42, 0.72, 3.6);
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(stepCheekGeo, copingMat);
    cheek.position.set(side * 11.4, -0.30, 29.3);
    cheek.receiveShadow = true;
    group.add(cheek);
    // Lawn-edge stone curb framing South Forecourt wings cleanly
    const lCurb = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.24, 0.34), copingMat);
    lCurb.position.set(side * 16.7, -0.92, 30.55);
    group.add(lCurb);
  }

  // Exterior Museum Facade Framing Piers & Real Poly Haven Jura-Limestone Wing Cladding!
  const fTexLoader = new THREE.TextureLoader();
  const facMap = fTexLoader.load(assetUrl('/pbr/travertine_albedo.webp'));
  facMap.wrapS = facMap.wrapT = THREE.RepeatWrapping; facMap.repeat.set(3.5, 1.5); facMap.colorSpace = THREE.SRGBColorSpace; facMap.anisotropy = 8;
  const facNorm = fTexLoader.load(assetUrl('/pbr/travertine_normal.webp'));
  facNorm.wrapS = facNorm.wrapT = THREE.RepeatWrapping; facNorm.repeat.set(3.5, 1.5); facNorm.anisotropy = 8;
  const facadeMat = new THREE.MeshStandardMaterial({ map: facMap, normalMap: facNorm, normalScale: new THREE.Vector2(0.42, 0.42), color: '#dfd5c4', roughness: 0.78, metalness: 0.02 });
  const facadeTrimMat = new THREE.MeshStandardMaterial({ color: '#aba08e', roughness: 0.72, metalness: 0.04 });
  for (const sx of [-11.5, -5.2, 5.2, 11.5]) {
    const fPier = new THREE.Mesh(new THREE.BoxGeometry(1.1, 6.2, 1.1), facadeMat);
    fPier.position.set(sx, 2.8, 26.2);
    fPier.castShadow = true;
    fPier.receiveShadow = true;
    const fCap = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.18, 1.26), facadeTrimMat);
    fCap.position.set(sx, 5.75, 26.2);
    const fBase = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.24, 1.28), copingMat);
    fBase.position.set(sx, -0.04, 26.2);
    group.add(fPier, fCap, fBase);
  }
  const facadeLintel = new THREE.Mesh(new THREE.BoxGeometry(24.8, 1.28, 1.68), facadeMat);
  facadeLintel.position.set(0, 6.1, 26.0);
  const facadeCornice = new THREE.Mesh(new THREE.BoxGeometry(25.4, 0.26, 2.02), facadeTrimMat);
  facadeCornice.position.set(0, 6.82, 26.05);
  group.add(facadeLintel, facadeCornice);

  // Warm Jura-limestone cladding covering ENTIRE West AND East exterior wing facades (ZERO pitch-black slab!)
  for (const [sx, w] of [[-34.0, 40.0], [34.0, 40.0]]) {
    const wingFacade = new THREE.Mesh(new THREE.BoxGeometry(w, 11.8, 0.56), facadeMat);
    wingFacade.position.set(sx, 5.1, 14.34);
    wingFacade.receiveShadow = true;
    wingFacade.castShadow = true;
    const wingCornice = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.34, 0.86), copingMat);
    wingCornice.position.set(sx, 11.06, 14.42);
    const wingPlinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.55, 0.72), copingMat);
    wingPlinth.position.set(sx, -0.25, 14.40);
    group.add(wingFacade, wingCornice, wingPlinth);
  }
  // Architectural Jura-limestone perimeter terrace wall & return walls sealing portico light leaks!
  const perimMat = copingMat;
  for (const side of [-1, 1]) {
    const pWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.35, 22.0), facadeMat);
    pWall.position.set(side * 22.4, -0.18, 37.5);
    const pCap = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.12, 22.2), perimMat);
    pCap.position.set(side * 22.4, 0.54, 37.5);
    group.add(pWall, pCap);
    // Solid return walls closing portico corners behind outer piers (seals upper-left/right vertical light slit!)
    const ret = new THREE.Mesh(new THREE.BoxGeometry(8.2, 6.8, 0.65), facadeMat);
    ret.position.set(side * 14.2, 3.1, 25.35);
    group.add(ret);
  }
  const southWall = new THREE.Mesh(new THREE.BoxGeometry(45.3, 1.15, 0.55), facadeMat);
  southWall.position.set(0, -0.28, 48.2);
  const southCap = new THREE.Mesh(new THREE.BoxGeometry(45.5, 0.12, 0.70), perimMat);
  southCap.position.set(0, 0.34, 48.2);
  group.add(southWall, southCap);

  // Rolling southern & flanking Alpine foothills surrounding South Forecourt Plaza (kills empty grey-green void!)
  const makeHillock = (w: number, d: number, x: number, z: number, hScale: number, seed: number) => {
    const g = new THREE.PlaneGeometry(w, d, 48, 32);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const env = Math.sin(((lx / w) + 0.5) * Math.PI) * Math.sin(((lz / d) + 0.5) * Math.PI);
      const r = ridgedFbm(lx * 0.015, lz * 0.015, seed, 4);
      pos.setY(i, Math.max(-1.6, env * r * hScale - 1.5));
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mountainMat);
    m.position.set(x, 0, z);
    group.add(m);
    return g;
  };
  ridgeGeos.push(
    makeHillock(320, 90, 0, 148, 46, 17.3),
    makeHillock(110, 110, 126, 78, 28, 23.1),
    makeHillock(110, 110, -126, 78, 30, 29.7),
  );

  // Matte weathered architectural patinated zinc-bronze dome shell (high-res 48x96 curve + subtle micro-grain!)
  const domeNorm = facNorm.clone();
  domeNorm.wrapS = domeNorm.wrapT = THREE.RepeatWrapping;
  domeNorm.repeat.set(8, 3);
  domeNorm.needsUpdate = true;
  const extDomeMat = new THREE.MeshPhysicalMaterial({ color: '#4e4d48', normalMap: domeNorm, normalScale: new THREE.Vector2(0.14, 0.14), roughness: 0.66, metalness: 0.44, clearcoat: 0.0, envMapIntensity: 0.56 });
  const extDomePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48;
    const r = THREE.MathUtils.lerp(17.75, 4.75, t * 0.88 + t * t * 0.12);
    const y = 11.45 + Math.sin(t * Math.PI * 0.5) * 8.45;
    extDomePts.push(new THREE.Vector2(r, y));
  }
  const extDome = new THREE.Mesh(new THREE.LatheGeometry(extDomePts, 96), extDomeMat);
  extDome.castShadow = true;
  extDome.receiveShadow = true;
  group.add(extDome);
  const drumParapetPts = [
    new THREE.Vector2(17.3, 11.15),
    new THREE.Vector2(18.02, 11.15),
    new THREE.Vector2(18.02, 11.55),
    new THREE.Vector2(17.78, 11.72),
    new THREE.Vector2(17.3, 11.72),
    new THREE.Vector2(17.3, 11.15),
  ];
  group.add(new THREE.Mesh(new THREE.LatheGeometry(drumParapetPts, 96), copingMat));
  // 16 curved standing-seam bronze ribs hugging exterior Pantheon dome shell smoothly!
  const seamMat = new THREE.MeshStandardMaterial({ color: '#3b372e', roughness: 0.34, metalness: 0.78 });
  for (let m = 0; m < 16; m++) {
    const ang = (m / 16) * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 24; s++) {
      const t = s / 24;
      const r = THREE.MathUtils.lerp(17.82, 4.82, t * 0.88 + t * t * 0.12);
      const y = 11.45 + Math.sin(t * Math.PI * 0.5) * 8.50;
      pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
    }
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.09, 6, false), seamMat));
  }

  // Architectural transparent brushed-bronze serif lettering mounted DIRECTLY onto the Jura-limestone architrave!
  const extCan = document.createElement('canvas');
  extCan.width = 1536;
  extCan.height = 160;
  const ectx = extCan.getContext('2d')!;
  ectx.clearRect(0, 0, 1536, 160);
  ectx.fillStyle = 'rgba(20,16,12,0.42)';
  ectx.font = '600 78px "Cormorant Garamond", Georgia, serif';
  ectx.textAlign = 'center';
  ectx.textBaseline = 'middle';
  ectx.fillText('KUNSTHALLE   TRAPANOTTO', 771, 86);
  ectx.fillStyle = '#241e18';
  ectx.fillText('KUNSTHALLE   TRAPANOTTO', 768, 82);
  const extTex = new THREE.CanvasTexture(extCan);
  extTex.colorSpace = THREE.SRGBColorSpace;
  extTex.anisotropy = 8;
  const extSign = new THREE.Mesh(
    new THREE.PlaneGeometry(11.6, 1.16),
    new THREE.MeshStandardMaterial({ map: extTex, transparent: true, roughness: 0.42, metalness: 0.55, depthWrite: false }),
  );
  extSign.position.set(0, 6.1, 26.86);
  group.add(extSign);

  // Multi-Tier Sculpted Exterior Forecourt Plaza Fountain with chamfered honed-limestone coping (no rubber torus!)
  const fRingPts = [
    new THREE.Vector2(2.90, -0.60),
    new THREE.Vector2(3.52, -0.60),
    new THREE.Vector2(3.52, -0.22),
    new THREE.Vector2(3.40, -0.10),
    new THREE.Vector2(3.00, -0.10),
    new THREE.Vector2(2.90, -0.22),
    new THREE.Vector2(2.90, -0.60),
  ];
  const fRing = new THREE.Mesh(new THREE.LatheGeometry(fRingPts, 64), facadeTrimMat);
  fRing.position.set(0, 0, 38.5);
  fRing.castShadow = true;
  fRing.receiveShadow = true;
  const fWater = new THREE.Mesh(
    new THREE.CircleGeometry(3.18, 48),
    new THREE.MeshPhysicalMaterial({ color: '#173e4d', roughness: 0.08, metalness: 0.14, clearcoat: 0.9, envMapIntensity: 1.6 }),
  );
  fWater.rotation.x = -Math.PI / 2;
  fWater.position.set(0, -0.30, 38.5);
  const fBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.45, 0.34, 32), copingMat);
  fBowl.position.set(0, 0.35, 38.5);
  const fSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.32, 1.55, 24), bronzeRailMat);
  fSpire.position.set(0, 0.15, 38.5);
  const fNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.13, 0.24, 16), new THREE.MeshStandardMaterial({ color: '#9c7742', metalness: 0.88, roughness: 0.3 }));
  fNozzle.position.set(0, 0.96, 38.5);
  const fJet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.032, 0.72, 10),
    new THREE.MeshBasicMaterial({ color: '#ddeef5', transparent: true, opacity: 0.18, depthWrite: false }),
  );
  fJet.position.set(0, 1.40, 38.5);
  const fSpray = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.04, 8, 28),
    new THREE.MeshBasicMaterial({ color: '#e4f0f5', transparent: true, opacity: 0.16, depthWrite: false }),
  );
  fSpray.rotation.x = Math.PI / 2;
  fSpray.position.set(0, 0.54, 38.5);
  group.add(fRing, fWater, fBowl, fSpire, fNozzle, fJet, fSpray);

  // Sleek Swiss-Modern Dark-Bronze Architectural Light Columns flanking South Plaza (clear of fountain sightline!)
  for (const [lx, lz] of [[-12.6, 32.0], [13.8, 32.5], [-17.5, 42.5], [17.5, 42.5]]) {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.20, 0.34), copingMat);
    plinth.position.set(lx, -0.50, lz);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.75, 0.14), bronzeRailMat);
    shaft.position.set(lx, 0.96, lz);
    shaft.castShadow = true;
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.58, 0.18), bollardGlowMat);
    diffuser.position.set(lx, 2.58, lz);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.28), bronzeRailMat);
    cap.position.set(lx, 2.90, lz);
    group.add(plinth, shaft, diffuser, cap);
  }

  // Organic Clustered Alpine Spruces (golden-angle phyllotaxis drooping & crossed needle plumes — ZERO flat accordion discs!)
  const makeSpruceBoughTex = (snowy: boolean) => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 384;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 384);
    const palette = ['#0d1e13', '#142a1b', '#1c3823', '#24452b', '#2e5434'];
    // Central woody branch spine fading out near tip
    ctx.strokeStyle = '#241a12';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(14, 192); ctx.quadraticCurveTo(240, 178, 468, 200); ctx.stroke();
    // Fine radiating feathery conifer needle sprays with organic jagged silhouette
    for (let i = 0; i < 88; i++) {
      const f = i / 87;
      const bx = 22 + f * 442;
      const by = 190 - Math.sin(f * Math.PI) * 14 + (hash2D(i, 2, 13.7) - 0.5) * 18;
      const env = Math.sin(Math.pow(Math.max(0.02, f), 0.72) * Math.PI) * 0.92 + (1 - f) * 0.32;
      for (const side of [-1, 1]) {
        const subLen = (72 + hash2D(i, side + 4, 29.3) * 86) * env;
        const fwd = 26 + hash2D(i, side + 9, 41.1) * 44;
        const tipX = Math.min(502, bx + fwd);
        const tipY = by + side * subLen;
        ctx.strokeStyle = palette[(i + (side > 0 ? 1 : 0)) % palette.length];
        ctx.lineWidth = 4.5 + (1 - f) * 4.5;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tipX, tipY); ctx.stroke();
        // Individual feathery needle tufts fanning outward off every sub-twig
        const tufts = 7;
        for (let k = 1; k <= tufts; k++) {
          const t = k / tufts;
          const nx = bx + (tipX - bx) * t;
          const ny = by + (tipY - by) * t;
          const nLen = (14 + hash2D(i * 5 + k, side + 11, 53.2) * 18) * (0.55 + (1 - t) * 0.55);
          for (const ns of [-1, 1]) {
            ctx.strokeStyle = palette[(i + k + (ns > 0 ? 2 : 0)) % palette.length];
            ctx.lineWidth = 2.6 + (1 - t) * 1.4;
            ctx.beginPath();
            ctx.moveTo(nx, ny);
            ctx.lineTo(nx + nLen * 0.65, ny + ns * nLen * 0.85);
            ctx.stroke();
          }
        }
        if (snowy && side < 0 && f > 0.08 && f < 0.92) {
          for (let k = 2; k <= 6; k += 2) {
            const t = k / 7;
            const nx = bx + (tipX - bx) * t;
            const ny = by + (tipY - by) * t;
            const sr = (9 + hash2D(i + k, 7, 71.5) * 11) * env;
            ctx.fillStyle = `rgba(214,225,238,${0.48 + hash2D(i, k, 83.2) * 0.24})`;
            ctx.beginPath();
            ctx.ellipse(nx + 4, ny - 2, sr * 1.4, sr * 0.72, -0.25 + (hash2D(i, k, 17.9) - 0.5) * 0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const spruceBoughGreenTex = makeSpruceBoughTex(false);
  const spruceBoughSnowTex = makeSpruceBoughTex(true);

  const spruceGeo = (() => {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const pushQuad = (g: THREE.BufferGeometry) => {
      const pAttr = g.attributes.position as THREE.BufferAttribute;
      const uAttr = g.attributes.uv as THREE.BufferAttribute;
      const baseV = pos.length / 3;
      for (let i = 0; i < pAttr.count; i++) {
        pos.push(pAttr.getX(i), pAttr.getY(i), pAttr.getZ(i));
        uv.push(uAttr.getX(i), uAttr.getY(i));
      }
      if (g.index) {
        for (let i = 0; i < g.index.count; i++) idx.push(baseV + g.index.getX(i));
      } else {
        for (let i = 0; i < pAttr.count; i++) idx.push(baseV + i);
      }
      g.dispose();
    };
    const makeBough = (bLen: number, bWid: number, droop: number, roll: number, pitch: number, ang: number, y: number) => {
      const g = new THREE.PlaneGeometry(bLen, bWid, 2, 1);
      g.translate(bLen * 0.40, 0, 0);
      const gp = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < gp.count; k++) {
        const lx = gp.getX(k);
        gp.setZ(k, -Math.pow(Math.max(0, lx) / Math.max(0.1, bLen), 1.35) * droop);
      }
      g.rotateX(-Math.PI / 2 + roll);
      g.rotateZ(-pitch);
      g.rotateY(ang);
      g.translate(0, y, 0);
      pushQuad(g);
    };
    // 68 golden-angle spiral bough clusters tapering smoothly all the way to the apex (ZERO bare-stem lollipop tip!)
    const totalBoughs = 68;
    for (let i = 0; i < totalBoughs; i++) {
      const tf = i / (totalBoughs - 1);
      const y = 0.65 + tf * 8.40;
      const jA = hash2D(i, 1, 14.3);
      const jB = hash2D(i, 2, 27.9);
      const jC = hash2D(i, 3, 51.2);
      const ang = i * 2.399963 + (jA - 0.5) * 0.45;
      const bLen = (2.95 * Math.pow(Math.max(0.02, 1 - tf * 0.94), 1.15)) * (0.86 + jB * 0.28);
      const bWid = Math.max(0.28, bLen * (0.80 + jC * 0.22));
      const pitch = THREE.MathUtils.lerp(0.52, -0.34, tf) + (jA - 0.5) * 0.28;
      const roll = (jB - 0.5) * 0.48;
      const droop = 0.42 * (1 - tf * 0.72) + 0.08;
      makeBough(bLen, bWid, droop, roll, pitch, ang, y);
      if (i % 2 === 0 && tf < 0.92) {
        makeBough(bLen * 0.90, bWid * 0.84, droop * 0.65, 1.05 + (jC - 0.5) * 0.32, pitch * 0.82, ang + 0.14, y - 0.06);
      }
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    merged.setIndex(idx);
    // SpeedTree-style spherical-upward bent crown normals for silky smooth volumetric shading!
    const normArr = new Float32Array(pos.length);
    const nv = new THREE.Vector3();
    for (let i = 0; i < pos.length; i += 3) {
      const px = pos[i];
      const py = pos[i + 1];
      const pz = pos[i + 2];
      nv.set(px * 0.62, Math.max(0.2, (py - 1.0) * 0.35 + 0.55), pz * 0.62).normalize();
      normArr[i] = nv.x;
      normArr[i + 1] = nv.y;
      normArr[i + 2] = nv.z;
    }
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    return merged;
  })();
  const spruceCardGeo = spruceGeo;
  const spruceCardMat = new THREE.MeshStandardMaterial({
    color: '#a8bfa8',
    emissive: '#183020',
    emissiveIntensity: 0.34,
    map: spruceBoughGreenTex,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.08,
    fog: true,
  });

  // Twin dark-stone architectural terrace planters with 3D dwarf alpine pines flanking the vista
  const planterGeo = new THREE.BoxGeometry(2.4, 0.65, 1.4);
  for (const sx of [-10.8, 10.8]) {
    const planter = new THREE.Mesh(planterGeo, copingMat);
    planter.position.set(sx, 0.28, -46.8);
    group.add(planter);
    for (const [ox, sc] of [[-0.52, 0.28], [0.55, 0.22]]) {
      const pt = new THREE.Mesh(spruceCardGeo, spruceCardMat);
      pt.position.set(sx + ox, 0.52, -46.8);
      pt.rotation.y = sx * 0.3 + ox;
      pt.scale.setScalar(sc);
      group.add(pt);
    }
  }

  // Instanced 3D Volumetric Alpine Spruces lining lakeshores + flanking South Forecourt Plaza (380 trees!)
  const lakeSpruceCount = 320;
  const southSpruceCount = 60;
  const spruceCount = lakeSpruceCount + southSpruceCount;
  const spruceInst = new THREE.InstancedMesh(spruceCardGeo, spruceCardMat, spruceCount);
  const spruceTrunkGeo = new THREE.CylinderGeometry(0.11, 0.28, 7.6, 7);
  spruceTrunkGeo.translate(0, 3.8, 0);
  const spruceTrunkInst = new THREE.InstancedMesh(spruceTrunkGeo, pilingMat, spruceCount);
  const spruceCoreGeo = new THREE.ConeGeometry(1.42, 7.2, 9, 4);
  const scPos = spruceCoreGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < scPos.count; i++) {
    const cx = scPos.getX(i);
    const cy = scPos.getY(i);
    const cz = scPos.getZ(i);
    const jr = 0.86 + hash2D(cx * 3.1 + i, cy * 2.7, 63.4) * 0.28;
    scPos.setXYZ(i, cx * jr, cy, cz * jr);
  }
  spruceCoreGeo.computeVertexNormals();
  spruceCoreGeo.translate(0, 4.9, 0);
  const spruceCoreMat = new THREE.MeshStandardMaterial({ color: '#193221', roughness: 0.92, metalness: 0.0, envMapIntensity: 0.06 });
  const spruceCoreInst = new THREE.InstancedMesh(spruceCoreGeo, spruceCoreMat, spruceCount);
  const dummy = new THREE.Object3D();
  const sColor = new THREE.Color();
  for (let i = 0; i < lakeSpruceCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tx = side * (40 + ((i * 17.3) % 148));
    const tz = -105 - ((i * 9.7) % 70);
    const sc = 0.85 + ((i * 0.37) % 1.25);
    const shoreElev = -1.2 + Math.max(0, (Math.abs(tx) - 42) * 0.14);
    dummy.position.set(tx, shoreElev, tz);
    dummy.rotation.set(0, i * 1.13, 0);
    dummy.scale.set(sc * 0.92, sc * (0.98 + (i % 3) * 0.16), sc * 0.92);
    dummy.updateMatrix();
    spruceInst.setMatrixAt(i, dummy.matrix);
    spruceTrunkInst.setMatrixAt(i, dummy.matrix);
    spruceCoreInst.setMatrixAt(i, dummy.matrix);
    const shade = 0.68 + ((i * 0.12) % 0.30);
    sColor.setRGB(shade * 0.80, shade * 0.98, shade * 0.84);
    spruceInst.setColorAt(i, sColor);
  }
  for (let j = 0; j < southSpruceCount; j++) {
    const i = lakeSpruceCount + j;
    const side = j % 2 === 0 ? -1 : 1;
    const tx = side * (25 + ((j * 11.7) % 52));
    const tz = 18 + ((j * 8.3) % 44);
    const sc = 0.72 + ((j * 0.29) % 0.85);
    dummy.position.set(tx, -1.08, tz);
    dummy.rotation.set(0, j * 1.71, 0);
    dummy.scale.set(sc * 0.95, sc * (0.95 + (j % 3) * 0.18), sc * 0.95);
    dummy.updateMatrix();
    spruceInst.setMatrixAt(i, dummy.matrix);
    spruceTrunkInst.setMatrixAt(i, dummy.matrix);
    spruceCoreInst.setMatrixAt(i, dummy.matrix);
    const shade = 0.72 + ((j * 0.11) % 0.26);
    sColor.setRGB(shade * 0.80, shade * 0.98, shade * 0.84);
    spruceInst.setColorAt(i, sColor);
  }
  spruceInst.instanceMatrix.needsUpdate = true;
  spruceTrunkInst.instanceMatrix.needsUpdate = true;
  spruceCoreInst.instanceMatrix.needsUpdate = true;
  if (spruceInst.instanceColor) spruceInst.instanceColor.needsUpdate = true;
  group.add(spruceInst, spruceTrunkInst, spruceCoreInst);

  // 140 fractured Alpine granite shoreline boulders with ridged crags, basalt normal map & dark wet skirts!
  const rawRockGeo = new THREE.IcosahedronGeometry(1.0, 3);
  const rawSrPos = rawRockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rawSrPos.count; i++) {
    const rx = rawSrPos.getX(i);
    const ry = rawSrPos.getY(i);
    const rz = rawSrPos.getZ(i);
    const ridge = 1.0 - Math.abs(noise2D(rx * 2.6 + rz * 1.9, ry * 2.8, 31.7) * 2.0 - 1.0);
    const rn = 0.74 + ridge * 0.36 + (noise2D(rx * 5.2, rz * 5.2 + ry * 3.4, 71.1) - 0.5) * 0.14;
    rawSrPos.setXYZ(i, rx * rn * 1.48, ry * (ry > 0 ? 0.64 : 0.46) * rn, rz * rn * 1.18);
  }
  const rawSrUv = new Float32Array(rawSrPos.count * 2);
  for (let i = 0; i < rawSrPos.count; i++) {
    const vx = rawSrPos.getX(i);
    const vy = rawSrPos.getY(i);
    const vz = rawSrPos.getZ(i);
    const len = Math.max(0.001, Math.hypot(vx, vy, vz));
    rawSrUv[i * 2] = Math.atan2(vz, vx) / (Math.PI * 2) + 0.5;
    rawSrUv[i * 2 + 1] = Math.asin(Math.max(-1, Math.min(1, vy / len))) / Math.PI + 0.5;
  }
  rawRockGeo.setAttribute('uv', new THREE.BufferAttribute(rawSrUv, 2));
  rawRockGeo.deleteAttribute('normal');
  const shoreRockGeo = mergeVertices(rawRockGeo, 1e-4);
  rawRockGeo.dispose();
  shoreRockGeo.computeVertexNormals();
  // Per-vertex height gradient: dark wet granite base (#12171c) -> fractured granite (#464e56) -> frosted ridge (#6a737d)
  const srPos = shoreRockGeo.attributes.position as THREE.BufferAttribute;
  const srColors = new Float32Array(srPos.count * 3);
  const cWet = new THREE.Color('#12171c');
  const cDry = new THREE.Color('#464e56');
  const cCap = new THREE.Color('#6a737d');
  const tmpC = new THREE.Color();
  for (let i = 0; i < srPos.count; i++) {
    const y = srPos.getY(i);
    if (y < 0.0) {
      tmpC.lerpColors(cWet, cDry, smoothstepJS(-0.45, 0.0, y));
    } else {
      tmpC.lerpColors(cDry, cCap, smoothstepJS(0.18, 0.56, y));
    }
    srColors[i * 3] = tmpC.r;
    srColors[i * 3 + 1] = tmpC.g;
    srColors[i * 3 + 2] = tmpC.b;
  }
  shoreRockGeo.setAttribute('color', new THREE.BufferAttribute(srColors, 3));
  const shoreRockNorm = fTexLoader.load(assetUrl('/pbr/basalt_normal.webp'));
  shoreRockNorm.wrapS = shoreRockNorm.wrapT = THREE.RepeatWrapping;
  shoreRockNorm.repeat.set(2.5, 2.5);
  shoreRockNorm.anisotropy = 4;
  const shoreRockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: shoreRockNorm,
    normalScale: new THREE.Vector2(1.9, 1.9),
    roughness: 0.86,
    metalness: 0.03,
    envMapIntensity: 0.22,
  });
  const shoreRockCount = 140;
  const shoreRockInst = new THREE.InstancedMesh(shoreRockGeo, shoreRockMat, shoreRockCount);
  const rColor = new THREE.Color();
  for (let i = 0; i < shoreRockCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tx = side * (36 + ((i * 19.7) % 129));
    const tz = -100 - ((i * 13.1) % 58);
    const sx = 1.4 + hash2D(i, 1, 88.2) * 3.8;
    const sy = 0.8 + hash2D(i, 2, 42.1) * 1.9;
    const sz = 1.2 + hash2D(i, 3, 19.5) * 3.2;
    dummy.position.set(tx, -1.68 + hash2D(i, 4, 71.3) * 0.70, tz);
    dummy.rotation.set(0, hash2D(i, 5, 55.0) * Math.PI * 2, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    shoreRockInst.setMatrixAt(i, dummy.matrix);
    const tint = 0.82 + hash2D(i, 6, 31.4) * 0.34;
    rColor.setRGB(tint, tint, tint * 1.02);
    shoreRockInst.setColorAt(i, rColor);
  }
  shoreRockInst.instanceMatrix.needsUpdate = true;
  if (shoreRockInst.instanceColor) shoreRockInst.instanceColor.needsUpdate = true;
  group.add(shoreRockInst);

  // Delicate translucent Alpine valley mist ribbon hovering softly along the far shoreline
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = 512;
  mistCanvas.height = 128;
  const mctx = mistCanvas.getContext('2d')!;
  const mg = mctx.createLinearGradient(0, 0, 0, 128);
  mg.addColorStop(0.0, 'rgba(220,232,244,0.0)');
  mg.addColorStop(0.45, 'rgba(220,232,244,0.22)');
  mg.addColorStop(0.75, 'rgba(220,232,244,0.16)');
  mg.addColorStop(1.0, 'rgba(220,232,244,0.0)');
  mctx.fillStyle = mg;
  mctx.fillRect(0, 0, 512, 128);
  const mistTex = new THREE.CanvasTexture(mistCanvas);
  const mistGeo = new THREE.PlaneGeometry(560, 26);
  const mistMat = new THREE.MeshBasicMaterial({ map: mistTex, transparent: true, depthWrite: false, opacity: 0.72 });
  const mistRibbon = new THREE.Mesh(mistGeo, mistMat);
  mistRibbon.position.set(0, 9.5, -248);
  mistRibbon.userData.skipGTAO = true;
  group.add(mistRibbon);

  const setMood = (mood: LightingMood) => {
    const p = MOOD_PRESETS[mood];
    const sunDir = new THREE.Vector3(...p.sunDir).normalize();
    const sunColor = new THREE.Color(p.sunColor);
    const skyHorizon = new THREE.Color(p.skyHorizon);
    const skyZenith = new THREE.Color(p.skyZenith);

    skyMat.uniforms.uSunDir.value.copy(sunDir);
    skyMat.uniforms.uSunColor.value.copy(sunColor);
    skyMat.uniforms.uZenith.value.copy(skyZenith);
    skyMat.uniforms.uHorizon.value.copy(skyHorizon);
    skyMat.uniforms.uCloudColor.value.set(p.cloudColor);
    skyMat.uniforms.uCloudShadow.value.set(p.cloudShadow);
    skyMat.uniforms.uNightFactor.value = mood === 'evening' ? 1.0 : 0.0;

    mountainMat.uniforms.uSunDir.value.copy(sunDir);
    mountainMat.uniforms.uSunColor.value.copy(sunColor);
    mountainMat.uniforms.uFogColor.value.set(p.fogColor);
    mountainMat.uniforms.uAmbientColor.value.set(mood === 'evening' ? '#2c4166' : mood === 'golden' ? '#b89488' : '#7391b5');

    lake.update(skyMat.uniforms.uTime.value, sunDir, sunColor, skyHorizon);
    return { sunDir, sunColor, skyHorizon, skyZenith };
  };

  // South Forecourt Plaza dwarf-pine planters flanking the exterior fountain
  for (const sx of [-15.2, 15.2]) {
    const planter = new THREE.Mesh(planterGeo, copingMat);
    planter.position.set(sx, -0.30, 42.5);
    group.add(planter);
    for (const [ox, sc] of [[-0.5, 0.46], [0.5, 0.36]]) {
      const pt = new THREE.Mesh(spruceCardGeo, spruceCardMat);
      pt.position.set(sx + ox, -0.02, 42.5);
      pt.rotation.y = sx * 0.25 + ox;
      pt.scale.setScalar(sc);
      pt.userData.skipGTAO = true;
      group.add(pt);
    }
  }

  // Outdoor Weather Particles (1,600 fine delicate depth-varied snowflakes / fireflies!)
  const weatherCount = 1600;
  const wPos = new Float32Array(weatherCount * 3);
  const wSeed = new Float32Array(weatherCount);
  for (let i = 0; i < weatherCount; i++) {
    const zonePick = i % 3;
    if (zonePick === 0) {
      // North Lake Terrace & Pier
      wPos[i * 3] = ((i * 7.3) % 44) - 22;
      wPos[i * 3 + 1] = ((i * 1.9) % 14) - 0.5;
      wPos[i * 3 + 2] = -38 - ((i * 4.7) % 30);
    } else if (zonePick === 1) {
      // South Forecourt Plaza
      wPos[i * 3] = ((i * 9.1) % 44) - 22;
      wPos[i * 3 + 1] = ((i * 2.1) % 13) - 0.5;
      wPos[i * 3 + 2] = 26 + ((i * 5.3) % 24);
    } else {
      // Helvetia Open-Sky Botanical Courtyard
      wPos[i * 3] = -42 + ((i * 3.7) % 12);
      wPos[i * 3 + 1] = (i * 1.3) % 11;
      wPos[i * 3 + 2] = -13 + ((i * 4.1) % 14);
    }
    wSeed[i] = (i * 0.618) % 1;
  }
  const weatherGeo = new THREE.BufferGeometry();
  weatherGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
  const wDotCan = document.createElement('canvas');
  wDotCan.width = wDotCan.height = 32;
  const wctx = wDotCan.getContext('2d')!;
  const wg = wctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  wg.addColorStop(0, 'rgba(255,255,255,1)');
  wg.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  wg.addColorStop(1, 'rgba(255,255,255,0)');
  wctx.fillStyle = wg;
  wctx.fillRect(0, 0, 32, 32);
  const wDotTex = new THREE.CanvasTexture(wDotCan);
  const weatherMat = new THREE.PointsMaterial({
    color: '#eef4ff',
    map: wDotTex,
    size: 0.22,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const weatherPoints = new THREE.Points(weatherGeo, weatherMat);
  weatherPoints.visible = false;
  weatherPoints.userData.skipGTAO = true;
  group.add(weatherPoints);

  let weatherMode: WeatherMode = 'clear';
  let currentMoodKey: LightingMood = 'morning';

  const applyWeatherVisuals = () => {
    const isSnow = weatherMode === 'snow';
    weatherPoints.visible = isSnow;
    snowTrimGroup.visible = isSnow;
    if (isSnow) {
      pierWoodMat.map = pierSnowTex;
      pierWoodMat.roughnessMap = pierSnowRoughTex;
      pierWoodMat.normalMap = pierSnowNormalTex;
      pierWoodMat.normalScale.set(0.85, 0.85);
      pierWoodMat.needsUpdate = true;
      spruceCardMat.map = spruceBoughSnowTex;
      spruceCardMat.color.set('#c2d2dc');
      spruceCardMat.needsUpdate = true;
      if (currentMoodKey === 'evening') {
        weatherMat.color.set('#ffd675');
        weatherMat.size = 0.22;
        weatherMat.opacity = 0.84;
        weatherMat.blending = THREE.AdditiveBlending;
      } else {
        weatherMat.color.set('#f4f8ff');
        weatherMat.size = 0.095;
        weatherMat.opacity = 0.76;
        weatherMat.blending = THREE.NormalBlending;
      }
      weatherMat.needsUpdate = true;
    } else {
      pierWoodMat.map = pierTex;
      pierWoodMat.roughnessMap = null;
      pierWoodMat.normalMap = null;
      pierWoodMat.needsUpdate = true;
      spruceCardMat.map = spruceBoughGreenTex;
      spruceCardMat.color.set('#a8bfa8');
      spruceCardMat.needsUpdate = true;
    }
  };

  let curSunDir = new THREE.Vector3(...MOOD_PRESETS.morning.sunDir).normalize();
  let curSunCol = new THREE.Color(MOOD_PRESETS.morning.sunColor);
  let curHorizon = new THREE.Color(MOOD_PRESETS.morning.skyHorizon);

  return {
    group,
    lake,
    setMood: (mood) => {
      currentMoodKey = mood;
      const r = setMood(mood);
      curSunDir = r.sunDir;
      curSunCol = r.sunColor;
      curHorizon = r.skyHorizon;
      applyWeatherVisuals();
      return r;
    },
    setWeather: (mode: WeatherMode) => {
      weatherMode = mode;
      applyWeatherVisuals();
    },
    update: (time: number) => {
      skyMat.uniforms.uTime.value = time;
      lake.update(time, curSunDir, curSunCol, curHorizon);
      if (weatherPoints.visible) {
        const attr = weatherGeo.attributes.position as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const night = currentMoodKey === 'evening';
        for (let i = 0; i < weatherCount; i++) {
          const s = wSeed[i];
          if (night) {
            arr[i * 3] += Math.sin(time * 0.9 + s * 20) * 0.008;
            arr[i * 3 + 1] += Math.cos(time * 0.7 + s * 16) * 0.006;
          } else {
            arr[i * 3 + 1] -= 0.025 + s * 0.022;
            arr[i * 3] += Math.sin(time * 0.6 + s * 18) * 0.008;
            if (arr[i * 3 + 1] < -0.9) arr[i * 3 + 1] = 12.5;
          }
        }
        attr.needsUpdate = true;
      }
      fJet.scale.y = 0.92 + Math.sin(time * 12) * 0.1;
    },
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      mountainMat.dispose();
      ridgeGeos.forEach((g) => g.dispose());
      terraceGeo.dispose();
      parapetSideGeo.dispose();
      copingSideGeo.dispose();
      topRailSideGeo.dispose();
      weatherGeo.dispose();
      weatherMat.dispose();
      wDotTex.dispose();
      postGeo.dispose();
      terraceMat.dispose();
      copingMat.dispose();
      bronzeRailMat.dispose();
      planterGeo.dispose();
      spruceBoughGreenTex.dispose();
      spruceBoughSnowTex.dispose();
      pierSnowNormalTex.dispose();
      shoreRockNorm.dispose();
      domeNorm.dispose();
      lawnTex.dispose();
      spruceCardGeo.dispose();
      spruceCardMat.dispose();
      mistTex.dispose();
      mistGeo.dispose();
      mistMat.dispose();
      lake.dispose();
    },
  };
}
