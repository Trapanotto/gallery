import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createAlpineLakeSurface, type AnimatedWaterSurface } from './water.ts';
import { loadPHModel } from './ph-models.ts';
import { assetUrl } from '../assets.ts';
import type { LightingMood, QualityPreset, WeatherMode } from './architecture-spec.ts';
import { TIER_PROFILES } from './device-profile.ts';
import type { InteractiveTarget } from './sanctuary.ts';
import type { SoundEffectKind } from './audio.ts';

export interface EnvironmentSystem {
  group: THREE.Group;
  lake: AnimatedWaterSurface;
  interactables: InteractiveTarget[];
  setCallbacks: (cbs: {
    onSfx?: (k: SoundEffectKind) => void;
    onBoardBoat?: () => void;
    onUseTelescope?: () => void;
  }) => void;
  getBoatTransform: () => { x: number; y: number; z: number; yaw: number; heave: number; roll: number; pitch: number };
  updateBoatControl: (dt: number, fwd: number, turn: number, inBoat: boolean) => void;
  resetBoatToPier: () => void;
  setMood: (mood: LightingMood) => {
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    skyHorizon: THREE.Color;
    skyZenith: THREE.Color;
  };
  setWeather: (mode: WeatherMode) => void;
  setQualityTier: (preset: QualityPreset) => void;
  updateVisibility: (camX: number, camZ: number, camY?: number) => void;
  forceLakeReflectorRefresh: () => void;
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
    sunDir: [0.58, 0.42, -0.70],
    sunColor: '#ffe9c4',
    skyZenith: '#1b4c8e',
    skyHorizon: '#bdd7ed',
    cloudColor: '#f7f9fc',
    cloudShadow: '#7b97b7',
    fogColor: '#bcd3e7',
  },
  golden: {
    sunDir: [-0.64, 0.34, -0.68],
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
  const northPierGroup = new THREE.Group();
  const southOutdoorGroup = new THREE.Group();
  const extDomeGroup = new THREE.Group();
  const moveRange = (fromIdx: number, target: THREE.Group, skipGtao = false) => {
    const moved = group.children.slice(fromIdx);
    for (const ch of moved) target.add(ch);
    target.traverse((o) => {
      o.userData.skipReflector = true;
      if (skipGtao) o.userData.skipGTAO = true;
    });
  };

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

  // 3. Serrated Ridged-Multifractal Swiss Alps Mountain Ranges (4 depth-separated alpine layers!)
  const mountainMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(...MOOD_PRESETS.morning.sunDir).normalize() },
      uSunColor: { value: new THREE.Color(MOOD_PRESETS.morning.sunColor) },
      uFogColor: { value: new THREE.Color(MOOD_PRESETS.morning.fogColor) },
      uAmbientColor: { value: new THREE.Color('#6a86a8') },
      uSnowAmount: { value: 0.0 },
      uAlpenglow: { value: 0.0 },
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
      uniform float uSnowAmount;
      uniform float uAlpenglow;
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
      float mFbm3(vec2 p) {
        float v = 0.0;
        float a = 0.54;
        mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          v += a * mNoise(p);
          p = r * p * 2.07;
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 baseN = normalize(vNormalW);
        // Tilted tectonic bedding strata + sharp vertical cliff fracture striations (Eiger/Matterhorn rock crags!)
        vec2 rockCoord = vec2(vWorldPos.x * 0.072 + vWorldPos.y * 0.028, vWorldPos.y * 0.34 + vWorldPos.z * 0.048);
        float sA = mFbm3(rockCoord);
        float sB = mFbm3(rockCoord + vec2(0.95, 0.0));
        float sC = mFbm3(rockCoord + vec2(0.0, 0.95));
        float cragStreak = mNoise(vec2(vWorldPos.x * 0.28 + sA * 1.8, vWorldPos.y * 0.055));
        float fissure = mNoise(vec2(vWorldPos.x * 0.14 - vWorldPos.y * 0.08, vWorldPos.z * 0.12));
        vec3 microPerturb = vec3((sB - sA) * 1.85 + (cragStreak - 0.5) * 0.45, (sC - sA) * 0.58, (sC - sB) * 1.85);
        vec3 N = normalize(baseN + microPerturb);

        float slope = 1.0 - clamp(N.y, 0.0, 1.0);
        float geomSlope = 1.0 - clamp(baseN.y, 0.0, 1.0);
        float elev = vWorldPos.y;
        float texN = sA;
        float canopyTex = mFbm3(vWorldPos.xz * 0.58) * 0.72 + mNoise(vWorldPos.xz * 1.45) * 0.28;
        // Domain-warped diagonal granite fracture field (ZERO horizontal periodic sine banding!)
        float diagRock = mFbm3(vec2(vWorldPos.x * 0.085 + vWorldPos.y * 0.055 + sA * 1.4, vWorldPos.y * 0.14 - vWorldPos.x * 0.045));
        float strata = smoothstep(0.24, 0.78, diagRock * 0.65 + cragStreak * 0.35);
        float cavityAO = mix(0.68, 1.0, strata * 0.45 + cragStreak * 0.35 + fissure * 0.20);
        float ridgeCavity = mNoise(vWorldPos.xz * 0.042 + normalize(uSunDir.xz) * 0.48) - mNoise(vWorldPos.xz * 0.042);
        float selfShadow = clamp(1.0 - max(0.0, ridgeCavity) * 1.45, 0.38, 1.0);

        // Elevation biomes: wet slate shore -> dark evergreen spruce timberline -> scree/krummholz -> craggy granite & glacier!
        vec3 shore = mix(vec3(0.14, 0.16, 0.16), vec3(0.28, 0.28, 0.26), texN);
        vec3 forest = mix(vec3(0.032, 0.078, 0.050), vec3(0.145, 0.235, 0.140), canopyTex * 0.85 + strata * 0.15);
        vec3 scree = mix(vec3(0.17, 0.18, 0.20), vec3(0.32, 0.33, 0.36), canopyTex);
        // Classic Eiger-Nordwand fractured charcoal-slate Swiss granite with dark vertical fissures
        vec3 rock = mix(vec3(0.075, 0.092, 0.125), vec3(0.35, 0.37, 0.42), texN * 0.52 + strata * 0.30 + cragStreak * 0.18) * cavityAO;
        // Glacial ice-blue shaded snow vs crisp sunlit summit snow
        vec3 snowSun = vec3(0.95, 0.97, 1.0);
        vec3 glacierBlue = vec3(0.46, 0.66, 0.83);

        float shoreMask = smoothstep(-1.5, 2.2, elev);
        float screeMask = smoothstep(14.0, 22.0, elev + (texN - 0.5) * 6.0);
        float rockMask = smoothstep(0.18, 0.44, geomSlope + (elev - 20.0) * 0.015 + (texN - 0.5) * 0.12);

        // Couloir gullies & snow cornices cling to flatter ledges; steep walls expose dark granite!
        float gully = smoothstep(0.32, 0.72, mNoise(vec2(vWorldPos.x * 0.05 + vWorldPos.y * 0.012, vWorldPos.z * 0.05)));
        float ledgeHold = 1.0 - smoothstep(0.44, 0.59, geomSlope);
        float elevSnow = smoothstep(20.0, 34.0, elev + (texN - 0.5) * 14.0 - slope * 18.0 + gully * 12.0);
        float winterHill = uSnowAmount * smoothstep(-1.45, 0.85, elev + (canopyTex - 0.5) * 2.4) * (0.62 + 0.36 * smoothstep(0.28, 0.70, canopyTex)) * (1.0 - smoothstep(0.46, 0.72, geomSlope));
        float totalSnow = clamp(max(elevSnow * ledgeHold, winterHill), 0.0, 1.0);

        vec3 albedo = mix(shore, forest, shoreMask);
        albedo = mix(albedo, scree, screeMask * (1.0 - rockMask * 0.65));
        albedo = mix(albedo, rock, rockMask);

        float diff = max(dot(N, normalize(uSunDir)), 0.0) * selfShadow;
        vec3 snowCol = mix(glacierBlue, snowSun, smoothstep(0.08, 0.58, diff) * 0.85 + 0.15);
        albedo = mix(albedo, snowCol, totalSnow);

        // Cool alpine sky bounce in shadow faces + warm alpenglow on high snow ridges at Golden Hour!
        vec3 shadowTint = uAmbientColor * mix(0.40, 0.68, totalSnow);
        vec3 alpenglowTint = vec3(1.0, 0.52, 0.30) * uAlpenglow * smoothstep(28.0, 72.0, elev) * totalSnow * (0.25 + 0.75 * diff);
        vec3 lit = albedo * (shadowTint + uSunColor * diff * 1.24) + alpenglowTint * 0.38;

        // Height-dependent valley mist pooling softly in the low lake basin while summits stay crisp!
        float dist = length(cameraPosition - vWorldPos);
        float distFog = smoothstep(125.0, 480.0, dist);
        float valleyMist = exp(-max(0.0, elev + 1.0) * 0.052) * smoothstep(65.0, 210.0, dist) * 0.50;
        float fog = clamp(max(distFog * 0.48, valleyMist), 0.0, 0.58);
        lit = mix(lit, uFogColor, fog);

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
    heroPeaks = false,
  ) => {
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const zNorm = 1.0 - Math.abs(z / (depth * 0.5));
      // Domain warp carves natural glacial cirques & sweeping talus aprons
      const wx = x + (noise2D(x * 0.008, z * 0.012, seed + 3.1) - 0.5) * 44.0;
      const wz = z + (noise2D(x * 0.010, z * 0.010, seed + 7.4) - 0.5) * 24.0;
      const baseRidge = ridgedFbm(wx * 0.0085, wz * 0.015, seed, 5);
      const sharpArete = baseRidge / (0.62 + 0.55 * baseRidge);
      const spurDetail = ridgedFbm(wx * 0.024, wz * 0.030, seed + 11.7, 3);
      const cragDetail = ridgedFbm(wx * 0.048, wz * 0.048, seed + 23.1, 3);
      // Iconic broadened Bernese-inspired silhouettes (ZERO needle-pinched spire; jagged faceted granite shoulders!)
      let massifProfile = carveChannel
        ? smoothstepJS(34, 108, Math.abs(x))
        : 0.56 + 0.54 * smoothstepJS(20, 122, Math.abs(x));
      if (heroPeaks) {
        const leftPeak = Math.exp(-Math.pow((x + 92) / 108, 2)) * 0.42;
        const centerDome = Math.exp(-Math.pow((x + 6) / 76, 2)) * 0.32;
        const rightTwin = Math.exp(-Math.pow((x - 108) / 92, 2)) * 0.56;
        massifProfile = Math.max(massifProfile, 0.50 + leftPeak + centerDome + rightTwin);
      }
      const edgeTaper = Math.pow(Math.max(0, zNorm), 0.62);
      const hRaw = (sharpArete * 0.50 + spurDetail * 0.26 + cragDetail * 0.24) * peakScale * edgeTaper * massifProfile;
      const h = hRaw - Math.max(0, hRaw - peakScale * 0.66) * 0.30;
      pos.setY(i, Math.max(-2.6, h - 2.6));
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mountainMat);
    m.position.set(0, 0, zPos);
    group.add(m);
    return geo;
  };

  const ridgeGeos = [
    // 4th soaring distant glacial alpine massif (Eiger/Mönch/Jungfrau horizon crown!)
    ridgeMesh(980, 165, 220, 48, -395, 162, 13.7, false, true),
    // Far high-resolution snow-capped Swiss Alps range
    ridgeMesh(820, 145, 220, 56, -312, 128, 2.1, false, true),
    // Mid craggy granite range flanking the lake
    ridgeMesh(640, 105, 160, 40, -218, 76, 6.4, false, false),
    // Near forested shoreline headlands carving a broad natural bay across the lake
    ridgeMesh(520, 96, 128, 32, -138, 34, 9.2, true, false),
  ];

  // Near exterior stone terrace extending smoothly beyond the Belvedere panoramic window (1024x1024 limestone pavers + normal map!)
  const pCan = document.createElement('canvas');
  pCan.width = pCan.height = 1024;
  const pCtx = pCan.getContext('2d')!;
  const pHgt = new Float32Array(1024 * 1024);
  const tiles = 4;
  const tileSz = 1024 / tiles;
  pCtx.fillStyle = '#4c4740';
  pCtx.fillRect(0, 0, 1024, 1024);
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const hVal = hash2D(tx, ty, 31.4);
      const tone = 0.92 + hVal * 0.14;
      const r = Math.round(142 * tone);
      const g = Math.round(135 * tone);
      const b = Math.round(124 * tone);
      pCtx.fillStyle = `rgb(${r},${g},${b})`;
      pCtx.fillRect(tx * tileSz + 3, ty * tileSz + 3, tileSz - 6, tileSz - 6);
      // Subtle mineral flecks & limestone variation inside each slab
      for (let k = 0; k < 160; k++) {
        const fx = tx * tileSz + 6 + hash2D(tx * 17 + k, ty * 13, 5.1) * (tileSz - 12);
        const fy = ty * tileSz + 6 + hash2D(tx * 11, ty * 23 + k, 8.7) * (tileSz - 12);
        const dark = k % 2 === 0;
        pCtx.fillStyle = dark ? 'rgba(62,56,48,0.09)' : 'rgba(232,226,216,0.10)';
        pCtx.fillRect(fx, fy, 4 + (k % 12), 2 + (k % 6));
      }
      // Crisp inner chamfer highlight
      pCtx.strokeStyle = 'rgba(232,226,216,0.18)';
      pCtx.lineWidth = 1.5;
      pCtx.strokeRect(tx * tileSz + 4, ty * tileSz + 4, tileSz - 8, tileSz - 8);
    }
  }
  const pImgD = pCtx.getImageData(0, 0, 1024, 1024).data;
  for (let i = 0; i < pHgt.length; i++) pHgt[i] = pImgD[i * 4] / 255;
  const pNormCan = document.createElement('canvas');
  pNormCan.width = pNormCan.height = 1024;
  const pNCtx = pNormCan.getContext('2d')!;
  const pNImg = pNCtx.createImageData(1024, 1024);
  const pND = pNImg.data;
  const sampPH = (x: number, y: number) => pHgt[((y + 1024) & 1023) * 1024 + ((x + 1024) & 1023)];
  for (let y = 0; y < 1024; y++) {
    for (let x = 0; x < 1024; x++) {
      const gx = (sampPH(x + 1, y) - sampPH(x - 1, y)) * 4.2;
      const gy = (sampPH(x, y + 1) - sampPH(x, y - 1)) * 4.2;
      const inv = 1 / Math.hypot(gx, gy, 1);
      const idx = (y * 1024 + x) * 4;
      pND[idx] = Math.round((-gx * inv * 0.5 + 0.5) * 255);
      pND[idx + 1] = Math.round((-gy * inv * 0.5 + 0.5) * 255);
      pND[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      pND[idx + 3] = 255;
    }
  }
  pNCtx.putImageData(pNImg, 0, 0);
  const pNormTex = new THREE.CanvasTexture(pNormCan);
  pNormTex.wrapS = pNormTex.wrapT = THREE.RepeatWrapping;
  pNormTex.repeat.set(7.5, 2.5);
  pNormTex.anisotropy = 16;
  const pTex = new THREE.CanvasTexture(pCan);
  pTex.colorSpace = THREE.SRGBColorSpace;
  pTex.wrapS = pTex.wrapT = THREE.RepeatWrapping;
  pTex.repeat.set(7.5, 2.5);
  pTex.anisotropy = 16;
  const terraceMat = new THREE.MeshStandardMaterial({ map: pTex, normalMap: pNormTex, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.84, metalness: 0.02 });
  const copingMat = new THREE.MeshStandardMaterial({ color: '#3b3935', roughness: 0.68, metalness: 0.08 });
  // Grounded dark-bronze rail & architectural kiosk material (lifted charcoal avoids #050505 crush!)
  const bronzeRailMat = new THREE.MeshStandardMaterial({ color: '#2b2d32', metalness: 0.72, roughness: 0.42, envMapIntensity: 0.78 });

  const terraceGeo = new THREE.BoxGeometry(36, 0.8, 12);
  const terrace = new THREE.Mesh(terraceGeo, terraceMat);
  terrace.position.set(0, -0.45, -43.0);
  terrace.receiveShadow = true;
  group.add(terrace);
  const terraceBaseGeo = new THREE.BoxGeometry(36.4, 2.34, 12.4);
  const terraceBase = new THREE.Mesh(terraceBaseGeo, copingMat);
  terraceBase.position.set(0, -1.58, -43.0);
  terraceBase.receiveShadow = true;
  group.add(terraceBase);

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

  // Stone descending steps onto 1024×1024 Weathered Smoked-Larch Wooden Alpine Pier (Holzsteg, z in [-64.0, -50.8], y = -0.85)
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
  const pierWoodMat = new THREE.MeshPhysicalMaterial({ map: pierTex, color: '#eadbc8', roughness: 0.66, metalness: 0.02, clearcoat: 0.14, clearcoatRoughness: 0.45 });
  const pilingMat = new THREE.MeshStandardMaterial({ color: '#24211e', roughness: 0.92, metalness: 0.0 });
  const bollardGlowMat = new THREE.MeshStandardMaterial({ color: '#ffdfaa', emissive: '#ffbc6b', emissiveIntensity: 1.5, roughness: 0.3 });
  const pierMarkStart = group.children.length;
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
    const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 2.2, 12), pilingMat);
    pile.position.set(px, -2.18, pz);
    const wetCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.42, 12), wetCollarMat);
    wetCollar.position.set(px, -1.52, pz);
    const baseCollar = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.05, 0.19), bronzeRailMat);
    baseCollar.position.set(px, -0.825, pz);
    const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.62, 0.10), bronzeRailMat);
    bollard.position.set(px, -0.46, pz);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.11), bollardGlowMat);
    lamp.position.set(px, -0.10, pz);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.045, 0.17), bronzeRailMat);
    cap.position.set(px, 0.0, pz);
    group.add(pile, wetCollar, baseCollar, bollard, lamp, cap);
    if (pz > -60) {
      const bLight = new THREE.PointLight('#ffca82', 6.0, 6.5, 2.0);
      bLight.position.set(px, -0.32, pz);
      group.add(bLight);
    }
  }
  // Textured subtle alpine snow caps on bench, 6 bollards & docked rowboat thwarts (synced to boat!)
  const snowEdgeMat = new THREE.MeshStandardMaterial({ color: '#d4d0ca', roughness: 0.94, metalness: 0.0, envMapIntensity: 0.12 });
  const snowTrimGroup = new THREE.Group();
  const benchSnow = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.011, 0.34), snowEdgeMat);
  benchSnow.position.set(0, -0.376, -62.5);
  snowTrimGroup.add(benchSnow);
  const bolCapSnowGeo = new THREE.BoxGeometry(0.165, 0.032, 0.165);
  for (const [px, pz] of [[-2.48, -52.5], [2.48, -52.5], [-2.48, -57.5], [2.48, -57.5], [-2.48, -63.2], [2.48, -63.2]]) {
    const bc = new THREE.Mesh(bolCapSnowGeo, snowEdgeMat);
    bc.position.set(px, 0.038, pz);
    snowTrimGroup.add(bc);
  }
  snowTrimGroup.visible = false;
  group.add(snowTrimGroup);
  const interactables: InteractiveTarget[] = [];
  let onEnvSfx: ((k: SoundEffectKind) => void) | null = null;
  let onBoardBoat: (() => void) | null = null;
  let onUseTelescope: (() => void) | null = null;
  const fTexLoader = new THREE.TextureLoader();

  // Stream real 2K Photogrammetry Jura-granite stone maps onto South Plaza & North Terrace!
  const loadPlazaMap = (suffix: string, srgb: boolean, cb: (t: THREE.Texture) => void) => {
    fTexLoader.load(assetUrl(`/pbr/concrete_${suffix}.webp`), (tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(9.0, 4.5);
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = 16;
      cb(tex);
    }, undefined, () => {});
  };
  const plazaExtraTex: THREE.Texture[] = [];
  loadPlazaMap('albedo', true, (t) => { plazaExtraTex.push(t); terraceMat.map = t; terraceMat.color.set('#c6bfb3'); terraceMat.needsUpdate = true; });
  loadPlazaMap('normal', false, (t) => { plazaExtraTex.push(t); terraceMat.normalMap = t; terraceMat.normalScale.set(0.58, 0.58); terraceMat.needsUpdate = true; });
  loadPlazaMap('arm', false, (t) => { plazaExtraTex.push(t); terraceMat.roughnessMap = t; terraceMat.roughness = 0.84; terraceMat.needsUpdate = true; });

  // Pier timber wheel-guards, 4 cast-iron mooring cleats + coiled hemp rope rings, bronze Alpine Peak Panorama Plaque & Brass Telescope!
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#7a684c', roughness: 0.94, metalness: 0.0 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#26282c', roughness: 0.48, metalness: 0.78 });
  const wheelGuardGeo = new THREE.BoxGeometry(0.14, 0.10, 13.4);
  for (const sx of [-2.48, 2.48]) {
    const wg = new THREE.Mesh(wheelGuardGeo, fasciaMat);
    wg.position.set(sx, -0.80, -57.3);
    wg.receiveShadow = true;
    group.add(wg);
  }
  const cleatGeos: THREE.BufferGeometry[] = [];
  for (const [cx, cz] of [[-2.32, -55.0], [-2.32, -60.2], [2.32, -55.0], [2.32, -60.2]]) {
    const cBase = new THREE.BoxGeometry(0.14, 0.04, 0.28);
    const cBar = new THREE.BoxGeometry(0.06, 0.06, 0.36);
    cleatGeos.push(cBase, cBar);
    const mB = new THREE.Mesh(cBase, ironMat); mB.position.set(cx, -0.73, cz);
    const mT = new THREE.Mesh(cBar, ironMat); mT.position.set(cx, -0.68, cz);
    group.add(mB, mT);
    // Deck rope coils strictly on west moored cleats (eliminates redundant empty coil on right pier edge!)
    if (cx < 0) {
      const coilX = cx + 0.32;
      for (const rCoil of [0.07, 0.115, 0.16]) {
        const coil = new THREE.TorusGeometry(rCoil, 0.024, 6, 18);
        coil.rotateX(Math.PI / 2);
        cleatGeos.push(coil);
        const cm = new THREE.Mesh(coil, ropeMat);
        cm.position.set(coilX, -0.832, cz);
        cm.userData.skipReflector = true;
        group.add(cm);
      }
    }
  }
  // Thickened curved hemp rope lead visibly connecting deck coil to moored west cleat!
  const coilTailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.00, -0.822, -60.2),
    new THREE.Vector3(-2.14, -0.785, -60.22),
    new THREE.Vector3(-2.26, -0.715, -60.19),
    new THREE.Vector3(-2.32, -0.68, -60.2),
  ]);
  const coilTailGeo = new THREE.TubeGeometry(coilTailCurve, 10, 0.024, 6, false);
  cleatGeos.push(coilTailGeo);
  const coilTail = new THREE.Mesh(coilTailGeo, ropeMat);
  coilTail.userData.skipReflector = true;
  group.add(coilTail);
  // Engraved bronze Alpine Peak Panorama Plaque on pier far end
  const pkCan = document.createElement('canvas');
  pkCan.width = 512; pkCan.height = 128;
  const pkCtx = pkCan.getContext('2d')!;
  pkCtx.fillStyle = '#1b1916'; pkCtx.fillRect(0, 0, 512, 128);
  pkCtx.strokeStyle = '#c4a46a'; pkCtx.lineWidth = 4; pkCtx.strokeRect(6, 6, 500, 116);
  pkCtx.fillStyle = '#c4a46a'; pkCtx.font = '600 18px Inter, Arial, sans-serif'; pkCtx.textAlign = 'center';
  pkCtx.fillText('ALPENPANORAMA · NORD', 256, 40);
  pkCtx.fillStyle = '#f2e8d4'; pkCtx.font = '500 26px "Cormorant Garamond", Georgia, serif';
  pkCtx.fillText('EIGER 3967 M  ·  MÖNCH 4107 M  ·  JUNGFRAU 4158 M', 256, 86, 476);
  const pkTex = new THREE.CanvasTexture(pkCan);
  pkTex.colorSpace = THREE.SRGBColorSpace;
  const pkMat = new THREE.MeshStandardMaterial({ map: pkTex, roughness: 0.42, metalness: 0.45 });
  const pkGeo = new THREE.BoxGeometry(1.18, 0.03, 0.30);
  const pkMesh = new THREE.Mesh(pkGeo, pkMat);
  pkMesh.position.set(0, -0.82, -63.65);
  pkMesh.rotation.x = 0.25;
  group.add(pkMesh);

  // Turned dark-bronze & polished-brass Alpine Panorama Telescope (interactive!)
  const telGroup = new THREE.Group();
  telGroup.position.set(1.92, -0.85, -62.2);
  const telBrassMat = new THREE.MeshStandardMaterial({ color: '#c49d56', metalness: 0.90, roughness: 0.24 });
  const telBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.08, 16), bronzeRailMat);
  telBase.position.y = 0.04;
  const telPole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.068, 1.38, 14), bronzeRailMat);
  telPole.position.y = 0.72;
  const telYoke = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12), telBrassMat);
  telYoke.position.y = 1.44;
  const telTube = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.038, 0.56, 16), telBrassMat);
  telTube.rotation.x = Math.PI * 0.5 - 0.12;
  telTube.position.set(0, 1.54, -0.05);
  const telEye = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.034, 0.08, 12), ironMat);
  telEye.rotation.x = Math.PI * 0.5 - 0.12;
  telEye.position.set(0, 1.505, 0.24);
  telGroup.add(telBase, telPole, telYoke, telTube, telEye);
  telGroup.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
  group.add(telGroup);
  const telHit = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.85, 8), new THREE.MeshBasicMaterial({ visible: false }));
  telHit.position.set(1.92, 0.05, -62.2);
  telHit.userData.skipGTAO = true;
  group.add(telHit);
  interactables.push({
    id: 'pier-telescope',
    mesh: telHit,
    title: 'Panorama-Fernrohr',
    getLabel: () => 'Alpenblick vergrößern',
    maxDist: 5.0,
    onInteract: () => {
      onEnvSfx?.('switch');
      onUseTelescope?.();
    },
  });

  // Moored Hand-Crafted Wooden Swiss Alpine Rowboat gently bobbing off the west pier edge!
  const boatGroup = new THREE.Group();
  const boatBasePos = { x: -3.7, y: -1.46, z: -59.2 };
  const boatBaseYaw = 0.28;
  let boatX = boatBasePos.x;
  let boatZ = boatBasePos.z;
  let boatYaw = boatBaseYaw;
  let boatVel = 0;
  let boatTurnVel = 0;
  let boatUndocked = false;
  let boatOccupied = false;
  let oarPhase = 0;
  let isRowingActive = false;

  // Varnished Swiss larch lapstrake wood-plank canvas texture + subtle normal map for close-up boat craft!
  const bwCan = document.createElement('canvas');
  bwCan.width = bwCan.height = 512;
  const bwCtx = bwCan.getContext('2d')!;
  const bwNormCan = document.createElement('canvas');
  bwNormCan.width = bwNormCan.height = 512;
  const bwnCtx = bwNormCan.getContext('2d')!;
  bwnCtx.fillStyle = 'rgb(128,128,255)'; bwnCtx.fillRect(0, 0, 512, 512);
  const bwStrakes = 10;
  const bwH = 512 / bwStrakes;
  for (let s = 0; s < bwStrakes; s++) {
    const y0 = s * bwH;
    const tone = 0.84 + hash2D(s, 5, 19.3) * 0.28;
    bwCtx.fillStyle = `rgb(${Math.round(112 * tone)},${Math.round(70 * tone)},${Math.round(42 * tone)})`;
    bwCtx.fillRect(0, y0, 512, bwH);
    for (let g = 0; g < 26; g++) {
      const gy = y0 + 2 + hash2D(s, g, 31.1) * (bwH - 4);
      bwCtx.strokeStyle = g % 2 === 0 ? 'rgba(42,24,12,0.28)' : 'rgba(176,126,80,0.18)';
      bwCtx.lineWidth = 1.4 + (g % 2) * 0.9;
      bwCtx.beginPath();
      bwCtx.moveTo(0, gy);
      bwCtx.bezierCurveTo(170, gy + Math.sin(g + s) * 2.5, 340, gy - Math.cos(g + s) * 2.5, 512, gy);
      bwCtx.stroke();
    }
    bwCtx.fillStyle = '#2a180d';
    bwCtx.fillRect(0, y0, 512, 2.5);
    bwnCtx.fillStyle = 'rgb(128,82,235)';
    bwnCtx.fillRect(0, y0, 512, 4);
    bwnCtx.fillStyle = 'rgb(128,162,240)';
    bwnCtx.fillRect(0, y0 + 4, 512, 2);
  }
  const boatWoodTex = new THREE.CanvasTexture(bwCan);
  boatWoodTex.colorSpace = THREE.SRGBColorSpace;
  boatWoodTex.wrapS = boatWoodTex.wrapT = THREE.RepeatWrapping;
  boatWoodTex.repeat.set(3, 1);
  boatWoodTex.anisotropy = 8;
  const boatWoodNorm = new THREE.CanvasTexture(bwNormCan);
  boatWoodNorm.wrapS = boatWoodNorm.wrapT = THREE.RepeatWrapping;
  boatWoodNorm.repeat.set(3, 1);

  boatGroup.position.set(boatX, boatBasePos.y, boatZ);
  boatGroup.rotation.y = boatYaw;
  const boatWoodMat = new THREE.MeshPhysicalMaterial({ map: boatWoodTex, normalMap: boatWoodNorm, normalScale: new THREE.Vector2(0.45, 0.45), color: '#d8be9e', roughness: 0.48, metalness: 0.02, clearcoat: 0.35, clearcoatRoughness: 0.28 });
  const boatTrimMat = new THREE.MeshStandardMaterial({ map: boatWoodTex, color: '#6b472d', roughness: 0.52, metalness: 0.04 });
  const boatThwartMat = new THREE.MeshStandardMaterial({ map: boatWoodTex, color: '#a87d52', emissive: '#22150a', emissiveIntensity: 0.22, roughness: 0.48, metalness: 0.02 });
  const oarAshMat = new THREE.MeshStandardMaterial({ color: '#c49d64', roughness: 0.46, metalness: 0.02 });
  const oarGripMat = new THREE.MeshStandardMaterial({ color: '#3b2213', roughness: 0.72, metalness: 0.04 });
  const hullPts = [
    new THREE.Vector2(0.01, -0.02),
    new THREE.Vector2(0.46, 0.02),
    new THREE.Vector2(0.64, 0.26),
    new THREE.Vector2(0.66, 0.42),
    new THREE.Vector2(0.58, 0.42),
    new THREE.Vector2(0.56, 0.26),
    new THREE.Vector2(0.40, 0.07),
    new THREE.Vector2(0.01, 0.06),
  ];
  const hullGeo = new THREE.LatheGeometry(hullPts, 48);
  hullGeo.scale(1.0, 1.0, 2.75);
  const hullMesh = new THREE.Mesh(hullGeo, boatWoodMat);
  hullMesh.castShadow = true; hullMesh.receiveShadow = true;
  const gunwaleGeo = new THREE.TorusGeometry(0.62, 0.042, 12, 56);
  gunwaleGeo.rotateX(Math.PI / 2);
  gunwaleGeo.scale(1.0, 1.0, 2.75);
  const gunwale = new THREE.Mesh(gunwaleGeo, boatTrimMat);
  gunwale.position.y = 0.42;
  // Sculpted brushed-brass bow stem plate & bow mooring cleat
  const bowPlateGeo = new THREE.BoxGeometry(0.18, 0.055, 0.24);
  const bowPlate = new THREE.Mesh(bowPlateGeo, telBrassMat);
  bowPlate.position.set(0, 0.435, -1.62);
  const bowCleatGeo = new THREE.BoxGeometry(0.16, 0.032, 0.04);
  const bowCleat = new THREE.Mesh(bowCleatGeo, ironMat);
  bowCleat.position.set(0, 0.478, -1.58);
  boatGroup.add(hullMesh, gunwale, bowPlate, bowCleat);
  const boatExtraGeos: THREE.BufferGeometry[] = [bowPlateGeo, bowCleatGeo];
  // 3 bench thwarts & irregular tapered asymmetric snow-drift patches (exposes dark varnished larch corners!)
  const boatSnowGroup = new THREE.Group();
  for (const [ti, bz] of [-0.98, -0.26, 0.95].entries()) {
    const bw = ti === 1 ? 1.14 : 0.88;
    const tg = new THREE.BoxGeometry(bw, 0.045, 0.28);
    boatExtraGeos.push(tg);
    const th = new THREE.Mesh(tg, boatThwartMat);
    th.position.set(0, 0.28, bz);
    boatGroup.add(th);
    if (ti === 0 || ti === 2) {
      const driftShape = new THREE.Shape();
      const dw = bw * (ti === 0 ? 0.24 : 0.20);
      const dd = ti === 0 ? 0.048 : 0.040;
      driftShape.moveTo(-dw * 0.95, -dd * 0.45);
      driftShape.quadraticCurveTo(-dw * 0.25, -dd * 1.05, dw * 0.68, -dd * 0.58);
      driftShape.quadraticCurveTo(dw * 1.02, 0.05, dw * 0.56, dd * 0.78);
      driftShape.quadraticCurveTo(-dw * 0.18, dd * 0.48, -dw * 0.86, dd * 0.62);
      driftShape.closePath();
      const tsGeo = new THREE.ExtrudeGeometry(driftShape, { depth: 0.009, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.012, bevelSegments: 2 });
      tsGeo.rotateX(-Math.PI / 2);
      boatExtraGeos.push(tsGeo);
      const ts = new THREE.Mesh(tsGeo, snowEdgeMat);
      ts.position.set(ti === 0 ? -0.14 : 0.16, 0.303, bz + (ti === 0 ? -0.06 : 0.05));
      ts.rotation.y = ti === 0 ? -0.14 : 0.18;
      boatSnowGroup.add(ts);
    }
  }
  boatSnowGroup.visible = false;
  boatGroup.add(boatSnowGroup);
  // Slatted varnished Swiss larch duckboard floorboards over 3 transverse oak ribs (kills flat T-board!)
  const slatGeo = new THREE.BoxGeometry(0.095, 0.020, 2.15);
  const ribGeo = new THREE.BoxGeometry(0.68, 0.032, 0.075);
  boatExtraGeos.push(slatGeo, ribGeo);
  for (const rz of [-0.75, 0.0, 0.75]) {
    const rib = new THREE.Mesh(ribGeo, boatTrimMat);
    rib.position.set(0, 0.074, rz);
    boatGroup.add(rib);
  }
  for (const sx of [-0.25, -0.125, 0.0, 0.125, 0.25]) {
    const slat = new THREE.Mesh(slatGeo, boatThwartMat);
    slat.position.set(sx, 0.100, 0);
    boatGroup.add(slat);
  }
  // Twin honey-ash wooden oars with sculpted tapered bevel blades & leather grips in U-shaped brass oarlocks!
  const oarShaftGeo = new THREE.CylinderGeometry(0.023, 0.020, 1.66, 10);
  oarShaftGeo.rotateX(Math.PI * 0.5);
  const oarGripGeo = new THREE.CylinderGeometry(0.027, 0.026, 0.26, 10);
  oarGripGeo.rotateX(Math.PI * 0.5);
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.024, 0);
  bladeShape.bezierCurveTo(-0.028, 0.16, -0.082, 0.34, -0.080, 0.56);
  bladeShape.quadraticCurveTo(0, 0.64, 0.080, 0.56);
  bladeShape.bezierCurveTo(0.082, 0.34, 0.028, 0.16, 0.024, 0);
  bladeShape.closePath();
  const oarBladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.006, bevelSegments: 2 });
  oarBladeGeo.rotateX(-Math.PI / 2);
  oarBladeGeo.translate(0, -0.006, 0);
  const oarLockGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.115, 10);
  const oarHornGeo = new THREE.TorusGeometry(0.042, 0.010, 6, 12, Math.PI);
  const oarPommelGeo = new THREE.SphereGeometry(0.0275, 12, 8);
  const oarFerruleGeo = new THREE.CylinderGeometry(0.0285, 0.0285, 0.026, 12);
  oarFerruleGeo.rotateX(Math.PI * 0.5);
  boatExtraGeos.push(oarShaftGeo, oarGripGeo, oarBladeGeo, oarLockGeo, oarHornGeo, oarPommelGeo, oarFerruleGeo);
  const leftOarPivot = new THREE.Group();
  const rightOarPivot = new THREE.Group();
  const buildOarSide = (side: -1 | 1, pivot: THREE.Group) => {
    const lock = new THREE.Mesh(oarLockGeo, telBrassMat);
    lock.position.set(side * 0.56, 0.48, 0.04);
    const horn = new THREE.Mesh(oarHornGeo, telBrassMat);
    horn.position.set(side * 0.56, 0.535, 0.04);
    horn.rotation.z = Math.PI;
    boatGroup.add(lock, horn);
    pivot.position.set(side * 0.56, 0.535, 0.04);
    const oar = new THREE.Mesh(oarShaftGeo, oarAshMat);
    oar.position.set(0, 0.012, -0.68);
    oar.castShadow = true;
    const grip = new THREE.Mesh(oarGripGeo, oarGripMat);
    grip.position.set(0, 0.012, 0.20);
    grip.castShadow = true;
    const pommel = new THREE.Mesh(oarPommelGeo, oarGripMat);
    pommel.position.set(0, 0.012, 0.33);
    pommel.castShadow = true;
    const ferrule = new THREE.Mesh(oarFerruleGeo, telBrassMat);
    ferrule.position.set(0, 0.012, 0.075);
    const blade = new THREE.Mesh(oarBladeGeo, oarAshMat);
    blade.position.set(0, 0.012, -0.96);
    blade.castShadow = true;
    pivot.add(oar, grip, pommel, ferrule, blade);
    // Resting cleanly outboard along gunwale (positive Y rotates local -Z blade toward -X left/outboard!)
    pivot.rotation.set(0.04, -side * 0.12, 0);
    boatGroup.add(pivot);
  };
  buildOarSide(-1, leftOarPivot);
  buildOarSide(1, rightOarPivot);
  group.add(boatGroup);

  // Subtle stern wake ripple ring trailing behind moving rowboat
  const boatWakeGeo = new THREE.RingGeometry(0.35, 0.85, 28);
  boatWakeGeo.rotateX(-Math.PI / 2);
  const boatWakeMat = new THREE.MeshBasicMaterial({ color: '#d8ecf4', transparent: true, opacity: 0.0, depthWrite: false });
  const boatWakeMesh = new THREE.Mesh(boatWakeGeo, boatWakeMat);
  boatWakeMesh.position.set(boatX, -1.56, boatZ + 1.5);
  boatWakeMesh.visible = false;
  boatWakeMesh.userData.skipGTAO = true;
  // Tag boat wake, mist ribbons & weather particles skipLakeReflector so lake mirror stays crisp!
  boatWakeMesh.userData.skipLakeReflector = true;
  group.add(boatWakeMesh);

  // Pre-allocated zero-GC dynamic catenary hemp mooring rope (10 instanced cylinder segments)
  const MOOR_SEGS = 10;
  const moorSegGeo = new THREE.CylinderGeometry(0.022, 0.022, 1.0, 6);
  const moorInst = new THREE.InstancedMesh(moorSegGeo, ropeMat, MOOR_SEGS);
  moorInst.userData.skipGTAO = true;
  moorInst.userData.skipReflector = true;
  group.add(moorInst);
  const moorCleatPos = new THREE.Vector3(-2.32, -0.68, -60.2);
  const moorBowLocal = new THREE.Vector3(0, 0.42, -1.62);
  const moorBowWorld = new THREE.Vector3();
  const moorTmpA = new THREE.Vector3();
  const moorTmpB = new THREE.Vector3();
  const moorMid = new THREE.Vector3();
  const moorDir = new THREE.Vector3();
  const moorUp = new THREE.Vector3(0, 1, 0);
  const moorQuat = new THREE.Quaternion();
  const moorScale = new THREE.Vector3();
  const moorMat4 = new THREE.Matrix4();
  const updateMooringRope = (heave: number, roll: number, pitch: number) => {
    moorInst.visible = !boatUndocked;
    if (boatUndocked) return;
    moorBowWorld.copy(moorBowLocal);
    moorBowWorld.applyEuler(new THREE.Euler(pitch, boatYaw, roll));
    moorBowWorld.x += boatX;
    moorBowWorld.y += boatBasePos.y + heave;
    moorBowWorld.z += boatZ;
    for (let i = 0; i < MOOR_SEGS; i++) {
      const t0 = i / MOOR_SEGS;
      const t1 = (i + 1) / MOOR_SEGS;
      const sag0 = Math.sin(t0 * Math.PI) * 0.28;
      const sag1 = Math.sin(t1 * Math.PI) * 0.28;
      moorTmpA.lerpVectors(moorCleatPos, moorBowWorld, t0);
      moorTmpA.y -= sag0;
      moorTmpB.lerpVectors(moorCleatPos, moorBowWorld, t1);
      moorTmpB.y -= sag1;
      moorMid.addVectors(moorTmpA, moorTmpB).multiplyScalar(0.5);
      moorDir.subVectors(moorTmpB, moorTmpA);
      const len = Math.max(0.01, moorDir.length());
      moorDir.divideScalar(len);
      moorQuat.setFromUnitVectors(moorUp, moorDir);
      moorScale.set(1, len + 0.012, 1);
      moorMat4.compose(moorMid, moorQuat, moorScale);
      moorInst.setMatrixAt(i, moorMat4);
    }
    moorInst.instanceMatrix.needsUpdate = true;
  };
  updateMooringRope(0, 0, 0);

  const boatHit = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 3.6), new THREE.MeshBasicMaterial({ visible: false }));
  boatHit.position.set(boatBasePos.x, boatBasePos.y + 0.35, boatBasePos.z);
  boatHit.rotation.y = boatBaseYaw;
  boatHit.userData.skipGTAO = true;
  group.add(boatHit);
  interactables.push({
    id: 'lake-rowboat',
    mesh: boatHit,
    title: 'Holz-Ruderboot',
    getLabel: () => 'Ins Boot steigen',
    maxDist: 6.5,
    onInteract: () => {
      onEnvSfx?.('oar');
      onBoardBoat?.();
    },
  });

  // Outdoor Bronze Ring Sculpture on West North Terrace
  moveRange(pierMarkStart, northPierGroup);
  const terPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.86, 0.92, 32), copingMat);
  terPlinth.position.set(-12.5, 0.42, -42.5);
  const terRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.085, 16, 64), new THREE.MeshStandardMaterial({ color: '#9c7742', metalness: 0.88, roughness: 0.28 }));
  terRing.position.set(-12.5, 1.85, -42.5);
  terRing.rotation.y = 0.42;
  group.add(terPlinth, terRing);

  // MONUMENTAL SOUTH FORECOURT PLAZA (x in [-22, 22], z in [25.0, 46.0])
  const southMarkA = group.children.length;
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
  // Rich multi-tone 1024×1024 Alpine meadow grass with dry straw flecks & subtle micro-bump normal map
  const lawnCan = document.createElement('canvas');
  lawnCan.width = lawnCan.height = 1024;
  const lctx = lawnCan.getContext('2d')!;
  lctx.fillStyle = '#283622'; lctx.fillRect(0, 0, 1024, 1024);
  for (let k = 0; k < 24000; k++) {
    const gx = hash2D(k, 1, 11.3) * 1024;
    const gy = hash2D(k, 2, 27.9) * 1024;
    const m = k % 5;
    lctx.fillStyle = m === 0 ? 'rgba(68,92,48,0.52)' : m === 1 ? 'rgba(22,32,18,0.56)' : m === 2 ? 'rgba(98,118,62,0.38)' : m === 3 ? 'rgba(132,118,74,0.28)' : 'rgba(48,54,32,0.36)';
    lctx.fillRect(gx, gy, 2 + (k % 3), 6 + (k % 8));
  }
  const lawnImg = lctx.getImageData(0, 0, 1024, 1024).data;
  const lawnNormCan = document.createElement('canvas');
  lawnNormCan.width = lawnNormCan.height = 512;
  const lnCtx = lawnNormCan.getContext('2d')!;
  const lnImg = lnCtx.createImageData(512, 512);
  const lnD = lnImg.data;
  const sampLG = (x: number, y: number) => lawnImg[(((y & 511) * 2) * 1024 + ((x & 511) * 2)) * 4 + 1] / 255;
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const gx = (sampLG(x + 1, y) - sampLG(x - 1, y)) * 2.6;
      const gy = (sampLG(x, y + 1) - sampLG(x, y - 1)) * 2.6;
      const inv = 1 / Math.hypot(gx, gy, 1);
      const idx = (y * 512 + x) * 4;
      lnD[idx] = Math.round((-gx * inv * 0.5 + 0.5) * 255);
      lnD[idx + 1] = Math.round((-gy * inv * 0.5 + 0.5) * 255);
      lnD[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      lnD[idx + 3] = 255;
    }
  }
  lnCtx.putImageData(lnImg, 0, 0);
  const lawnNormTex = new THREE.CanvasTexture(lawnNormCan);
  lawnNormTex.wrapS = lawnNormTex.wrapT = THREE.RepeatWrapping;
  lawnNormTex.repeat.set(48, 24);
  const lawnTex = new THREE.CanvasTexture(lawnCan);
  lawnTex.colorSpace = THREE.SRGBColorSpace;
  lawnTex.wrapS = lawnTex.wrapT = THREE.RepeatWrapping;
  lawnTex.repeat.set(48, 24);
  lawnTex.anisotropy = 16;
  const outerLawn = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 260),
    new THREE.MeshStandardMaterial({ map: lawnTex, normalMap: lawnNormTex, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.94, metalness: 0.0 }),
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
  const facMap = fTexLoader.load(assetUrl('/pbr/travertine_albedo.webp'));
  facMap.wrapS = facMap.wrapT = THREE.RepeatWrapping; facMap.repeat.set(3.5, 1.5); facMap.colorSpace = THREE.SRGBColorSpace; facMap.anisotropy = 16;
  const facNorm = fTexLoader.load(assetUrl('/pbr/travertine_normal.webp'));
  facNorm.wrapS = facNorm.wrapT = THREE.RepeatWrapping; facNorm.repeat.set(3.5, 1.5); facNorm.anisotropy = 16;
  // Dark-granite ceremonial walkway border inlay + recessed linear slotted bronze stair drainage channel!
  const plazaInlayMat = new THREE.MeshStandardMaterial({ color: '#383a3e', roughness: 0.72, metalness: 0.06 });
  for (const sx of [-4.2, 4.2]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.014, 15.6), plazaInlayMat);
    strip.position.set(sx, -0.594, 38.4);
    strip.receiveShadow = true;
    group.add(strip);
  }
  const stairDrainGeo = new THREE.BoxGeometry(22.0, 0.016, 0.24);
  const stairDrain = new THREE.Mesh(stairDrainGeo, bronzeRailMat);
  stairDrain.position.set(0, -0.593, 30.85);
  stairDrain.receiveShadow = true;
  group.add(stairDrain);
  const extSconceGlowMat = new THREE.MeshStandardMaterial({ color: '#ffdfaa', emissive: '#ffbd68', emissiveIntensity: 0.75, roughness: 0.3 });
  let extLampsOn = true;
  const facadeMat = new THREE.MeshStandardMaterial({ map: facMap, normalMap: facNorm, normalScale: new THREE.Vector2(0.68, 0.68), color: '#dfd5c4', roughness: 0.78, metalness: 0.02 });
  const facadeTrimMat = new THREE.MeshStandardMaterial({ map: facMap, normalMap: facNorm, normalScale: new THREE.Vector2(0.50, 0.50), color: '#b6aa96', roughness: 0.80, metalness: 0.02 });
  const fluteGrooveMat = new THREE.MeshStandardMaterial({ color: '#635a4d', roughness: 0.92, metalness: 0.0, envMapIntensity: 0.14 });
  for (const sx of [-11.5, -5.2, 5.2, 11.5]) {
    const fPier = new THREE.Mesh(new THREE.BoxGeometry(1.1, 6.2, 1.1), facadeMat);
    fPier.position.set(sx, 2.8, 26.2);
    fPier.castShadow = true;
    fPier.receiveShadow = true;
    // Recessed fluted relief grooves framing South Portico piers
    for (const fx of [-0.30, 0.0, 0.30]) {
      const flute = new THREE.Mesh(new THREE.BoxGeometry(0.075, 4.9, 0.008), fluteGrooveMat);
      flute.position.set(sx + fx, 2.8, 26.754);
      flute.receiveShadow = true;
      group.add(flute);
    }
    const fCap = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.18, 1.26), facadeTrimMat);
    fCap.position.set(sx, 5.75, 26.2);
    fCap.castShadow = true;
    fCap.receiveShadow = true;
    const fBase = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.24, 1.28), copingMat);
    fBase.position.set(sx, -0.04, 26.2);
    fBase.receiveShadow = true;
    // Warm architectural brass exterior wall sconce mounted on each South Portico pier
    const scBox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.14), bronzeRailMat);
    scBox.position.set(sx, 2.85, 26.80);
    const scLens = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.26, 0.06), extSconceGlowMat);
    scLens.position.set(sx, 2.85, 26.85);
    group.add(fPier, fCap, fBase, scBox, scLens);
  }
  // Engraved brushed-bronze welcome plaque mounted beside the main portal
  const welCan = document.createElement('canvas');
  welCan.width = 256; welCan.height = 160;
  const wCtx = welCan.getContext('2d')!;
  wCtx.fillStyle = '#23201b'; wCtx.fillRect(0, 0, 256, 160);
  wCtx.strokeStyle = '#c4a46a'; wCtx.lineWidth = 4; wCtx.strokeRect(8, 8, 240, 144);
  wCtx.fillStyle = '#c4a46a'; wCtx.font = '600 18px Inter, Arial, sans-serif'; wCtx.textAlign = 'center';
  wCtx.fillText('EINGANG · ENTRY', 128, 52);
  wCtx.fillStyle = '#f2e8d4'; wCtx.font = '600 28px Georgia, serif';
  wCtx.fillText('TRAPANOTTO', 128, 96);
  wCtx.fillStyle = '#b6a88c'; wCtx.font = '14px Inter, Arial, sans-serif';
  wCtx.fillText('10:00 — 20:00', 128, 128);
  const welTex = new THREE.CanvasTexture(welCan);
  welTex.colorSpace = THREE.SRGBColorSpace;
  const welPlaque = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.42), new THREE.MeshStandardMaterial({ map: welTex, roughness: 0.45, metalness: 0.35 }));
  welPlaque.position.set(-3.35, 1.65, 25.62);
  group.add(welPlaque);
  const facadeLintel = new THREE.Mesh(new THREE.BoxGeometry(24.8, 1.28, 1.68), facadeMat);
  facadeLintel.position.set(0, 6.1, 26.0);
  facadeLintel.castShadow = true;
  facadeLintel.receiveShadow = true;
  const facadeCornice = new THREE.Mesh(new THREE.BoxGeometry(25.4, 0.26, 2.02), facadeTrimMat);
  facadeCornice.position.set(0, 6.82, 26.05);
  facadeCornice.castShadow = true;
  facadeCornice.receiveShadow = true;
  group.add(facadeLintel, facadeCornice);

  // Warm Jura-limestone cladding covering ENTIRE West AND East exterior wing facades + carved horizontal belt-course string moldings!
  for (const [sx, w] of [[-34.0, 40.0], [34.0, 40.0]]) {
    const wingFacade = new THREE.Mesh(new THREE.BoxGeometry(w, 11.8, 0.56), facadeMat);
    wingFacade.position.set(sx, 5.1, 14.34);
    wingFacade.receiveShadow = true;
    wingFacade.castShadow = true;
    const wingCornice = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.34, 0.86), copingMat);
    wingCornice.position.set(sx, 11.06, 14.42);
    wingCornice.castShadow = true;
    wingCornice.receiveShadow = true;
    const wingPlinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.55, 0.72), copingMat);
    wingPlinth.position.set(sx, -0.25, 14.40);
    wingPlinth.receiveShadow = true;
    for (const by of [3.8, 7.4]) {
      const belt = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.16, 0.68), facadeTrimMat);
      belt.position.set(sx, by, 14.40);
      belt.castShadow = true;
      belt.receiveShadow = true;
      group.add(belt);
    }
    group.add(wingFacade, wingCornice, wingPlinth);
  }
  // Subtle scattered pebbles/needles along South Plaza stone curb borders
  const curbDebrisGeo = new THREE.PlaneGeometry(0.10, 0.06);
  curbDebrisGeo.rotateX(-Math.PI / 2);
  const curbDebrisMat = new THREE.MeshLambertMaterial({ color: '#4c493e', side: THREE.DoubleSide });
  const curbDebrisInst = new THREE.InstancedMesh(curbDebrisGeo, curbDebrisMat, 64);
  const cdDummy = new THREE.Object3D();
  for (let i = 0; i < 64; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    cdDummy.position.set(side * (20.9 + hash2D(i, 1, 19.3) * 0.65), -0.592, 31.2 + (i / 64) * 14.4);
    cdDummy.rotation.set(0, hash2D(i, 2, 47.1) * Math.PI * 2, 0);
    cdDummy.scale.setScalar(0.7 + hash2D(i, 3, 83.2) * 0.9);
    cdDummy.updateMatrix();
    curbDebrisInst.setMatrixAt(i, cdDummy.matrix);
  }
  curbDebrisInst.instanceMatrix.needsUpdate = true;
  group.add(curbDebrisInst);
  // Architectural Jura-limestone perimeter terrace wall & return walls sealing portico light leaks!
  const perimMat = copingMat;
  for (const side of [-1, 1]) {
    const pWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.35, 22.0), facadeMat);
    pWall.position.set(side * 22.4, -0.18, 37.5);
    const pCap = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.12, 22.2), perimMat);
    pCap.position.set(side * 22.4, 0.54, 37.5);
    group.add(pWall, pCap);
    // Solid return walls closing portico corners behind outer piers (seals upper-left/right vertical light slit!)
    const ret = new THREE.Mesh(new THREE.BoxGeometry(9.6, 7.6, 0.80), facadeMat);
    ret.position.set(side * 13.8, 3.1, 25.25);
    ret.castShadow = true;
    ret.receiveShadow = true;
    group.add(ret);
  }
  const southWall = new THREE.Mesh(new THREE.BoxGeometry(45.3, 1.15, 0.55), facadeMat);
  southWall.position.set(0, -0.28, 48.2);
  const southCap = new THREE.Mesh(new THREE.BoxGeometry(45.5, 0.12, 0.70), perimMat);
  southCap.position.set(0, 0.34, 48.2);
  group.add(southWall, southCap);

  // Rolling southern & flanking Alpine foothills surrounding South Forecourt Plaza (kills empty grey-green void!)
  moveRange(southMarkA, southOutdoorGroup);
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
  const domeMarkStart = group.children.length;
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
  const seamMat = new THREE.MeshStandardMaterial({ color: '#3b372e', roughness: 0.34, metalness: 0.78 });
  // 4 horizontal riveted zinc lap-seam rings hugging exterior dome + sculpted oculus lantern crown!
  for (const rt of [0.22, 0.44, 0.66, 0.86]) {
    const rr = THREE.MathUtils.lerp(17.78, 4.78, rt * 0.88 + rt * rt * 0.12);
    const ry = 11.45 + Math.sin(rt * Math.PI * 0.5) * 8.48;
    const hRing = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.032, 6, 72).rotateX(Math.PI / 2), seamMat);
    hRing.position.y = ry;
    group.add(hRing);
  }
  const lanternCrown = new THREE.Mesh(new THREE.CylinderGeometry(4.85, 5.10, 0.52, 48, 1, true), seamMat);
  lanternCrown.position.y = 19.92;
  const lanternCap = new THREE.Mesh(new THREE.TorusGeometry(4.85, 0.14, 10, 48).rotateX(Math.PI / 2), bronzeRailMat);
  lanternCap.position.y = 20.16;
  group.add(lanternCrown, lanternCap);
  // 16 curved standing-seam bronze ribs hugging exterior Pantheon dome shell smoothly!
  for (let m = 0; m < 16; m++) {
    const ang = (m / 16) * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 24; s++) {
      const t = s / 24;
      const r = THREE.MathUtils.lerp(17.82, 4.82, t * 0.88 + t * t * 0.12);
      const y = 11.45 + Math.sin(t * Math.PI * 0.5) * 8.50;
      pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
    }
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.065, 6, false), seamMat));
  }

  // Architectural transparent brushed-bronze serif lettering mounted DIRECTLY onto the Jura-limestone architrave!
  moveRange(domeMarkStart, extDomeGroup, true);
  const southMarkB = group.children.length;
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

  // Multi-Tier Sculpted Exterior Forecourt Plaza Fountain with crisp stepped carved stone coping + 2K Jura limestone!
  const fRingPts = [
    new THREE.Vector2(2.88, -0.60),
    new THREE.Vector2(3.58, -0.60),
    new THREE.Vector2(3.58, -0.44),
    new THREE.Vector2(3.48, -0.42),
    new THREE.Vector2(3.48, -0.18),
    new THREE.Vector2(3.40, -0.10),
    new THREE.Vector2(2.98, -0.10),
    new THREE.Vector2(2.90, -0.18),
    new THREE.Vector2(2.88, -0.60),
  ];
  const fRingMat = new THREE.MeshStandardMaterial({
    map: facMap,
    normalMap: facNorm,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: '#c4baaa',
    roughness: 0.74,
    metalness: 0.02,
  });
  const fRing = new THREE.Mesh(new THREE.LatheGeometry(fRingPts, 96), fRingMat);
  fRing.position.set(0, 0, 38.5);
  fRing.castShadow = true;
  fRing.receiveShadow = true;
  // Recessed radial slotted dark-bronze overflow drain grate around South Plaza fountain base!
  const fGrateCan = document.createElement('canvas');
  fGrateCan.width = 256; fGrateCan.height = 64;
  const fgCtx = fGrateCan.getContext('2d')!;
  fgCtx.fillStyle = '#12100f'; fgCtx.fillRect(0, 0, 256, 64);
  fgCtx.fillStyle = '#4e4333';
  fgCtx.fillRect(0, 0, 256, 8);
  fgCtx.fillRect(0, 56, 256, 8);
  for (let gx = 0; gx < 256; gx += 16) fgCtx.fillRect(gx, 8, 6, 48);
  const fGrateTex = new THREE.CanvasTexture(fGrateCan);
  fGrateTex.wrapS = fGrateTex.wrapT = THREE.RepeatWrapping;
  fGrateTex.repeat.set(28, 1);
  fGrateTex.anisotropy = 8;
  fGrateTex.colorSpace = THREE.SRGBColorSpace;
  const fDrainRingGeo = new THREE.RingGeometry(3.58, 3.84, 72);
  fDrainRingGeo.rotateX(-Math.PI / 2);
  const fDrainRingMat = new THREE.MeshStandardMaterial({ map: fGrateTex, metalness: 0.58, roughness: 0.52, envMapIntensity: 0.32 });
  const fDrainRing = new THREE.Mesh(fDrainRingGeo, fDrainRingMat);
  fDrainRing.position.set(0, -0.594, 38.5);
  group.add(fDrainRing);
  // Procedural 256×256 organic ripple normal map (radial FBM wave interference + decay toward rim — NO bull's-eye!)
  const fNormCan = document.createElement('canvas');
  fNormCan.width = fNormCan.height = 256;
  const fNormCtx = fNormCan.getContext('2d')!;
  const fNormImg = fNormCtx.createImageData(256, 256);
  const fHeight = new Float32Array(256 * 256);
  for (let py = 0; py < 256; py++) {
    for (let px = 0; px < 256; px++) {
      const dx = (px / 255) * 2 - 1;
      const dy = (py / 255) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      const nW = noise2D(dx * 5.2 + 4.0, dy * 5.2 + 4.0, 29.7);
      const rWarp = r + (nW - 0.5) * 0.095;
      const atten = Math.max(0, 1 - smoothstepJS(0.32, 0.96, r) * 0.85);
      fHeight[py * 256 + px] = (Math.sin(rWarp * 36) * 0.34 + Math.sin(rWarp * 19 + a * 3 + nW * 3.0) * 0.24 + (nW - 0.5) * 0.42 + Math.sin(r * 62 - a * 5) * 0.10) * atten;
    }
  }
  const fnd = fNormImg.data;
  const sampleFH = (x: number, y: number) => fHeight[Math.max(0, Math.min(255, y)) * 256 + Math.max(0, Math.min(255, x))];
  for (let py = 0; py < 256; py++) {
    for (let px = 0; px < 256; px++) {
      const gx = (sampleFH(px + 1, py) - sampleFH(px - 1, py)) * 2.4;
      const gy = (sampleFH(px, py + 1) - sampleFH(px, py - 1)) * 2.4;
      const inv = 1 / Math.hypot(gx, gy, 1);
      const idx = (py * 256 + px) * 4;
      fnd[idx] = Math.round((-gx * inv * 0.5 + 0.5) * 255);
      fnd[idx + 1] = Math.round((-gy * inv * 0.5 + 0.5) * 255);
      fnd[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      fnd[idx + 3] = 255;
    }
  }
  fNormCtx.putImageData(fNormImg, 0, 0);
  const fWaterNormalTex = new THREE.CanvasTexture(fNormCan);
  fWaterNormalTex.anisotropy = 4;

  const fExtraGeos: THREE.BufferGeometry[] = [];
  // Deep Therme Vals mineral-water depth gradient texture (kills milky sun washout!)
  const fDepthCan = document.createElement('canvas');
  fDepthCan.width = fDepthCan.height = 256;
  const fDCtx = fDepthCan.getContext('2d')!;
  const fDG = fDCtx.createRadialGradient(128, 128, 16, 128, 128, 128);
  fDG.addColorStop(0.0, '#020e15');
  fDG.addColorStop(0.58, '#051d28');
  fDG.addColorStop(1.0, '#0d303c');
  fDCtx.fillStyle = fDG;
  fDCtx.fillRect(0, 0, 256, 256);
  // 10 localized bright bubbly froth halos right under outer jet impact rings
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const fx = 128 + Math.cos(a) * 55.5;
    const fy = 128 + Math.sin(a) * 55.5;
    const fg = fDCtx.createRadialGradient(fx, fy, 1, fx, fy, 12);
    fg.addColorStop(0.0, 'rgba(225,245,252,0.58)');
    fg.addColorStop(0.55, 'rgba(180,220,235,0.22)');
    fg.addColorStop(1.0, 'rgba(13,48,60,0.0)');
    fDCtx.fillStyle = fg;
    fDCtx.fillRect(fx - 13, fy - 13, 26, 26);
  }
  const fWaterDepthTex = new THREE.CanvasTexture(fDepthCan);
  fWaterDepthTex.colorSpace = THREE.SRGBColorSpace;
  const fWaterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(...MOOD_PRESETS.morning.sunDir).normalize() },
      uSunColor: { value: new THREE.Color(MOOD_PRESETS.morning.sunColor) },
      uSkyHorizon: { value: new THREE.Color(MOOD_PRESETS.morning.skyHorizon) },
      uSkyZenith: { value: new THREE.Color(MOOD_PRESETS.morning.skyZenith) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vLocalPos;
      void main() {
        vLocalPos = position.xy;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyZenith;
      varying vec3 vWorldPos;
      varying vec2 vLocalPos;

      float fnHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float fnNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(fnHash(i), fnHash(i + vec2(1.0, 0.0)), u.x),
          mix(fnHash(i + vec2(0.0, 1.0)), fnHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float r = length(vLocalPos);
        vec2 rDir = r > 0.001 ? vLocalPos / r : vec2(1.0, 0.0);

        // Animated concentric mineral-water ripples + subtle interference around outer jet impact ring (r = 1.38)
        float wMain = sin(r * 13.5 - uTime * 3.1);
        float wJet = sin(abs(r - 1.38) * 24.0 - uTime * 4.2) * exp(-abs(r - 1.38) * 2.2);
        float wMicro = fnNoise(vLocalPos * 5.2 + vec2(uTime * 0.45, -uTime * 0.35)) - 0.5;
        float slope = wMain * 0.045 + wJet * 0.095;
        vec3 n = normalize(vec3(rDir.x * slope + wMicro * 0.06, 1.0, rDir.y * slope + wMicro * 0.06));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(n, V), 0.0, 1.0);
        // Physical Schlick Fresnel clamped tightly — crystal-clear slate-teal reflection, ZERO milky sun washout!
        float fres = 0.05 + 0.62 * pow(1.0 - NdotV, 4.0);

        // Deep Therme Vals mineral slate-teal water absorption + subtle radial submerged stone caustics
        vec3 deepCol = vec3(0.014, 0.058, 0.082);
        vec3 rimCol = vec3(0.058, 0.145, 0.175);
        float caustic = pow(max(0.0, sin(r * 14.0 - uTime * 2.8) * 0.5 + 0.5), 4.0) * 0.08;
        float stoneJoint = smoothstep(0.04, 0.0, abs(fract(r * 1.15) - 0.5)) * 0.025;
        vec3 waterBody = mix(deepCol, rimCol, smoothstep(0.4, 3.15, r)) + vec3(0.18, 0.36, 0.42) * caustic - stoneJoint;

        // Cool clamped sky reflection + subtle warm limestone rim bounce
        vec3 R = reflect(-V, n);
        vec3 skyRefl = mix(uSkyHorizon * 0.58, uSkyZenith * 0.72, clamp(R.y * 1.4, 0.0, 1.0));
        skyRefl = clamp(skyRefl, vec3(0.0), vec3(0.72));
        vec3 col = mix(waterBody, skyRefl, fres);

        // 10 crisp localized bubbly white splash foam rings right where the arching jets hit r = 1.38
        float foamBreak = fnNoise(vLocalPos * 10.5 + vec2(-uTime * 0.9, uTime * 0.7));
        float splashFoam = 0.0;
        for (int i = 0; i < 10; i++) {
          float ang = float(i) * 0.6283185;
          vec2 jp = vec2(cos(ang), sin(ang)) * 1.38;
          float d = length(vLocalPos - jp);
          float spot = exp(-d * d * 28.0) * (0.68 + 0.32 * foamBreak);
          float ring = exp(-pow(d - 0.22, 2.0) * 95.0) * 0.45 * foamBreak;
          splashFoam = max(splashFoam, spot + ring);
        }
        // Central bowl aeration froth ring + meniscus edge darkening
        float centerFoam = smoothstep(0.62, 0.34, r) * (0.45 + 0.55 * foamBreak) * 0.52;
        float totalFoam = clamp(max(splashFoam, centerFoam), 0.0, 0.88);
        col = mix(col, vec3(0.84, 0.92, 0.96), totalFoam);
        col *= mix(0.68, 1.0, smoothstep(3.18, 2.86, r));

        // Razor-tight solar diamond micro-glint (zero wide milky lobe!)
        vec3 H = normalize(normalize(uSunDir) + V);
        float microGlint = pow(max(dot(n, H), 0.0), 220.0) * 0.36;
        col += uSunColor * microGlint;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const fWater = new THREE.Mesh(new THREE.CircleGeometry(3.18, 48), fWaterMat);
  fWater.rotation.x = -Math.PI / 2;
  fWater.position.set(0, -0.30, 38.5);
  fWater.receiveShadow = true;
  // Soft feathered damp stone apron encircling the South Plaza fountain base (matte-calmed glare!)
  const wetCan = document.createElement('canvas');
  wetCan.width = wetCan.height = 256;
  const wACtx = wetCan.getContext('2d')!;
  const wgA = wACtx.createRadialGradient(128, 128, 72, 128, 128, 126);
  wgA.addColorStop(0.0, 'rgba(24,22,19,0.40)');
  wgA.addColorStop(0.52, 'rgba(28,26,22,0.22)');
  wgA.addColorStop(1.0, 'rgba(28,26,22,0.0)');
  wACtx.fillStyle = wgA; wACtx.fillRect(0, 0, 256, 256);
  const wetTex = new THREE.CanvasTexture(wetCan);
  const wetApronGeo = new THREE.RingGeometry(3.60, 5.55, 64);
  wetApronGeo.rotateX(-Math.PI / 2);
  const wetApronMat = new THREE.MeshStandardMaterial({ map: wetTex, transparent: true, roughness: 0.56, metalness: 0.02, envMapIntensity: 0.14, depthWrite: false });
  const wetApron = new THREE.Mesh(wetApronGeo, wetApronMat);
  wetApron.position.set(0, -0.592, 38.5);
  wetApron.receiveShadow = true;
  wetApron.userData.skipGTAO = true;
  group.add(wetApron);
  const fRippleMat = new THREE.MeshBasicMaterial({ color: '#d8ebf2', transparent: true, opacity: 0.04, depthWrite: false });
  const fRipple = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.72, 32), fRippleMat);
  fRipple.rotation.x = -Math.PI / 2;
  fRipple.position.set(0, -0.292, 38.5);
  fRipple.userData.skipGTAO = true;
  const fRippleOuterMat = new THREE.MeshBasicMaterial({ color: '#d8ebf2', transparent: true, opacity: 0.03, depthWrite: false });
  const fRippleOuter = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.38, 36), fRippleOuterMat);
  fRippleOuter.rotation.x = -Math.PI / 2;
  fRippleOuter.position.set(0, -0.292, 38.5);
  fRippleOuter.userData.skipGTAO = true;
  const fImpactRingMat = new THREE.MeshBasicMaterial({ color: '#e6f5fb', transparent: true, opacity: 0.22, depthWrite: false });
  const fImpactRing = new THREE.Mesh(new THREE.RingGeometry(1.30, 1.44, 48), fImpactRingMat);
  fImpactRing.rotation.x = -Math.PI / 2;
  fImpactRing.position.set(0, -0.291, 38.5);
  fImpactRing.userData.skipGTAO = true;

  const fBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.45, 0.34, 32), copingMat);
  fBowl.position.set(0, 0.35, 38.5);
  const fBowlRimGeo = new THREE.TorusGeometry(1.11, 0.045, 10, 48);
  fExtraGeos.push(fBowlRimGeo);
  const fBowlRim = new THREE.Mesh(fBowlRimGeo, copingMat);
  fBowlRim.rotation.x = Math.PI / 2;
  fBowlRim.position.set(0, 0.525, 38.5);
  const fBowlWaterGeo = new THREE.CircleGeometry(1.07, 36);
  fExtraGeos.push(fBowlWaterGeo);
  const fBowlWater = new THREE.Mesh(fBowlWaterGeo, fWaterMat);
  fBowlWater.rotation.x = -Math.PI / 2;
  fBowlWater.position.set(0, 0.524, 38.5);
  fBowlWater.receiveShadow = true;
  const fBowlFoamGeo = new THREE.RingGeometry(0.16, 0.62, 32);
  fExtraGeos.push(fBowlFoamGeo);
  const fBowlFoamMat = new THREE.MeshBasicMaterial({ color: '#eef8fc', transparent: true, opacity: 0.18, depthWrite: false });
  const fBowlFoam = new THREE.Mesh(fBowlFoamGeo, fBowlFoamMat);
  fBowlFoam.rotation.x = -Math.PI / 2;
  fBowlFoam.position.set(0, 0.529, 38.5);
  fBowlFoam.userData.skipGTAO = true;

  const fSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.32, 1.55, 24), bronzeRailMat);
  fSpire.position.set(0, 0.15, 38.5);
  const fNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.13, 0.24, 16), new THREE.MeshStandardMaterial({ color: '#9c7742', metalness: 0.88, roughness: 0.3 }));
  fNozzle.position.set(0, 0.96, 38.5);

  const fStreamMat = new THREE.MeshPhysicalMaterial({
    color: '#dff2fb',
    emissive: '#8cc4e4',
    emissiveIntensity: 0.04,
    roughness: 0.12,
    metalness: 0.0,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const fStreamGroup = new THREE.Group();
  fStreamGroup.position.set(0, 0, 38.5);
  const fStreamParts: THREE.BufferGeometry[] = [];
  const pushTaperedRibbon = (curve: THREE.CatmullRomCurve3, rStart: number, rEnd: number, segs = 16, radial = 6) => {
    const frames = curve.computeFrenetFrames(segs, false);
    const posArr: number[] = [];
    const normArr: number[] = [];
    const uvArr: number[] = [];
    const idxArr: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = curve.getPointAt(t);
      const N = frames.normals[i];
      const B = frames.binormals[i];
      const r = rStart + (rEnd - rStart) * Math.pow(t, 1.15);
      for (let j = 0; j <= radial; j++) {
        const v = (j / radial) * Math.PI * 2;
        const nx = -Math.cos(v) * N.x + Math.sin(v) * B.x;
        const ny = -Math.cos(v) * N.y + Math.sin(v) * B.y;
        const nz = -Math.cos(v) * N.z + Math.sin(v) * B.z;
        posArr.push(p.x + r * nx, p.y + r * ny, p.z + r * nz);
        normArr.push(nx, ny, nz);
        uvArr.push(j / radial, t);
      }
    }
    for (let i = 1; i <= segs; i++) {
      for (let j = 1; j <= radial; j++) {
        const a = (radial + 1) * (i - 1) + (j - 1);
        const b = (radial + 1) * i + (j - 1);
        const c = (radial + 1) * i + j;
        const d = (radial + 1) * (i - 1) + j;
        idxArr.push(a, b, d, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    g.setIndex(idxArr);
    fStreamParts.push(g);
  };
  for (let i = 0; i < 10; i++) {
    const aJit = (hash2D(i, 3, 41.2) - 0.5) * 0.14;
    const hJit = 0.92 + hash2D(i, 7, 17.8) * 0.18;
    const rJit = 0.94 + hash2D(i, 9, 63.1) * 0.12;
    const a = (i / 10) * Math.PI * 2 + aJit;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pushTaperedRibbon(new THREE.CatmullRomCurve3([
      new THREE.Vector3(ca * 1.12, 0.52, sa * 1.12),
      new THREE.Vector3(ca * 1.24, 0.34, sa * 1.24),
      new THREE.Vector3(ca * 1.33, 0.02, sa * 1.33),
      new THREE.Vector3(ca * 1.38, -0.30, sa * 1.38),
    ]), 0.011, 0.021, 14, 6);

    pushTaperedRibbon(new THREE.CatmullRomCurve3([
      new THREE.Vector3(ca * 0.03, 1.07, sa * 0.03),
      new THREE.Vector3(ca * 0.22 * rJit, 1.07 + 0.65 * hJit, sa * 0.22 * rJit),
      new THREE.Vector3(ca * 0.52 * rJit, 1.07 + 0.55 * hJit, sa * 0.52 * rJit),
      new THREE.Vector3(ca * 0.78 * rJit, 0.52, sa * 0.78 * rJit),
    ]), 0.011, 0.022, 18, 6);
  }
  const fPlumeCoreGeo = new THREE.CylinderGeometry(0.006, 0.016, 0.86, 10);
  fPlumeCoreGeo.translate(0, 1.48, 0);
  fStreamParts.push(fPlumeCoreGeo);
  const mergedStreams = mergeGeometries(fStreamParts, false);
  fStreamParts.forEach((g) => g.dispose());
  if (mergedStreams) {
    fExtraGeos.push(mergedStreams);
    const fStreamMesh = new THREE.Mesh(mergedStreams, fStreamMat);
    fStreamMesh.userData.skipGTAO = true;
    fStreamGroup.add(fStreamMesh);
  }

  // Soft splash-mist particles concentrated strictly at upper bowl & lower basin impact rings (ZERO dotted bead chains!)
  const fDropCount = 140;
  const fDropPos = new Float32Array(fDropCount * 3);
  const fDropSeeds = new Float32Array(fDropCount * 2);
  for (let i = 0; i < fDropCount; i++) {
    fDropSeeds[i * 2] = (i % 10) * (Math.PI * 2 / 10) + (hash2D(i, 1, 9.7) - 0.5) * 0.34;
    fDropSeeds[i * 2 + 1] = hash2D(i, 2, 33.1);
  }
  const fDropGeo = new THREE.BufferGeometry();
  fDropGeo.setAttribute('position', new THREE.BufferAttribute(fDropPos, 3));
  const fDropCan = document.createElement('canvas');
  fDropCan.width = fDropCan.height = 32;
  const fCtx = fDropCan.getContext('2d')!;
  const fg = fCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
  fg.addColorStop(0, 'rgba(248,252,255,0.68)');
  fg.addColorStop(0.50, 'rgba(220,240,252,0.28)');
  fg.addColorStop(1, 'rgba(220,240,252,0)');
  fCtx.fillStyle = fg;
  fCtx.fillRect(0, 0, 32, 32);
  const fDropTex = new THREE.CanvasTexture(fDropCan);
  const fDropMat = new THREE.PointsMaterial({ color: '#eef7fc', map: fDropTex, size: 0.095, transparent: true, opacity: 0.24, depthWrite: false });
  const fDrops = new THREE.Points(fDropGeo, fDropMat);
  fDrops.userData.skipGTAO = true;
  const fSpray = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.05, 8, 28),
    new THREE.MeshBasicMaterial({ color: '#e4f0f5', transparent: true, opacity: 0.08, depthWrite: false }),
  );
  fSpray.rotation.x = Math.PI / 2;
  fSpray.position.set(0, 0.54, 38.5);
  group.add(fRing, fWater, fRipple, fRippleOuter, fImpactRing, fBowl, fBowlRim, fBowlWater, fBowlFoam, fSpire, fNozzle, fStreamGroup, fDrops, fSpray);

  // Interactive Fountain Coin Toss (parabolic flight, splash burst, ripple wave & up to 12 settled gold coins!) + Control Valve!
  let fountainActive = true;
  const coinGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.009, 14);
  const coinMat = new THREE.MeshStandardMaterial({ color: '#e8c25c', metalness: 0.94, roughness: 0.20, emissive: '#5c4110', emissiveIntensity: 0.25 });
  const settledCoins: THREE.Mesh[] = [];
  let flyingCoin: { mesh: THREE.Mesh; t: number; start: THREE.Vector3; end: THREE.Vector3 } | null = null;
  const coinSplashRingGeo = new THREE.RingGeometry(0.08, 0.16, 28).rotateX(-Math.PI / 2);
  const coinSplashRingMat = new THREE.MeshBasicMaterial({ color: '#eefaff', transparent: true, opacity: 0.0, depthWrite: false });
  const coinSplashRing = new THREE.Mesh(coinSplashRingGeo, coinSplashRingMat);
  coinSplashRing.position.set(0, -0.288, 38.5);
  coinSplashRing.userData.skipGTAO = true;
  group.add(coinSplashRing);
  let coinSplashT = -1;
  const fSplashBurstPos = new Float32Array(18 * 3);
  const fSplashBurstVel: THREE.Vector3[] = [];
  const fSplashBurstGeo = new THREE.BufferGeometry();
  fSplashBurstGeo.setAttribute('position', new THREE.BufferAttribute(fSplashBurstPos, 3));
  const fSplashBurstPts = new THREE.Points(fSplashBurstGeo, new THREE.PointsMaterial({ color: '#f2fbff', map: fDropTex, size: 0.065, transparent: true, opacity: 0.0, depthWrite: false }));
  fSplashBurstPts.userData.skipGTAO = true;
  group.add(fSplashBurstPts);

  const fountainHit = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.45, 1.35, 16), new THREE.MeshBasicMaterial({ visible: false }));
  fountainHit.position.set(0, 0.1, 38.5);
  fountainHit.userData.skipGTAO = true;
  group.add(fountainHit);
  interactables.push({
    id: 'fountain-coin',
    mesh: fountainHit,
    title: 'Vorplatz-Brunnen',
    getLabel: () => 'Glücksmünze werfen',
    maxDist: 7.5,
    onInteract: () => {
      if (flyingCoin) return;
      const cm = new THREE.Mesh(coinGeo, coinMat);
      const ang = Math.random() * Math.PI * 2;
      const rad = 1.45 + Math.random() * 1.15;
      const end = new THREE.Vector3(Math.cos(ang) * rad, -0.34, 38.5 + Math.sin(ang) * rad);
      const start = new THREE.Vector3(Math.cos(ang + Math.PI) * 3.8, 0.92, 38.5 + Math.sin(ang + Math.PI) * 3.8);
      cm.position.copy(start);
      group.add(cm);
      flyingCoin = { mesh: cm, t: 0, start, end };
      onEnvSfx?.('chime');
    },
  });

  // Brushed-bronze fountain floor valve plaque
  const valveMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.42), bronzeRailMat);
  valveMesh.position.set(0, -0.585, 34.4);
  const valveWheel = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 6, 16).rotateX(Math.PI / 2), telBrassMat);
  valveWheel.position.set(0, -0.562, 34.4);
  group.add(valveMesh, valveWheel);
  interactables.push({
    id: 'fountain-valve',
    mesh: valveMesh,
    title: 'Brunnen-Ventil',
    getLabel: () => (fountainActive ? 'Fontäne abstellen' : 'Fontäne einschalten'),
    maxDist: 4.8,
    onInteract: () => {
      fountainActive = !fountainActive;
      onEnvSfx?.('faucet');
    },
  });

  // Exterior South Forecourt: Planters, Animated Museum Flagpoles, Bronze Sculpture, Exhibition Stele, Litter Bins & Lamp Switch!
  const soilMat = new THREE.MeshStandardMaterial({ color: '#2b241c', roughness: 0.96, metalness: 0.0 });
  const plazaPlanterSpecs: Array<[number, number]> = [[-13.4, 29.0], [13.4, 29.0], [-14.8, 34.6], [14.8, 34.6]];
  for (const [px, pz] of plazaPlanterSpecs) {
    const trough = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.62, 1.35), copingMat);
    trough.position.set(px, -0.29, pz);
    trough.castShadow = true; trough.receiveShadow = true;
    const soil = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.08, 1.15), soilMat);
    soil.position.set(px, 0.01, pz);
    soil.receiveShadow = true;
    group.add(trough, soil);
  }
  const markFoliageSkip = (root: THREE.Object3D, disableCast = false) => {
    root.traverse((o) => {
      o.userData.skipGTAO = true;
      o.userData.skipReflector = true;
      if (disableCast && o instanceof THREE.Mesh) o.castShadow = false;
    });
  };
  const parkShrubSpots: Array<[number, number, number]> = [
    [-24.8, 35.4, 1.15], [24.8, 36.0, 1.15],
  ];
  loadPHModel('shrub_02', { targetHeight: 1.08, castShadow: true, doubleSideFoliage: true }).then((proto) => {
    for (const [px, pz] of plazaPlanterSpecs) {
      const p1 = proto.clone(true); p1.position.set(px, 0.0, pz); p1.scale.setScalar(1.06); p1.rotation.y = px * 0.4; markFoliageSkip(p1); southOutdoorGroup.add(p1);
    }
    for (const [px, pz, sc] of parkShrubSpots) {
      const ps = proto.clone(true);
      ps.position.set(px, -1.06, pz);
      ps.scale.setScalar(sc);
      ps.rotation.y = px * 0.31 + pz * 0.19;
      markFoliageSkip(ps);
      southOutdoorGroup.add(ps);
    }
  }).catch(() => {});
  loadPHModel('fern_02', { targetHeight: 0.58, castShadow: false, doubleSideFoliage: true }).then((proto) => {
    for (const [px, pz] of plazaPlanterSpecs) {
      const f = proto.clone(true); f.position.set(px, 0.0, pz + 0.16); f.rotation.y = px; markFoliageSkip(f, true); southOutdoorGroup.add(f);
    }
    for (const [px, pz] of [[-24.2, 39.2], [24.2, 39.6]] as Array<[number, number]>) {
      const pf = proto.clone(true);
      pf.position.set(px, -1.08, pz);
      pf.scale.setScalar(0.95);
      pf.rotation.y = pz * 0.7;
      markFoliageSkip(pf, true);
      southOutdoorGroup.add(pf);
    }
  }).catch(() => {});

  // 2 tall museum flagpoles with wind-rippling vertical exhibition linen banners
  const flagMeshes: THREE.Mesh[] = [];
  const makeFlagTex = (label: string, bg: string, fg: string) => {
    const fc = document.createElement('canvas');
    fc.width = 192; fc.height = 640;
    const fCtx2 = fc.getContext('2d')!;
    fCtx2.fillStyle = bg; fCtx2.fillRect(0, 0, 192, 640);
    fCtx2.strokeStyle = '#c4a46a'; fCtx2.lineWidth = 6; fCtx2.strokeRect(10, 10, 172, 620);
    fCtx2.save(); fCtx2.translate(96, 320); fCtx2.rotate(-Math.PI / 2);
    fCtx2.fillStyle = fg; fCtx2.font = '600 44px "Cormorant Garamond", Georgia, serif';
    fCtx2.textAlign = 'center'; fCtx2.fillText(label, 0, 14);
    fCtx2.restore();
    const t = new THREE.CanvasTexture(fc);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const flagTexes: THREE.Texture[] = [];
  for (const [fx, label, bg, fg] of [[-15.2, 'HELVETIA', '#262b32', '#f2e8d4'], [15.2, 'ONEIRIC', '#1c212c', '#e8ca8a']] as Array<[number, string, string, string]>) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.072, 7.8, 12), bronzeRailMat);
    pole.position.set(fx, 3.3, 32.0);
    pole.castShadow = true;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), telBrassMat);
    finial.position.set(fx, 7.25, 32.0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.92, 6).rotateZ(Math.PI / 2), bronzeRailMat);
    arm.position.set(fx + (fx < 0 ? 0.46 : -0.46), 6.95, 32.0);
    const ft = makeFlagTex(label, bg, fg);
    flagTexes.push(ft);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 2.9, 1, 6), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.88, side: THREE.DoubleSide }));
    fl.position.set(fx + (fx < 0 ? 0.46 : -0.46), 5.48, 32.0);
    fl.castShadow = true;
    flagMeshes.push(fl);
    group.add(pole, finial, arm, fl);
  }

  // Outdoor bronze sculpture on stepped limestone plinth (left forecourt clear of camera & bench!)
  const outSculptBase = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.32, 1.65), copingMat);
  outSculptBase.position.set(-13.8, -0.44, 39.2);
  outSculptBase.castShadow = true; outSculptBase.receiveShadow = true;
  const outSculptPed = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.88, 1.25), facadeMat);
  outSculptPed.position.set(-13.8, 0.16, 39.2);
  outSculptPed.castShadow = true; outSculptPed.receiveShadow = true;
  group.add(outSculptBase, outSculptPed);
  loadPHModel('bronze_whale_statue', { targetHeight: 1.55, castShadow: true }).then((w) => {
    w.position.set(-13.8, 0.60, 39.2);
    w.rotation.y = 0.65;
    w.traverse((o) => { o.userData.skipReflector = true; });
    southOutdoorGroup.add(w);
  }).catch(() => {});

  // Outdoor monolithic dark-bronze Exhibition Stele + twin litter bins + switchable Exterior Lamps!
  const outSteleCan = document.createElement('canvas');
  outSteleCan.width = 256; outSteleCan.height = 512;
  const osCtx = outSteleCan.getContext('2d')!;
  osCtx.fillStyle = '#1b1d22'; osCtx.fillRect(0, 0, 256, 512);
  osCtx.strokeStyle = '#c4a46a'; osCtx.lineWidth = 5; osCtx.strokeRect(12, 12, 232, 488);
  osCtx.fillStyle = '#c4a46a'; osCtx.font = '600 16px Inter, sans-serif'; osCtx.textAlign = 'center';
  osCtx.fillText('KUNSTHALLE', 128, 62);
  osCtx.fillStyle = '#f2e8d4'; osCtx.font = '600 28px Georgia, serif';
  osCtx.fillText('TRAPANOTTO', 128, 102);
  osCtx.fillStyle = '#c4cbd4'; osCtx.font = '15px Inter, sans-serif';
  osCtx.fillText('HELVETIA · 100 WERKE', 128, 186);
  osCtx.fillText('ONEIRIC · 100 WERKE', 128, 222);
  osCtx.fillText('LICHTHOF & BELVEDERE', 128, 258);
  osCtx.fillText('10:00 — 20:00', 128, 336);
  const outSteleTex = new THREE.CanvasTexture(outSteleCan);
  outSteleTex.colorSpace = THREE.SRGBColorSpace;
  const outStele = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.98, 0.16), bronzeRailMat);
  outStele.position.set(-4.7, 0.39, 32.0);
  outStele.castShadow = true; outStele.receiveShadow = true;
  const outSteleFace = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 1.36), new THREE.MeshStandardMaterial({ map: outSteleTex, roughness: 0.44, metalness: 0.25 }));
  outSteleFace.position.set(-4.7, 0.62, 32.085);
  group.add(outStele, outSteleFace);
  for (const [bx, bz] of [[-9.4, 33.6], [11.2, 36.4]] as Array<[number, number]>) {
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.20, 0.82, 14), bronzeRailMat);
    bin.position.set(bx, -0.19, bz);
    bin.castShadow = true;
    const binRim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.02, 6, 16).rotateX(Math.PI / 2), telBrassMat);
    binRim.position.set(bx, 0.22, bz);
    group.add(bin, binRim);
  }
  // Fondation Beyeler manicured Berower Park framing walks & low Jura-limestone border walls (strictly outside plaza walls!)
  const gravelMat = new THREE.MeshStandardMaterial({ color: '#aba497', roughness: 0.94, metalness: 0.0 });
  const parkWalkGeo = new THREE.BoxGeometry(3.2, 0.08, 22.0);
  const parkWallGeo = new THREE.BoxGeometry(0.38, 0.58, 15.0);
  const parkCapGeo = new THREE.BoxGeometry(0.48, 0.09, 15.2);
  for (const side of [-1, 1]) {
    const pWalk = new THREE.Mesh(parkWalkGeo, gravelMat);
    pWalk.position.set(side * 25.0, -1.09, 38.0);
    pWalk.receiveShadow = true;
    pWalk.userData.skipReflector = true;
    const pBorderWall = new THREE.Mesh(parkWallGeo, facadeMat);
    pBorderWall.position.set(side * 27.5, -0.82, 38.5);
    pBorderWall.castShadow = true;
    pBorderWall.receiveShadow = true;
    pBorderWall.userData.skipReflector = true;
    const pBorderCap = new THREE.Mesh(parkCapGeo, copingMat);
    pBorderCap.position.set(side * 27.5, -0.49, 38.5);
    pBorderCap.receiveShadow = true;
    pBorderCap.userData.skipReflector = true;
    group.add(pWalk, pBorderWall, pBorderCap);
  }
  const extSwitchHit = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.0, 0.35), new THREE.MeshBasicMaterial({ visible: false }));
  extSwitchHit.position.set(-4.7, 0.4, 32.0);
  extSwitchHit.userData.skipGTAO = true;
  group.add(extSwitchHit);
  interactables.push({
    id: 'exterior-lamps',
    mesh: extSwitchHit,
    title: 'Außenbeleuchtung',
    getLabel: () => (extLampsOn ? 'Laternen ausschalten' : 'Laternen einschalten'),
    maxDist: 5.5,
    onInteract: () => {
      extLampsOn = !extLampsOn;
      extSconceGlowMat.emissiveIntensity = extLampsOn ? 1.4 : 0.02;
      bollardGlowMat.emissiveIntensity = extLampsOn ? 1.5 : 0.05;
      onEnvSfx?.('switch');
    },
  });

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

  // Organic Multi-Variant Alpine Spruces (768x512 layered feathery needle sprays, warm-white snow pillows,
  // 2 distinct silhouettes, gnarled bark trunk + primary woody limbs, height-anchored wind sway!)
  moveRange(southMarkB, southOutdoorGroup);
  const treeTimeUniform = { value: 0 };
  const attachTreeWindSway = (mat: THREE.MeshLambertMaterial, swayAmp: number) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTreeTime = treeTimeUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uTreeTime;`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float hWeight = clamp((transformed.y - 1.2) / 8.0, 0.0, 1.0);
           float instOff = 0.0;
           #ifdef USE_INSTANCING
             instOff = instanceMatrix[3][0] * 0.27 + instanceMatrix[3][2] * 0.31;
           #endif
           float gust = sin(uTreeTime * 0.85 + instOff + transformed.y * 0.35) * ${swayAmp.toFixed(4)};
           transformed.x += gust * hWeight * hWeight;
           transformed.z += cos(uTreeTime * 0.62 + instOff * 1.1) * ${(swayAmp * 0.55).toFixed(4)} * hWeight * hWeight;`,
        );
    };
  };

  const makeSpruceBoughTex = (snowy: boolean) => {
    const c = document.createElement('canvas');
    c.width = 768; c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 768, 512);
    const palette = snowy
      ? ['#172315', '#1f2f1c', '#283b24', '#31462b', '#3a5032']
      : ['#112516', '#18341e', '#224529', '#2c5833', '#386a3f'];
    // Curved organic woody central twig spine
    ctx.strokeStyle = '#2d1f14';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(16, 256); ctx.quadraticCurveTo(360, 232, 718, 266); ctx.stroke();
    // Dense layered feathery conifer sprays with realistic dark-inner / olive-tip shading
    for (let i = 0; i < 106; i++) {
      const f = i / 105;
      const bx = 26 + f * 676;
      const by = 254 - Math.sin(f * Math.PI) * 18 + (hash2D(i, 2, 13.7) - 0.5) * 24;
      const env = Math.sin(Math.pow(Math.max(0.02, f), 0.70) * Math.PI) * 0.94 + (1 - f) * 0.34;
      for (const side of [-1, 1]) {
        const subLen = (92 + hash2D(i, side + 4, 29.3) * 116) * env;
        const fwd = 34 + hash2D(i, side + 9, 41.1) * 58;
        const tipX = Math.min(754, bx + fwd);
        const tipY = by + side * subLen;
        ctx.strokeStyle = palette[(i + (side > 0 ? 1 : 0)) % palette.length];
        ctx.lineWidth = 5.5 + (1 - f) * 5.2;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tipX, tipY); ctx.stroke();
        const tufts = snowy ? 8 : 10;
        for (let k = 1; k <= tufts; k++) {
          const t = k / tufts;
          const nx = bx + (tipX - bx) * t;
          const ny = by + (tipY - by) * t;
          const nLen = (20 + hash2D(i * 5 + k, side + 11, 53.2) * 24) * (0.55 + (1 - t) * 0.58);
          for (const ns of [-1, 1]) {
            ctx.strokeStyle = palette[(i + k + (ns > 0 ? 2 : 0)) % palette.length];
            ctx.lineWidth = 3.4 + (1 - t) * 1.8;
            ctx.beginPath();
            ctx.moveTo(nx, ny);
            ctx.lineTo(nx + nLen * 0.68, ny + ns * nLen * 0.86);
            ctx.stroke();
          }
        }
        // Delicate feathered warm-white frost tufts clinging lightly to needle tips (ZERO matte blue-grey blobs!)
        if (snowy && f > 0.06 && f < 0.90) {
          for (let k = 1; k <= 6; k++) {
            const t = k / 7;
            const nx = bx + (tipX - bx) * t;
            const ny = by + (tipY - by) * t;
            const sr = (9 + hash2D(i + k, 7, 71.5) * 11) * env;
            const alpha = (side < 0 ? 0.54 : 0.26) + hash2D(i, k, 83.2) * 0.24;
            ctx.fillStyle = `rgba(246,244,238,${alpha})`;
            ctx.beginPath();
            ctx.ellipse(nx + 2, ny - 2, sr * 0.70, sr * 0.26, -0.22 + (hash2D(i, k, 17.9) - 0.5) * 0.42, 0, Math.PI * 2);
            ctx.fill();
            // Fine needle frost edge sparkle
            ctx.strokeStyle = `rgba(250,247,240,${alpha * 0.72})`;
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(nx - sr * 0.4, ny - 1);
            ctx.lineTo(nx + sr * 0.55, ny - 4);
            ctx.stroke();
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

  const buildSpruceVariant = (seedOffset: number, radiusScale: number, heightSpan: number, boughCount: number, gapChance: number) => {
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
      g.translate(bLen * 0.42, 0, 0);
      const gp = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < gp.count; k++) {
        const lx = gp.getX(k);
        gp.setZ(k, -Math.pow(Math.max(0, lx) / Math.max(0.1, bLen), 1.4) * droop);
      }
      g.rotateX(-Math.PI / 2 + roll);
      g.rotateZ(-pitch);
      g.rotateY(ang);
      g.translate(0, y, 0);
      pushQuad(g);
    };
    for (let i = 0; i < boughCount; i++) {
      const tf = i / (boughCount - 1);
      const jA = hash2D(i, 1, 14.3 + seedOffset);
      const jB = hash2D(i, 2, 27.9 + seedOffset);
      const jC = hash2D(i, 3, 51.2 + seedOffset);
      // Natural irregular whorl gaps (breaks artificial cone silhouette!)
      if (tf > 0.14 && tf < 0.78 && jC < gapChance) continue;
      const y = 0.75 + tf * heightSpan;
      const ang = i * 2.399963 + (jA - 0.5) * 0.62;
      const bLen = (radiusScale * Math.pow(Math.max(0.03, 1 - tf * 0.92), 1.08)) * (0.80 + jB * 0.42);
      const bWid = Math.max(0.32, bLen * (0.78 + jC * 0.28));
      const pitch = THREE.MathUtils.lerp(0.58, -0.38, tf) + (jA - 0.5) * 0.30;
      const roll = (jB - 0.5) * 0.52;
      const droop = 0.52 * (1 - tf * 0.72) + 0.08;
      makeBough(bLen, bWid, droop, roll, pitch, ang, y);
      if (i % 2 === 0 && tf < 0.90) {
        makeBough(bLen * 0.88, bWid * 0.82, droop * 0.62, 1.02 + (jC - 0.5) * 0.35, pitch * 0.84, ang + 0.18, y - 0.08);
      }
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    merged.setIndex(idx);
    // SpeedTree-style spherical-upward bent crown normals for silky volumetric lighting
    const normArr = new Float32Array(pos.length);
    const nv = new THREE.Vector3();
    for (let i = 0; i < pos.length; i += 3) {
      nv.set(pos[i] * 0.62, Math.max(0.45, (pos[i + 1] - 1.0) * 0.35 + 0.68), pos[i + 2] * 0.62).normalize();
      normArr[i] = nv.x; normArr[i + 1] = nv.y; normArr[i + 2] = nv.z;
    }
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    return merged;
  };
  // Variant A: Tall slender Alpine Norway Spruce · Variant B: Wider wind-sculpted mountain spruce!
  const spruceGeoTall = buildSpruceVariant(0.0, 2.95, 9.20, 68, 0.10);
  const spruceGeoFull = buildSpruceVariant(41.7, 3.65, 8.20, 64, 0.08);
  const spruceCardGeo = spruceGeoTall;

  // Sculpted tapered bark trunk + radiating primary woody limbs (replaces geometric cone core completely!)
  const buildSpruceWoodGeo = () => {
    const parts: THREE.BufferGeometry[] = [];
    const trunk = new THREE.CylinderGeometry(0.08, 0.28, 8.2, 8);
    trunk.translate(0, 4.1, 0);
    parts.push(trunk);
    for (let b = 0; b < 8; b++) {
      const f = b / 7;
      const ang = b * 2.399963;
      const by = 1.6 + f * 5.2;
      const bl = 1.65 * (1 - f * 0.65);
      const limb = new THREE.CylinderGeometry(0.025, 0.065, bl, 5);
      limb.rotateZ(-1.12);
      limb.translate(bl * 0.42, by, 0);
      limb.rotateY(ang);
      parts.push(limb);
    }
    const mg = mergeGeometries(parts, false)!;
    parts.forEach((p) => p.dispose());
    return mg;
  };
  const spruceTrunkGeo = buildSpruceWoodGeo();

  const spruceGreenMat = new THREE.MeshLambertMaterial({
    color: '#809b79',
    emissive: '#2a4230',
    emissiveIntensity: 0.52,
    map: spruceBoughGreenTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    fog: true,
  });
  attachTreeWindSway(spruceGreenMat, 0.14);
  const spruceSnowMat = new THREE.MeshLambertMaterial({
    color: '#e6e2da',
    emissive: '#342b22',
    emissiveIntensity: 0.34,
    map: spruceBoughSnowTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    fog: true,
  });
  attachTreeWindSway(spruceSnowMat, 0.09);
  const planterPineMeshes: THREE.Mesh[] = [];

  // Twin dark-stone architectural terrace planters with 3D dwarf alpine pines flanking the vista
  const planterGeo = new THREE.BoxGeometry(2.4, 0.65, 1.4);
  for (const sx of [-10.8, 10.8]) {
    const planter = new THREE.Mesh(planterGeo, copingMat);
    planter.position.set(sx, 0.28, -46.8);
    group.add(planter);
    for (const [ox, sc] of [[-0.52, 0.28], [0.55, 0.22]]) {
      const pt = new THREE.Mesh(spruceGeoFull, spruceGreenMat);
      pt.position.set(sx + ox, 0.52, -46.8);
      pt.rotation.y = sx * 0.3 + ox;
      pt.scale.setScalar(sc);
      pt.userData.skipGTAO = true;
      planterPineMeshes.push(pt);
      group.add(pt);
    }
  }

  // Instanced 3D Multi-Variant Alpine Spruces (split Tall Norway + Full Mountain across lake shores & South Park!)
  const lakeSpruceCount = 320;
  const southSpruceCount = 160;
  const spruceCount = lakeSpruceCount + southSpruceCount;
  const tallMatrices: THREE.Matrix4[] = [];
  const tallColors: THREE.Color[] = [];
  const fullMatrices: THREE.Matrix4[] = [];
  const fullColors: THREE.Color[] = [];
  const trunkMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const sColor = new THREE.Color();
  const pushSpruce = (i: number, x: number, y: number, z: number, sc: number, rotY: number, isLake: boolean) => {
    dummy.position.set(x, y, z);
    const leanX = (hash2D(i, 1, 91.2) - 0.5) * 0.085;
    const leanZ = (hash2D(i, 2, 47.6) - 0.5) * 0.085;
    dummy.rotation.set(leanX, rotY, leanZ);
    dummy.scale.set(sc * (0.86 + hash2D(i, 3, 19.1) * 0.28), sc * (0.94 + (i % 4) * 0.12), sc * (0.86 + hash2D(i, 4, 63.7) * 0.28));
    dummy.updateMatrix();
    trunkMatrices.push(dummy.matrix.clone());
    const huePick = i % 3;
    const shade = (isLake ? 0.68 : 0.78) + ((i * 0.13) % 0.28);
    if (huePick === 0) sColor.setRGB(shade * 0.78, shade * 1.00, shade * 0.80); // deep spruce
    else if (huePick === 1) sColor.setRGB(shade * 0.90, shade * 0.98, shade * 0.74); // warm mossy alpine
    else sColor.setRGB(shade * 0.72, shade * 0.92, shade * 0.86); // cool pine
    if (i % 2 === 0) { tallMatrices.push(dummy.matrix.clone()); tallColors.push(sColor.clone()); }
    else { fullMatrices.push(dummy.matrix.clone()); fullColors.push(sColor.clone()); }
  };
  for (let i = 0; i < lakeSpruceCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tx = side * (46 + ((i * 17.3) % 142));
    const tz = -108 - ((i * 9.7) % 66);
    const sc = 0.85 + ((i * 0.37) % 1.28);
    // Ground every shoreline spruce solidly into the hillside slope (zero floating headland trunks!)
    const shoreElev = -2.25 + Math.max(0, (Math.abs(tx) - 56) * 0.10);
    pushSpruce(i, tx, shoreElev, tz, sc, i * 1.13, true);
  }
  for (let j = 0; j < southSpruceCount; j++) {
    const i = lakeSpruceCount + j;
    const side = j % 2 === 0 ? -1 : 1;
    const outsideWingBand = j % 3 === 0;
    const tx = outsideWingBand
      ? side * (58.0 + ((j * 7.9) % 34))
      : side * (24.0 + ((j * 9.7) % 62));
    const tz = outsideWingBand
      ? 2.0 + ((j * 6.3) % 58)
      : 19.0 + ((j * 6.7) % 44);
    const sc = 0.78 + ((j * 0.29) % 0.98);
    pushSpruce(i, tx, -1.08, tz, sc, j * 1.71, false);
  }
  const spruceInst = new THREE.InstancedMesh(spruceGeoTall, spruceGreenMat, tallMatrices.length);
  const spruceInstFull = new THREE.InstancedMesh(spruceGeoFull, spruceGreenMat, fullMatrices.length);
  for (let i = 0; i < tallMatrices.length; i++) {
    spruceInst.setMatrixAt(i, tallMatrices[i]);
    spruceInst.setColorAt(i, tallColors[i]);
  }
  for (let i = 0; i < fullMatrices.length; i++) {
    spruceInstFull.setMatrixAt(i, fullMatrices[i]);
    spruceInstFull.setColorAt(i, fullColors[i]);
  }
  const spruceTrunkMat = new THREE.MeshStandardMaterial({ color: '#2b2018', roughness: 0.95, metalness: 0.0, envMapIntensity: 0.08 });
  const spruceTrunkInst = new THREE.InstancedMesh(spruceTrunkGeo, spruceTrunkMat, spruceCount);
  for (let i = 0; i < trunkMatrices.length; i++) spruceTrunkInst.setMatrixAt(i, trunkMatrices[i]);
  spruceInst.instanceMatrix.needsUpdate = true;
  spruceInstFull.instanceMatrix.needsUpdate = true;
  spruceTrunkInst.instanceMatrix.needsUpdate = true;
  if (spruceInst.instanceColor) spruceInst.instanceColor.needsUpdate = true;
  if (spruceInstFull.instanceColor) spruceInstFull.instanceColor.needsUpdate = true;
  spruceInst.userData.skipGTAO = true;
  spruceInstFull.userData.skipGTAO = true;
  spruceTrunkInst.userData.skipGTAO = true;
  spruceInst.userData.skipReflector = true;
  spruceInstFull.userData.skipReflector = true;
  spruceTrunkInst.userData.skipReflector = true;
  // Visible inside lake reflector so real lakeshore conifers mirror across the glacial water!
  group.add(spruceInst, spruceInstFull, spruceTrunkInst);

  // TRUE Multi-Order Broadleaf Alpine Birches & Golden Larches (sculpted forked branches + botanical leaf clusters!)
  const makeBroadleafClusterTex = (snowy = false) => {
    const sz = 512;
    const c = document.createElement('canvas');
    c.width = c.height = sz;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, sz, sz);
    const palette = snowy
      ? ['#9a8e7c', '#b4aa9a', '#cfc9be', '#e2dfd8', '#7a6c5a']
      : ['#3d5c28', '#527332', '#6a873c', '#889642', '#a89f48'];
    if (snowy) {
      // Sparse winter twigs holding delicate snow-frosted hoar clusters (ZERO summer green during SCHNEE!)
      ctx.strokeStyle = '#5a4e42';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      for (let b = 0; b < 14; b++) {
        const a = b * 0.449 + hash2D(b, 1, 7.1) * 0.3;
        const len = 110 + hash2D(b, 2, 19.3) * 95;
        ctx.beginPath();
        ctx.moveTo(sz * 0.5, sz * 0.52);
        ctx.quadraticCurveTo(sz * 0.5 + Math.cos(a) * len * 0.5, sz * 0.52 + Math.sin(a) * len * 0.38, sz * 0.5 + Math.cos(a) * len, sz * 0.52 + Math.sin(a) * len);
        ctx.stroke();
      }
    }
    const count = snowy ? 30 : 42;
    for (let i = 0; i < count; i++) {
      const a = i * 2.399963;
      const rad = Math.sqrt(i / count) * sz * 0.35;
      const cx = sz * 0.5 + Math.cos(a) * rad + (hash2D(i, 1, 17.3) - 0.5) * 18;
      const cy = sz * 0.5 + Math.sin(a) * rad + (hash2D(i, 2, 31.1) - 0.5) * 18;
      const lw = (snowy ? 20 : 28) + hash2D(i, 3, 53.7) * (snowy ? 18 : 24);
      const lh = lw * (0.58 + hash2D(i, 4, 71.2) * 0.25);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a + (hash2D(i, 5, 11.9) - 0.5) * 1.4);
      ctx.fillStyle = palette[i % palette.length];
      ctx.beginPath();
      ctx.moveTo(-lw * 0.8, 0);
      ctx.quadraticCurveTo(0, -lh, lw * 0.8, 0);
      ctx.quadraticCurveTo(0, lh, -lw * 0.8, 0);
      ctx.fill();
      ctx.restore();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const broadleafTex = makeBroadleafClusterTex(false);
  const broadleafSnowTex = makeBroadleafClusterTex(true);

  const buildBroadleafTreeGeos = () => {
    const woodParts: THREE.BufferGeometry[] = [];
    const tips: THREE.Vector3[] = [];
    const trunk = new THREE.CylinderGeometry(0.10, 0.22, 3.6, 8);
    trunk.translate(0, 1.8, 0);
    woodParts.push(trunk);
    // 5 primary curved forked limbs radiating outward and upward
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + hash2D(i, 1, 22.1) * 0.45;
      const pEnd = new THREE.Vector3(Math.cos(a) * 1.9, 5.4 + hash2D(i, 2, 44.3) * 1.6, Math.sin(a) * 1.9);
      const pMid = new THREE.Vector3(Math.cos(a) * 0.9, 4.3, Math.sin(a) * 0.9);
      woodParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 3.1, 0), pMid, pEnd]), 6, 0.065, 5, false));
      tips.push(pEnd);
      for (let j = 0; j < 2; j++) {
        const subA = a + (j === 0 ? -0.58 : 0.58);
        const sEnd = pMid.clone().add(new THREE.Vector3(Math.cos(subA) * 1.25, 1.15 + j * 0.55, Math.sin(subA) * 1.25));
        woodParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([pMid, sEnd]), 4, 0.036, 4, false));
        tips.push(sEnd);
      }
    }
    tips.push(new THREE.Vector3(0, 6.7, 0));
    const woodGeo = mergeGeometries(woodParts, false)!;
    woodParts.forEach((p) => p.dispose());

    // Airy volumetric crown clusters built from crossed curved botanical leaf quads around each branch tip!
    const lPos: number[] = [];
    const lUv: number[] = [];
    const lIdx: number[] = [];
    const pushLeafQuad = (center: THREE.Vector3, size: number, rx: number, ry: number, rz: number) => {
      const g = new THREE.PlaneGeometry(size, size, 1, 1);
      g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(center.x, center.y, center.z);
      const pA = g.attributes.position as THREE.BufferAttribute;
      const uA = g.attributes.uv as THREE.BufferAttribute;
      const bv = lPos.length / 3;
      for (let i = 0; i < pA.count; i++) {
        lPos.push(pA.getX(i), pA.getY(i), pA.getZ(i));
        lUv.push(uA.getX(i), uA.getY(i));
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) lIdx.push(bv + g.index.getX(i));
      g.dispose();
    };
    tips.forEach((tip, ti) => {
      for (let k = 0; k < 5; k++) {
        const off = new THREE.Vector3((hash2D(ti, k, 13.1) - 0.5) * 1.35, (hash2D(ti, k, 29.7) - 0.4) * 0.95, (hash2D(ti, k, 41.3) - 0.5) * 1.35);
        pushLeafQuad(tip.clone().add(off), 1.45 + hash2D(ti, k, 61.9) * 0.85, (hash2D(ti, k, 71.3) - 0.5) * 1.1, hash2D(ti, k, 83.2) * Math.PI * 2, (hash2D(ti, k, 97.1) - 0.5) * 0.8);
      }
    });
    const crownGeo = new THREE.BufferGeometry();
    crownGeo.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
    crownGeo.setAttribute('uv', new THREE.Float32BufferAttribute(lUv, 2));
    crownGeo.setIndex(lIdx);
    const nA = new Float32Array(lPos.length);
    const nv = new THREE.Vector3();
    for (let i = 0; i < lPos.length; i += 3) {
      nv.set(lPos[i] * 0.5, Math.max(0.45, (lPos[i + 1] - 3.6) * 0.4 + 0.65), lPos[i + 2] * 0.5).normalize();
      nA[i] = nv.x; nA[i + 1] = nv.y; nA[i + 2] = nv.z;
    }
    crownGeo.setAttribute('normal', new THREE.BufferAttribute(nA, 3));
    return { woodGeo, crownGeo };
  };
  const { woodGeo: bTrunkGeo, crownGeo: bCrownGeo } = buildBroadleafTreeGeos();
  const bTrunkMat = new THREE.MeshStandardMaterial({ color: '#6b6359', roughness: 0.90, metalness: 0.0 });
  const bCrownMat = new THREE.MeshLambertMaterial({ color: '#a8b57c', emissive: '#222b14', emissiveIntensity: 0.24, map: broadleafTex, alphaTest: 0.34, side: THREE.DoubleSide, fog: true });
  attachTreeWindSway(bCrownMat, 0.16);
  const bCrownSnowMat = new THREE.MeshLambertMaterial({ color: '#e6e2da', emissive: '#2c2722', emissiveIntensity: 0.26, map: broadleafSnowTex, alphaTest: 0.32, side: THREE.DoubleSide, fog: true });
  attachTreeWindSway(bCrownSnowMat, 0.11);
  const birchCount = 44;
  const bTrunkInst = new THREE.InstancedMesh(bTrunkGeo, bTrunkMat, birchCount);
  const bCrownInst = new THREE.InstancedMesh(bCrownGeo, bCrownMat, birchCount);
  bCrownInst.userData.skipGTAO = true;
  for (let i = 0; i < birchCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const isShore = i >= 32;
    const tx = isShore ? side * (36 + ((i * 13.7) % 72)) : side * (25 + ((i * 11.3) % 46));
    const tz = isShore ? -98 - ((i * 7.9) % 38) : (Math.abs(tx) < 57.5 ? 20.5 + ((i * 8.3) % 34) : 12.0 + ((i * 9.1) % 38));
    const ty = isShore ? -1.42 : -1.08;
    const sc = 0.72 + ((i * 0.19) % 0.68);
    dummy.position.set(tx, ty, tz);
    dummy.rotation.set(0, i * 1.4, 0);
    dummy.scale.set(sc * 0.96, sc * 1.06, sc * 0.96);
    dummy.updateMatrix();
    bTrunkInst.setMatrixAt(i, dummy.matrix);
    bCrownInst.setMatrixAt(i, dummy.matrix);
    const tint = 0.80 + (i % 4) * 0.08;
    if (i % 3 === 0) sColor.setRGB(tint * 1.04, tint * 0.90, tint * 0.56); // golden alpine larch
    else sColor.setRGB(tint * 0.88, tint * 0.98, tint * 0.68); // fresh silver birch
    bCrownInst.setColorAt(i, sColor);
  }
  bTrunkInst.instanceMatrix.needsUpdate = true;
  bCrownInst.instanceMatrix.needsUpdate = true;
  if (bCrownInst.instanceColor) bCrownInst.instanceColor.needsUpdate = true;
  bTrunkInst.userData.skipGTAO = true;
  bTrunkInst.userData.skipReflector = true;
  bCrownInst.userData.skipReflector = true;
  group.add(bTrunkInst, bCrownInst);

  // 300 Instanced Lakeside Marsh Reeds / Sedge Stalks clustered tightly around rocky shoreline bays (zero open-water toothpicks!)
  const reedCount = 300;
  const reedGeo = new THREE.BoxGeometry(0.032, 0.85, 0.016);
  reedGeo.translate(0, 0.425, 0);
  const reedMat = new THREE.MeshLambertMaterial({ color: '#636d42', side: THREE.DoubleSide, fog: true });
  const reedInst = new THREE.InstancedMesh(reedGeo, reedMat, reedCount);
  reedInst.userData.skipGTAO = true;
  for (let i = 0; i < reedCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const clump = Math.floor(i / 6);
    const cx = side * (36 + ((clump * 13.7) % 88));
    const cz = -98 - ((clump * 9.1) % 34);
    const rx = cx + (hash2D(i, 1, 21.3) - 0.5) * 2.2;
    const rz = cz + (hash2D(i, 2, 43.9) - 0.5) * 2.2;
    const sc = 0.55 + ((i * 0.17) % 0.68);
    dummy.position.set(rx, -1.66, rz);
    dummy.rotation.set((hash2D(i, 1, 7.2) - 0.5) * 0.42, i * 2.1, (hash2D(i, 2, 13.5) - 0.5) * 0.42);
    dummy.scale.set(1, sc, 1);
    dummy.updateMatrix();
    reedInst.setMatrixAt(i, dummy.matrix);
  }
  reedInst.instanceMatrix.needsUpdate = true;
  reedInst.userData.skipReflector = true;
  group.add(reedInst);

  // 140 fractured Alpine granite shoreline boulders with ridged crags, basalt normal map & dark wet skirts!
  const rawRockGeo = new THREE.IcosahedronGeometry(1.0, 3);
  const rawSrPos = rawRockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rawSrPos.count; i++) {
    const rx = rawSrPos.getX(i);
    const ry = rawSrPos.getY(i);
    const rz = rawSrPos.getZ(i);
    const ridge = 1.0 - Math.abs(noise2D(rx * 2.6 + rz * 1.9, ry * 2.8, 31.7) * 2.0 - 1.0);
    const crag = Math.pow(ridge, 1.75);
    const rn = 0.72 + crag * 0.42 + (noise2D(rx * 5.2, rz * 5.2 + ry * 3.4, 71.1) - 0.5) * 0.16;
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
  // Per-vertex height gradient: damp Alpine granite base (#3c434c) -> sunlit Swiss granite (#848c96 -> #adb5be)
  const srPos = shoreRockGeo.attributes.position as THREE.BufferAttribute;
  const srColors = new Float32Array(srPos.count * 3);
  const cWet = new THREE.Color('#3c434c');
  const cDry = new THREE.Color('#848c96');
  const cCap = new THREE.Color('#adb5be');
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
  const shoreRockMap = fTexLoader.load(assetUrl('/pbr/basalt_albedo.webp'));
  shoreRockMap.wrapS = shoreRockMap.wrapT = THREE.RepeatWrapping;
  shoreRockMap.repeat.set(2.5, 2.5);
  shoreRockMap.colorSpace = THREE.SRGBColorSpace;
  shoreRockMap.anisotropy = 4;
  const shoreRockNorm = fTexLoader.load(assetUrl('/pbr/basalt_normal.webp'));
  shoreRockNorm.wrapS = shoreRockNorm.wrapT = THREE.RepeatWrapping;
  shoreRockNorm.repeat.set(2.5, 2.5);
  shoreRockNorm.anisotropy = 4;
  const shoreRockMat = new THREE.MeshStandardMaterial({
    map: shoreRockMap,
    vertexColors: true,
    normalMap: shoreRockNorm,
    normalScale: new THREE.Vector2(2.4, 2.4),
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.18,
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
  shoreRockInst.userData.skipGTAO = true;
  shoreRockInst.userData.skipReflector = true;
  group.add(shoreRockInst);

  // 14 mossy park boulders framing the flanking Beyeler gravel walks & limestone borders
  const parkRockCount = 14;
  const parkRockInst = new THREE.InstancedMesh(shoreRockGeo, shoreRockMat, parkRockCount);
  parkRockInst.userData.skipReflector = true;
  for (let i = 0; i < parkRockCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const idxS = Math.floor(i / 2);
    const rx = side * (23.6 + hash2D(idxS, side + 4, 21.7) * 5.2);
    const rz = 29.8 + idxS * 2.55 + (hash2D(idxS, 9, 51.3) - 0.5) * 1.1;
    const sc = 0.26 + hash2D(i, 3, 66.1) * 0.34;
    dummy.position.set(rx, -1.04 + sc * 0.14, rz);
    dummy.rotation.set(0, hash2D(i, 5, 12.9) * Math.PI * 2, 0);
    dummy.scale.set(sc * 1.25, sc * 0.68, sc);
    dummy.updateMatrix();
    parkRockInst.setMatrixAt(i, dummy.matrix);
    const rt = 0.72 + hash2D(i, 7, 33.4) * 0.24;
    rColor.setRGB(rt * 0.92, rt * 1.0, rt * 0.90);
    parkRockInst.setColorAt(i, rColor);
  }
  parkRockInst.instanceMatrix.needsUpdate = true;
  if (parkRockInst.instanceColor) parkRockInst.instanceColor.needsUpdate = true;
  parkRockInst.userData.skipGTAO = true;
  parkRockInst.userData.skipReflector = true;
  southOutdoorGroup.add(parkRockInst);

  // 7 soaring Alpine birds circling gracefully over the glacial lake (hidden in evening mood)
  const birdCount = 7;
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0.0, 0.0, -0.26,  -0.78, 0.14, 0.18,   0.0, 0.02, 0.16,
    0.0, 0.0, -0.26,   0.0, 0.02, 0.16,    0.78, 0.14, 0.18,
    -0.78, 0.14, 0.18, -1.25, -0.05, 0.36, -0.42, 0.06, 0.22,
    0.78, 0.14, 0.18,  0.42, 0.06, 0.22,   1.25, -0.05, 0.36,
  ], 3));
  birdGeo.computeVertexNormals();
  const birdMat = new THREE.MeshLambertMaterial({ color: '#24262b', side: THREE.DoubleSide, fog: true });
  const birdInst = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  birdInst.userData.skipGTAO = true;
  birdInst.userData.skipReflector = true;
  group.add(birdInst);

  // 6 outdoor plaza butterflies fluttering above planters & fountain border (clear daytime only)
  const plazaBfCount = 6;
  const plazaBfGeo = new THREE.BufferGeometry();
  plazaBfGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0.0, 0.0, 0.0,  -0.06, 0.04, -0.04,  -0.05, 0.01, 0.04,
    0.0, 0.0, 0.0,   0.05, 0.01, 0.04,    0.06, 0.04, -0.04,
  ], 3));
  plazaBfGeo.computeVertexNormals();
  const plazaBfMat = new THREE.MeshBasicMaterial({ color: '#f5e4b8', side: THREE.DoubleSide });
  const plazaBfInst = new THREE.InstancedMesh(plazaBfGeo, plazaBfMat, plazaBfCount);
  plazaBfInst.userData.skipGTAO = true;
  plazaBfInst.userData.skipReflector = true;
  southOutdoorGroup.add(plazaBfInst);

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
  // Two low shoreline mist ribbons seamlessly softening the distant lake-to-hillside horizon cut!
  const shoreMistA = new THREE.Mesh(new THREE.PlaneGeometry(560, 14), mistMat);
  shoreMistA.position.set(0, 3.6, -126);
  shoreMistA.userData.skipGTAO = true;
  const shoreMistB = new THREE.Mesh(new THREE.PlaneGeometry(640, 18), mistMat);
  shoreMistB.position.set(0, 4.4, -188);
  shoreMistB.userData.skipGTAO = true;
  mistRibbon.userData.skipReflector = true;
  shoreMistA.userData.skipReflector = true;
  shoreMistB.userData.skipReflector = true;
  mistRibbon.userData.skipLakeReflector = true;
  shoreMistA.userData.skipLakeReflector = true;
  shoreMistB.userData.skipLakeReflector = true;
  group.add(mistRibbon, shoreMistA, shoreMistB);

  // 48 tiny warm twinkling distant Alpine chalet / lakeside village lights along far shoreline
  const vLightCount = 48;
  const vlPos = new Float32Array(vLightCount * 3);
  for (let i = 0; i < vLightCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    vlPos[i * 3] = side * (36 + hash2D(i, 1, 18.2) * 142);
    vlPos[i * 3 + 1] = 0.6 + hash2D(i, 2, 31.7) * 12.8;
    vlPos[i * 3 + 2] = -138 - hash2D(i, 3, 67.4) * 72;
  }
  const vlGeo = new THREE.BufferGeometry();
  vlGeo.setAttribute('position', new THREE.BufferAttribute(vlPos, 3));
  const vlDotCan = document.createElement('canvas');
  vlDotCan.width = vlDotCan.height = 32;
  const vlCtx = vlDotCan.getContext('2d')!;
  const vlg = vlCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
  vlg.addColorStop(0, 'rgba(255,244,205,1.0)');
  vlg.addColorStop(0.4, 'rgba(255,203,116,0.55)');
  vlg.addColorStop(1, 'rgba(255,180,80,0)');
  vlCtx.fillStyle = vlg; vlCtx.fillRect(0, 0, 32, 32);
  const vlDotTex = new THREE.CanvasTexture(vlDotCan);
  const vlMat = new THREE.PointsMaterial({ color: '#ffcb74', map: vlDotTex, size: 1.15, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending });
  const vlPoints = new THREE.Points(vlGeo, vlMat);
  vlPoints.userData.skipGTAO = true;
  vlPoints.userData.skipReflector = true;
  vlPoints.userData.skipLakeReflector = true;
  group.add(vlPoints);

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
    mountainMat.uniforms.uAlpenglow.value = mood === 'golden' ? 1.0 : mood === 'evening' ? 0.15 : 0.0;
    mistMat.color.set(p.fogColor);
    vlPoints.visible = mood === 'evening';
    vlMat.opacity = mood === 'evening' ? 0.92 : 0.0;
    birdInst.visible = mood !== 'evening';

    lake.update(skyMat.uniforms.uTime.value, sunDir, sunColor, skyHorizon);
    lake.forceNextRender?.();
    fWaterMat.uniforms.uSunDir.value.copy(sunDir);
    fWaterMat.uniforms.uSunColor.value.copy(sunColor);
    fWaterMat.uniforms.uSkyHorizon.value.copy(skyHorizon);
    fWaterMat.uniforms.uSkyZenith.value.copy(skyZenith);
    return { sunDir, sunColor, skyHorizon, skyZenith };
  };

  // South Forecourt Plaza dwarf-pine planters flanking the exterior fountain
  const southMarkC = group.children.length;
  for (const sx of [-15.2, 15.2]) {
    const planter = new THREE.Mesh(planterGeo, copingMat);
    planter.position.set(sx, -0.30, 42.5);
    group.add(planter);
    for (const [ox, sc] of [[-0.5, 0.46], [0.5, 0.36]]) {
      const pt = new THREE.Mesh(spruceGeoFull, spruceGreenMat);
      pt.position.set(sx + ox, -0.02, 42.5);
      pt.rotation.y = sx * 0.25 + ox;
      pt.scale.setScalar(sc);
      pt.userData.skipGTAO = true;
      planterPineMeshes.push(pt);
      const pc = new THREE.Mesh(spruceTrunkGeo, spruceTrunkMat);
      pc.position.set(sx + ox, -0.02, 42.5);
      pc.scale.setScalar(sc * 0.72);
      pc.userData.skipGTAO = true;
      group.add(pt, pc);
    }
  }

  // Outdoor Weather Particles (1,600 fine delicate depth-varied snowflakes / fireflies!)
  moveRange(southMarkC, southOutdoorGroup);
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
  wg.addColorStop(0, 'rgba(255,255,255,0.58)');
  wg.addColorStop(0.4, 'rgba(255,255,255,0.24)');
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
  weatherPoints.userData.skipReflector = true;
  weatherPoints.userData.skipLakeReflector = true;
  group.add(weatherPoints);
  southOutdoorGroup.traverse((o) => { o.userData.skipLakeReflector = true; });
  southOutdoorGroup.userData.skipLakeReflector = true;
  group.add(northPierGroup, southOutdoorGroup, extDomeGroup);

  let weatherMode: WeatherMode = 'clear';
  let currentMoodKey: LightingMood = 'morning';
  let allowPlazaButterflies = true;

  const applyWeatherVisuals = () => {
    const isSnow = weatherMode === 'snow';
    weatherPoints.visible = isSnow;
    snowTrimGroup.visible = isSnow;
    plazaBfInst.visible = allowPlazaButterflies && weatherMode === 'clear' && currentMoodKey !== 'evening';
    mountainMat.uniforms.uSnowAmount.value = isSnow ? 1.0 : 0.0;
    bollardGlowMat.emissiveIntensity = (currentMoodKey === 'morning' && weatherMode === 'clear') ? 0.35 : 1.5;
    const activeSpruceMat = isSnow ? spruceSnowMat : spruceGreenMat;
    spruceInst.material = activeSpruceMat;
    spruceInstFull.material = activeSpruceMat;
    bCrownInst.material = isSnow ? bCrownSnowMat : bCrownMat;
    boatSnowGroup.visible = isSnow && !boatUndocked;
    for (let i = 0; i < planterPineMeshes.length; i++) {
      planterPineMeshes[i].material = activeSpruceMat;
    }
    if (isSnow) {
      pierWoodMat.map = pierSnowTex;
      pierWoodMat.roughnessMap = pierSnowRoughTex;
      pierWoodMat.normalMap = pierSnowNormalTex;
      pierWoodMat.normalScale.set(0.22, 0.22);
      pierWoodMat.clearcoat = 0.0;
      pierWoodMat.needsUpdate = true;
      if (currentMoodKey === 'evening') {
        weatherMat.color.set('#ffd675');
        weatherMat.size = 0.22;
        weatherMat.opacity = 0.84;
        weatherMat.blending = THREE.AdditiveBlending;
      } else {
        weatherMat.color.set('#f4f8ff');
        weatherMat.size = 0.14;
        weatherMat.opacity = 0.68;
        weatherMat.blending = THREE.NormalBlending;
      }
      weatherMat.needsUpdate = true;
    } else {
      pierWoodMat.map = pierTex;
      pierWoodMat.roughnessMap = null;
      pierWoodMat.normalMap = pierClearNormalTex;
      pierWoodMat.normalScale.set(0.48, 0.48);
      pierWoodMat.clearcoat = 0.14;
      pierWoodMat.needsUpdate = true;
    }
  };

  let curSunDir = new THREE.Vector3(...MOOD_PRESETS.morning.sunDir).normalize();
  let curSunCol = new THREE.Color(MOOD_PRESETS.morning.sunColor);
  let curHorizon = new THREE.Color(MOOD_PRESETS.morning.skyHorizon);
  let lastEnvTime = 0;
  let boatHeave = 0;
  let boatRoll = 0;
  let boatPitch = 0;
  let fountainScale = 1.0;

  return {
    group,
    lake,
    interactables,
    setCallbacks: (cbs) => {
      if (cbs.onSfx) onEnvSfx = cbs.onSfx;
      if (cbs.onBoardBoat) onBoardBoat = cbs.onBoardBoat;
      if (cbs.onUseTelescope) onUseTelescope = cbs.onUseTelescope;
    },
    getBoatTransform: () => ({ x: boatX, y: boatBasePos.y, z: boatZ, yaw: boatYaw, heave: boatHeave, roll: boatRoll, pitch: boatPitch }),
    updateBoatControl: (dt: number, fwd: number, turn: number, inBoat: boolean) => {
      boatOccupied = inBoat;
      if (!inBoat) {
        isRowingActive = false;
        return;
      }
      const cDt = Math.max(0, Math.min(0.05, dt));
      const rowing = Math.abs(fwd) > 0.05 || Math.abs(turn) > 0.05;
      isRowingActive = rowing;
      if (rowing) {
        boatUndocked = true;
        oarPhase += cDt * (3.6 + Math.abs(fwd) * 1.4);
      }
      const targetTurn = -turn * 1.25;
      boatTurnVel = THREE.MathUtils.lerp(boatTurnVel, targetTurn, Math.min(1, cDt * 4.2));
      boatYaw += boatTurnVel * cDt;

      const accel = fwd * 4.6;
      boatVel += accel * cDt;
      boatVel *= Math.exp(-cDt * 1.85);
      boatVel = THREE.MathUtils.clamp(boatVel, -2.1, 4.2);

      // Boat bow faces local -Z; yaw rotates around +Y
      const nextX = THREE.MathUtils.clamp(boatX - Math.sin(boatYaw) * boatVel * cDt, -36, 36);
      const nextZ = THREE.MathUtils.clamp(boatZ - Math.cos(boatYaw) * boatVel * cDt, -112, -53);

      // Push cleanly outside wooden pier footprint (|x| < 3.45 && z > -65.2)
      if (Math.abs(nextX) < 3.45 && nextZ > -65.2) {
        if (Math.abs(boatX) >= 3.45) {
          boatX = boatX < 0 ? -3.45 : 3.45;
          boatZ = nextZ;
        } else {
          boatX = nextX;
          boatZ = -65.2;
        }
        boatVel *= 0.25;
      } else {
        boatX = nextX;
        boatZ = nextZ;
      }

      boatGroup.position.set(boatX, boatBasePos.y + boatHeave, boatZ);
      boatGroup.rotation.set(boatPitch, boatYaw, boatRoll - boatTurnVel * 0.06);
      boatHit.position.set(boatX, boatBasePos.y + 0.35, boatZ);
      boatHit.rotation.y = boatYaw;
    },
    resetBoatToPier: () => {
      boatX = boatBasePos.x;
      boatZ = boatBasePos.z;
      boatYaw = boatBaseYaw;
      boatVel = 0;
      boatTurnVel = 0;
      boatUndocked = false;
      boatOccupied = false;
      isRowingActive = false;
      oarPhase = 0;
      leftOarPivot.rotation.set(0.04, 0.12, 0);
      rightOarPivot.rotation.set(0.04, -0.12, 0);
      boatWakeMesh.visible = false;
      boatWakeMat.opacity = 0;
      boatGroup.position.set(boatX, boatBasePos.y + boatHeave, boatZ);
      boatGroup.rotation.set(boatPitch, boatYaw, boatRoll);
      boatHit.position.set(boatX, boatBasePos.y + 0.35, boatZ);
      boatHit.rotation.y = boatYaw;
      updateMooringRope(boatHeave, boatRoll, boatPitch);
    },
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
    setQualityTier: (preset: QualityPreset) => {
      const profile = TIER_PROFILES[preset];
      weatherGeo.setDrawRange(0, Math.max(1, Math.floor(weatherCount * profile.weatherRatio)));
      allowPlazaButterflies = profile.showPlazaButterflies;
      plazaBfInst.visible = allowPlazaButterflies && weatherMode === 'clear' && currentMoodKey !== 'evening';
      curbDebrisInst.visible = profile.showMicroDecor;
      lake.setMirrorConfig?.(profile.lakeMirrorEnabled, profile.lakeUpdateInterval);
    },
    updateVisibility: (camX: number, camZ: number, camY = 0) => {
      const inSouthView = camZ > 17.5 || (camY > 4.2 && Math.abs(camX) < 16.0);
      const inNorthView = camZ < -14.0;
      const isOutdoors = camZ > 24.4 || camZ < -36.5;
      southOutdoorGroup.visible = inSouthView;
      northPierGroup.visible = inNorthView;
      extDomeGroup.visible = isOutdoors;
      lake.setMirrorActive?.(camZ <= -10.0);
    },
    forceLakeReflectorRefresh: () => {
      lake.forceNextRender?.();
    },
    update: (time: number) => {
      const dt = Math.max(0, Math.min(0.05, time - lastEnvTime));
      lastEnvTime = time;
      skyMat.uniforms.uTime.value = time;
      treeTimeUniform.value = time;
      boatSnowGroup.visible = weatherMode === 'snow' && !boatUndocked;
      lake.update(time, curSunDir, curSunCol, curHorizon);
      // Gentle Wooden Alpine Rowboat wave heave/roll + live mooring rope & oar rowing stroke
      boatHeave = Math.sin(time * 1.15) * 0.048 + Math.sin(time * 2.1) * 0.015;
      boatRoll = Math.sin(time * 0.92 + 0.6) * 0.036;
      boatPitch = Math.cos(time * 1.08) * 0.022;
      boatGroup.position.set(boatX, boatBasePos.y + boatHeave, boatZ);
      boatGroup.rotation.set(boatPitch, boatYaw, boatRoll - boatTurnVel * 0.06);
      updateMooringRope(boatHeave, boatRoll, boatPitch);
      if (isRowingActive) {
        const sweep = Math.sin(oarPhase) * 0.26;
        const dip = -0.20 + Math.cos(oarPhase) * 0.10;
        // Right-hand rule around +Y: +rotY swings left oar blade OUT (-X), -rotY swings right oar blade OUT (+X)!
        leftOarPivot.rotation.set(dip, 0.62 - sweep, 0);
        rightOarPivot.rotation.set(dip, -0.62 + sweep, 0);
      } else if (boatOccupied) {
        // Ready-to-row outward stance: negative X drops -Z blades toward water & lifts grips cleanly above middle thwart!
        leftOarPivot.rotation.x = THREE.MathUtils.lerp(leftOarPivot.rotation.x, -0.22, Math.min(1, dt * 4));
        leftOarPivot.rotation.y = THREE.MathUtils.lerp(leftOarPivot.rotation.y, 0.56, Math.min(1, dt * 4));
        rightOarPivot.rotation.x = THREE.MathUtils.lerp(rightOarPivot.rotation.x, -0.22, Math.min(1, dt * 4));
        rightOarPivot.rotation.y = THREE.MathUtils.lerp(rightOarPivot.rotation.y, -0.56, Math.min(1, dt * 4));
      } else {
        leftOarPivot.rotation.x = THREE.MathUtils.lerp(leftOarPivot.rotation.x, 0.04, Math.min(1, dt * 4));
        leftOarPivot.rotation.y = THREE.MathUtils.lerp(leftOarPivot.rotation.y, 0.12, Math.min(1, dt * 4));
        rightOarPivot.rotation.x = THREE.MathUtils.lerp(rightOarPivot.rotation.x, 0.04, Math.min(1, dt * 4));
        rightOarPivot.rotation.y = THREE.MathUtils.lerp(rightOarPivot.rotation.y, -0.12, Math.min(1, dt * 4));
      }
      if (boatUndocked && Math.abs(boatVel) > 0.15) {
        boatWakeMesh.visible = true;
        boatWakeMesh.position.set(boatX + Math.sin(boatYaw) * 1.55, -1.56, boatZ + Math.cos(boatYaw) * 1.55);
        const wPulse = (time * 1.1) % 1.0;
        boatWakeMesh.scale.setScalar(0.8 + wPulse * 1.6);
        boatWakeMat.opacity = (1 - wPulse) * Math.min(0.28, Math.abs(boatVel) * 0.08);
      } else {
        boatWakeMesh.visible = false;
        boatWakeMat.opacity = 0;
      }
      // 7 soaring Alpine birds circling gently over the lake
      if (birdInst.visible) {
        for (let i = 0; i < birdCount; i++) {
          const spd = 0.075 + (i % 3) * 0.018;
          const ph = time * spd + i * 0.95;
          const rx = 44 + (i % 4) * 15;
          const rz = 26 + (i % 3) * 11;
          const bx = Math.cos(ph) * rx + Math.sin(ph * 0.5) * 14;
          const bz = -118 + Math.sin(ph) * rz;
          const by = 19 + (i % 4) * 3.8 + Math.sin(ph * 1.7) * 2.2;
          const vx = -Math.sin(ph) * rx + Math.cos(ph * 0.5) * 7;
          const vz = Math.cos(ph) * rz;
          dummy.position.set(bx, by, bz);
          dummy.rotation.set(0, Math.atan2(-vx, -vz), Math.sin(ph) * 0.24);
          const wingBeat = 0.92 + Math.sin(time * (2.6 + (i % 3) * 0.5) + i * 1.9) * 0.18;
          const sc = 0.85 + (i % 3) * 0.22;
          dummy.scale.set(sc * wingBeat, sc, sc);
          dummy.updateMatrix();
          birdInst.setMatrixAt(i, dummy.matrix);
        }
        birdInst.instanceMatrix.needsUpdate = true;
      }
      // 6 fluttering outdoor plaza butterflies above planters & fountain
      if (plazaBfInst.visible) {
        for (let i = 0; i < plazaBfCount; i++) {
          const a = time * (0.42 + (i % 3) * 0.14) + i * 1.2;
          const side = i % 2 === 0 ? -1 : 1;
          const bx = side * (8.2 + Math.sin(a * 0.8) * 5.2);
          const bz = 34.5 + Math.cos(a * 0.65) * 6.5;
          const by = 0.65 + (i % 3) * 0.38 + Math.sin(time * 2.8 + i * 2.1) * 0.35;
          const flap = 0.28 + Math.abs(Math.sin(time * 16.0 + i * 1.7)) * 0.95;
          dummy.position.set(bx, by, bz);
          dummy.rotation.set(0, a + Math.PI * 0.5, 0);
          dummy.scale.set(flap, 1.0, 1.0);
          dummy.updateMatrix();
          plazaBfInst.setMatrixAt(i, dummy.matrix);
        }
        plazaBfInst.instanceMatrix.needsUpdate = true;
      }
      // Gentle wind ripple on South Forecourt museum banners
      for (let fi = 0; fi < flagMeshes.length; fi++) {
        flagMeshes[fi].rotation.y = Math.sin(time * 1.45 + fi * 1.7) * 0.14;
      }
      // Smooth fountain jet valve fade
      fountainScale = THREE.MathUtils.lerp(fountainScale, fountainActive ? 1.0 : 0.0, Math.min(1, dt * 4.5));
      fStreamGroup.visible = fountainScale > 0.02;
      fStreamGroup.scale.set(1, Math.max(0.01, fountainScale), 1);
      fDrops.visible = fountainScale > 0.05;
      // Coin toss parabolic flight + water impact splash & ripple
      if (flyingCoin) {
        flyingCoin.t += dt / 0.75;
        const p = Math.min(1, flyingCoin.t);
        flyingCoin.mesh.position.lerpVectors(flyingCoin.start, flyingCoin.end, p);
        flyingCoin.mesh.position.y += Math.sin(p * Math.PI) * 1.55;
        flyingCoin.mesh.rotation.x += dt * 18;
        flyingCoin.mesh.rotation.z += dt * 11;
        if (p >= 1) {
          flyingCoin.mesh.rotation.set(0, Math.random() * Math.PI, 0);
          flyingCoin.mesh.position.y = -0.34;
          settledCoins.push(flyingCoin.mesh);
          if (settledCoins.length > 12) {
            const old = settledCoins.shift()!;
            group.remove(old);
          }
          coinSplashRing.position.set(flyingCoin.end.x, -0.288, flyingCoin.end.z);
          coinSplashT = 0;
          fSplashBurstVel.length = 0;
          const bAttr = fSplashBurstGeo.attributes.position as THREE.BufferAttribute;
          const bArr = bAttr.array as Float32Array;
          for (let i = 0; i < 18; i++) {
            const a = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
            const sp = 0.55 + Math.random() * 0.85;
            fSplashBurstVel.push(new THREE.Vector3(Math.cos(a) * sp, 1.5 + Math.random() * 1.1, Math.sin(a) * sp));
            bArr[i * 3] = flyingCoin.end.x;
            bArr[i * 3 + 1] = -0.28;
            bArr[i * 3 + 2] = flyingCoin.end.z;
          }
          bAttr.needsUpdate = true;
          flyingCoin = null;
          onEnvSfx?.('splash');
        }
      }
      if (coinSplashT >= 0) {
        coinSplashT += dt;
        const cp = coinSplashT / 0.85;
        if (cp >= 1) {
          coinSplashT = -1;
          coinSplashRingMat.opacity = 0;
          (fSplashBurstPts.material as THREE.PointsMaterial).opacity = 0;
        } else {
          coinSplashRing.scale.setScalar(1 + cp * 8.5);
          coinSplashRingMat.opacity = (1 - cp) * 0.72;
          const bAttr = fSplashBurstGeo.attributes.position as THREE.BufferAttribute;
          const bArr = bAttr.array as Float32Array;
          for (let i = 0; i < fSplashBurstVel.length; i++) {
            const v = fSplashBurstVel[i];
            bArr[i * 3] += v.x * dt;
            bArr[i * 3 + 1] += v.y * dt;
            bArr[i * 3 + 2] += v.z * dt;
            v.y -= 5.8 * dt;
          }
          bAttr.needsUpdate = true;
          (fSplashBurstPts.material as THREE.PointsMaterial).opacity = (1 - cp) * 0.85;
        }
      }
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
      const fAttr = fDropGeo.attributes.position as THREE.BufferAttribute;
      const fArr = fAttr.array as Float32Array;
      for (let i = 0; i < fDropCount; i++) {
        const ang = fDropSeeds[i * 2];
        const phase = (fDropSeeds[i * 2 + 1] + time * 1.1) % 1.0;
        if (i < 70) {
          // Upper bowl splash mist puff hovering softly around jet impact ring
          const rad = 0.66 + phase * 0.28;
          const yMist = 0.53 + Math.sin(phase * Math.PI) * 0.22;
          fArr[i * 3] = Math.cos(ang) * rad;
          fArr[i * 3 + 1] = yMist;
          fArr[i * 3 + 2] = 38.5 + Math.sin(ang) * rad;
        } else {
          // Lower basin aerated splash ring mist
          const rad = 1.24 + phase * 0.34;
          const yMist = -0.28 + Math.sin(phase * Math.PI) * 0.24;
          fArr[i * 3] = Math.cos(ang) * rad;
          fArr[i * 3 + 1] = yMist;
          fArr[i * 3 + 2] = 38.5 + Math.sin(ang) * rad;
        }
      }
      fAttr.needsUpdate = true;
      fRipple.scale.setScalar(0.94 + Math.sin(time * 2.2) * 0.08);
      fRippleOuter.scale.setScalar(0.96 + Math.cos(time * 1.7) * 0.07);
      fWaterMat.uniforms.uTime.value = time;
    },
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      mountainMat.dispose();
      ridgeGeos.forEach((g) => g.dispose());
      terraceGeo.dispose();
      terraceBaseGeo.dispose();
      parapetSideGeo.dispose();
      copingSideGeo.dispose();
      topRailSideGeo.dispose();
      weatherGeo.dispose();
      weatherMat.dispose();
      wDotTex.dispose();
      fDropGeo.dispose();
      fDropTex.dispose();
      fDropMat.dispose();
      fWaterNormalTex.dispose();
      fWaterDepthTex.dispose();
      fWaterMat.dispose();
      fStreamMat.dispose();
      fRippleMat.dispose();
      fRippleOuterMat.dispose();
      fImpactRingMat.dispose();
      fBowlFoamMat.dispose();
      fRingMat.dispose();
      fGrateTex.dispose();
      fDrainRingMat.dispose();
      fDrainRingGeo.dispose();
      lawnNormTex.dispose();
      plazaInlayMat.dispose();
      fluteGrooveMat.dispose();
      stairDrainGeo.dispose();
      welTex.dispose();
      curbDebrisGeo.dispose();
      curbDebrisMat.dispose();
      fExtraGeos.forEach((g) => g.dispose());
      postGeo.dispose();
      terraceMat.dispose();
      pNormTex.dispose();
      copingMat.dispose();
      bronzeRailMat.dispose();
      planterGeo.dispose();
      spruceBoughGreenTex.dispose();
      spruceBoughSnowTex.dispose();
      pierSnowNormalTex.dispose();
      pierClearNormalTex.dispose();
      shoreRockMap.dispose();
      shoreRockNorm.dispose();
      spruceTrunkMat.dispose();
      spruceTrunkGeo.dispose();
      domeNorm.dispose();
      lawnTex.dispose();
      spruceGeoTall.dispose();
      spruceGeoFull.dispose();
      spruceGreenMat.dispose();
      spruceSnowMat.dispose();
      broadleafTex.dispose();
      broadleafSnowTex.dispose();
      bCrownGeo.dispose();
      bCrownSnowMat.dispose();
      boatWoodTex.dispose();
      boatWoodNorm.dispose();
      mistTex.dispose();
      mistGeo.dispose();
      mistMat.dispose();
      plazaExtraTex.forEach((t) => t.dispose());
      ropeMat.dispose();
      ironMat.dispose();
      wheelGuardGeo.dispose();
      cleatGeos.forEach((g) => g.dispose());
      pkTex.dispose();
      pkMat.dispose();
      pkGeo.dispose();
      telBrassMat.dispose();
      boatWoodMat.dispose();
      boatTrimMat.dispose();
      boatThwartMat.dispose();
      oarAshMat.dispose();
      oarGripMat.dispose();
      boatExtraGeos.forEach((g) => g.dispose());
      boatWakeGeo.dispose();
      boatWakeMat.dispose();
      hullGeo.dispose();
      gunwaleGeo.dispose();
      moorSegGeo.dispose();
      gravelMat.dispose();
      parkWalkGeo.dispose();
      parkWallGeo.dispose();
      parkCapGeo.dispose();
      shoreRockGeo.dispose();
      shoreRockMat.dispose();
      birdGeo.dispose();
      birdMat.dispose();
      plazaBfGeo.dispose();
      plazaBfMat.dispose();
      wetTex.dispose();
      wetApronGeo.dispose();
      wetApronMat.dispose();
      coinGeo.dispose();
      coinMat.dispose();
      coinSplashRingGeo.dispose();
      coinSplashRingMat.dispose();
      fSplashBurstGeo.dispose();
      soilMat.dispose();
      flagTexes.forEach((t) => t.dispose());
      outSteleTex.dispose();
      extSconceGlowMat.dispose();
      bTrunkGeo.dispose();
      bTrunkMat.dispose();
      bCrownMat.dispose();
      reedGeo.dispose();
      reedMat.dispose();
      vlGeo.dispose();
      vlDotTex.dispose();
      vlMat.dispose();
      shoreMistA.geometry.dispose();
      shoreMistB.geometry.dispose();
      lake.dispose();
    },
  };
}
