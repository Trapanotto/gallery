import * as THREE from 'three';
import { createAlpineLakeSurface, type AnimatedWaterSurface } from './water.ts';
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
    sunDir: [0.66, 0.42, -0.62],
    sunColor: '#fff2d8',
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
        float sA = mFbm(vec2(vWorldPos.x * 0.06, vWorldPos.y * 0.22 + vWorldPos.z * 0.04));
        float sB = mFbm(vec2(vWorldPos.x * 0.06 + 1.4, vWorldPos.y * 0.22 + vWorldPos.z * 0.04));
        float sC = mFbm(vec2(vWorldPos.x * 0.06, vWorldPos.y * 0.22 + vWorldPos.z * 0.04 + 1.4));
        vec3 microPerturb = vec3((sB - sA) * 0.65, (sC - sA) * 0.28, (sC - sB) * 0.65);
        vec3 N = normalize(baseN + microPerturb);

        float slope = 1.0 - clamp(N.y, 0.0, 1.0);
        float elev = vWorldPos.y;
        float texN = mFbm(vWorldPos.xz * 0.085);
        float canopyTex = mFbm(vWorldPos.xz * 0.42);
        float strata = sin(vWorldPos.y * 0.72 + texN * 4.5) * 0.5 + 0.5;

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

  // Near exterior stone terrace extending smoothly beyond the Belvedere panoramic window (with dark paver joints!)
  const pCan = document.createElement('canvas');
  pCan.width = pCan.height = 256;
  const pCtx = pCan.getContext('2d')!;
  pCtx.fillStyle = '#8b8378';
  pCtx.fillRect(0, 0, 256, 256);
  pCtx.strokeStyle = '#5e5952';
  pCtx.lineWidth = 3;
  for (let gx = 0; gx < 256; gx += 64) {
    pCtx.beginPath(); pCtx.moveTo(gx, 0); pCtx.lineTo(gx, 256); pCtx.stroke();
    pCtx.beginPath(); pCtx.moveTo(0, gx); pCtx.lineTo(256, gx); pCtx.stroke();
  }
  const pTex = new THREE.CanvasTexture(pCan);
  pTex.colorSpace = THREE.SRGBColorSpace;
  pTex.wrapS = pTex.wrapT = THREE.RepeatWrapping;
  pTex.repeat.set(9, 3);
  const terraceMat = new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.88, metalness: 0.02 });
  const copingMat = new THREE.MeshStandardMaterial({ color: '#3b3935', roughness: 0.68, metalness: 0.08 });
  const bronzeRailMat = new THREE.MeshStandardMaterial({ color: '#1f1d1a', metalness: 0.82, roughness: 0.36 });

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

  // Stone descending steps onto Smoked-Larch Wooden Alpine Pier (Holzsteg, z in [-64.0, -50.8], y = -0.85)
  const pierWoodMat = new THREE.MeshStandardMaterial({ color: '#6b533b', roughness: 0.82, metalness: 0.02 });
  const pilingMat = new THREE.MeshStandardMaterial({ color: '#332920', roughness: 0.92, metalness: 0.0 });
  const bollardGlowMat = new THREE.MeshStandardMaterial({ color: '#ffdfaa', emissive: '#ffbc6b', emissiveIntensity: 1.4, roughness: 0.3 });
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
  for (const [px, pz] of [[-2.35, -52.5], [2.35, -52.5], [-2.35, -57.5], [2.35, -57.5], [-2.35, -63.2], [2.35, -63.2]]) {
    const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.8, 12), pilingMat);
    pile.position.set(px, -2.0, pz);
    group.add(pile);
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.72, 12), bronzeRailMat);
    bollard.position.set(px, -0.49, pz);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.12, 12), bollardGlowMat);
    lamp.position.set(px, -0.18, pz);
    group.add(bollard, lamp);
  }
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
  // Subtle exterior ground extending seamlessly behind plaza so zero void peeks past edges
  const outerLawn = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 260),
    new THREE.MeshStandardMaterial({ color: '#3b4a34', roughness: 0.96, metalness: 0.0 }),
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

  // Exterior Museum Facade Framing Piers & Limestone Wing Cladding flanking South Entry
  const facadeMat = new THREE.MeshStandardMaterial({ color: '#c8bcab', roughness: 0.78, metalness: 0.02 });
  for (const sx of [-11.5, -5.2, 5.2, 11.5]) {
    const fPier = new THREE.Mesh(new THREE.BoxGeometry(1.1, 6.2, 1.1), facadeMat);
    fPier.position.set(sx, 2.8, 26.2);
    fPier.castShadow = true;
    fPier.receiveShadow = true;
    group.add(fPier);
  }
  const facadeLintel = new THREE.Mesh(new THREE.BoxGeometry(24.6, 1.2, 1.6), facadeMat);
  facadeLintel.position.set(0, 6.1, 26.0);
  group.add(facadeLintel);
  // Warm limestone flanking wing return walls masking dark interior backsides from the South Plaza
  for (const sx of [-24.0, 24.0]) {
    const wingFacade = new THREE.Mesh(new THREE.BoxGeometry(16.0, 11.6, 0.4), facadeMat);
    wingFacade.position.set(sx, 5.2, 14.32);
    group.add(wingFacade);
  }
  // Exterior South Museum Frieze Sign
  const extCan = document.createElement('canvas');
  extCan.width = 1024;
  extCan.height = 128;
  const ectx = extCan.getContext('2d')!;
  ectx.fillStyle = '#c8bcab';
  ectx.fillRect(0, 0, 1024, 128);
  ectx.fillStyle = '#2d261e';
  ectx.font = '500 56px "Cormorant Garamond", Georgia, serif';
  ectx.textAlign = 'center';
  ectx.textBaseline = 'middle';
  ectx.fillText('KUNSTHALLE   TRAPANOTTO', 512, 66);
  const extTex = new THREE.CanvasTexture(extCan);
  extTex.colorSpace = THREE.SRGBColorSpace;
  const extSign = new THREE.Mesh(
    new THREE.PlaneGeometry(11.0, 1.1),
    new THREE.MeshStandardMaterial({ map: extTex, roughness: 0.7 }),
  );
  extSign.position.set(0, 6.1, 26.82);
  group.add(extSign);

  // Sculpted Exterior Forecourt Plaza Fountain (x=0, z=38.5)
  const fRing = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.28, 16, 56), copingMat);
  fRing.rotation.x = Math.PI / 2;
  fRing.position.set(0, -0.34, 38.5);
  const fWater = new THREE.Mesh(
    new THREE.CircleGeometry(3.18, 48),
    new THREE.MeshPhysicalMaterial({ color: '#1b404d', roughness: 0.12, metalness: 0.18, envMapIntensity: 1.4 }),
  );
  fWater.rotation.x = -Math.PI / 2;
  fWater.position.set(0, -0.30, 38.5);
  const fSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.36, 1.45, 24), bronzeRailMat);
  fSpire.position.set(0, 0.15, 38.5);
  const fJet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.14, 1.3, 12),
    new THREE.MeshBasicMaterial({ color: '#d4eef7', transparent: true, opacity: 0.55 }),
  );
  fJet.position.set(0, 1.45, 38.5);
  group.add(fRing, fWater, fSpire, fJet);

  // Plaza warm bronze bollard lanterns flanking grand steps
  for (const bx of [-10.8, 10.8, -16.8, 16.8]) {
    const pb = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.10, 0.85, 12), bronzeRailMat);
    pb.position.set(bx, -0.18, 32.0);
    const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.14, 12), bollardGlowMat);
    pl.position.set(bx, 0.20, 32.0);
    group.add(pb, pl);
  }

  // Feathery alpha-cutout Alpine spruce conifer card atlas (NO naked smooth cones!)
  const spruceCan = document.createElement('canvas');
  spruceCan.width = 256;
  spruceCan.height = 384;
  const spCtx = spruceCan.getContext('2d')!;
  spCtx.clearRect(0, 0, 256, 384);
  // Subtle dark central trunk
  spCtx.fillStyle = '#2d251d';
  spCtx.fillRect(123, 42, 10, 340);
  // Layered lush drooping spruce boughs with irregular jagged needle silhouettes & sunlit tips
  const boughTiers = 15;
  for (let t = 0; t < boughTiers; t++) {
    const tf = t / (boughTiers - 1);
    const y = 34 + tf * 296;
    const halfW = 18 + Math.pow(tf, 0.78) * 104;
    const shade = 0.72 + (1 - tf) * 0.35;
    spCtx.fillStyle = `rgb(${Math.round(28 * shade)},${Math.round(54 * shade)},${Math.round(33 * shade)})`;
    // Thick, overlapping lower dark needle tier
    spCtx.beginPath();
    spCtx.moveTo(128, y - 28);
    const steps = 11;
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      const bx = 128 + halfW * f;
      const droop = Math.sin(f * Math.PI * 0.65) * 30 + ((s % 2 === 0) ? 12 : -3);
      spCtx.lineTo(bx, y + droop);
    }
    spCtx.lineTo(128, y + 30);
    for (let s = steps; s >= 1; s--) {
      const f = s / steps;
      const bx = 128 - halfW * f;
      const droop = Math.sin(f * Math.PI * 0.65) * 30 + ((s % 2 === 0) ? 12 : -3);
      spCtx.lineTo(bx, y + droop);
    }
    spCtx.closePath();
    spCtx.fill();

    // Secondary lighter overlapping needle tufts for fuller evergreen crown volume
    const hiShade = shade * 1.26;
    spCtx.fillStyle = `rgb(${Math.round(32 * hiShade)},${Math.round(62 * hiShade)},${Math.round(37 * hiShade)})`;
    spCtx.beginPath();
    spCtx.moveTo(128, y - 24);
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      const bx = 128 + halfW * 0.88 * f;
      const droop = Math.sin(f * Math.PI * 0.62) * 20 + ((s % 2 === 0) ? 6 : -5);
      spCtx.lineTo(bx, y + droop - 2);
    }
    spCtx.lineTo(128, y + 18);
    for (let s = steps; s >= 1; s--) {
      const f = s / steps;
      const bx = 128 - halfW * 0.88 * f;
      const droop = Math.sin(f * Math.PI * 0.62) * 20 + ((s % 2 === 0) ? 6 : -5);
      spCtx.lineTo(bx, y + droop - 2);
    }
    spCtx.closePath();
    spCtx.fill();
  }
  const spruceTex = new THREE.CanvasTexture(spruceCan);
  spruceTex.colorSpace = THREE.SRGBColorSpace;
  spruceTex.anisotropy = 4;

  const spruceCardGeo = (() => {
    const g1 = new THREE.PlaneGeometry(5.6, 8.8);
    g1.translate(0, 4.4, 0);
    const g2 = new THREE.PlaneGeometry(5.6, 8.8);
    g2.rotateY(Math.PI / 2);
    g2.translate(0, 4.4, 0);
    // Manual lightweight crossed-card merge (zero extra imports!)
    const pos1 = g1.attributes.position.array as Float32Array;
    const pos2 = g2.attributes.position.array as Float32Array;
    const uv1 = g1.attributes.uv.array as Float32Array;
    const uv2 = g2.attributes.uv.array as Float32Array;
    const n1 = g1.attributes.normal.array as Float32Array;
    const n2 = g2.attributes.normal.array as Float32Array;
    const merged = new THREE.BufferGeometry();
    const pos = new Float32Array(pos1.length + pos2.length);
    pos.set(pos1, 0); pos.set(pos2, pos1.length);
    const uvs = new Float32Array(uv1.length + uv2.length);
    uvs.set(uv1, 0); uvs.set(uv2, uv1.length);
    const norms = new Float32Array(n1.length + n2.length);
    norms.set(n1, 0); norms.set(n2, n1.length);
    const idx1 = g1.index!.array;
    const idx2 = g2.index!.array;
    const vertOff = pos1.length / 3;
    const indices = new Uint16Array(idx1.length + idx2.length);
    indices.set(idx1, 0);
    for (let i = 0; i < idx2.length; i++) indices[idx1.length + i] = idx2[i] + vertOff;
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    merged.setAttribute('normal', new THREE.BufferAttribute(norms, 3));
    merged.setIndex(new THREE.BufferAttribute(indices, 1));
    g1.dispose();
    g2.dispose();
    return merged;
  })();

  const spruceCardMat = new THREE.MeshStandardMaterial({
    map: spruceTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });

  // Twin dark-stone architectural terrace planters with feathery dwarf alpine pines flanking the vista
  const planterGeo = new THREE.BoxGeometry(2.4, 0.65, 1.4);
  for (const sx of [-10.8, 10.8]) {
    const planter = new THREE.Mesh(planterGeo, copingMat);
    planter.position.set(sx, 0.28, -46.8);
    group.add(planter);
    for (const [ox, sc] of [[-0.52, 0.38], [0.55, 0.30]]) {
      const pt = new THREE.Mesh(spruceCardGeo, spruceCardMat);
      pt.position.set(sx + ox, 0.56, -46.8);
      pt.rotation.y = sx * 0.3 + ox;
      pt.scale.setScalar(sc);
      pt.userData.skipGTAO = true;
      group.add(pt);
    }
  }

  // Instanced feathery Alpine Spruce/Pine silhouettes lining the foreground & mid-distance lakeshores (~340 trees!)
  const spruceCount = 340;
  const spruceInst = new THREE.InstancedMesh(spruceCardGeo, spruceCardMat, spruceCount);
  const dummy = new THREE.Object3D();
  const sColor = new THREE.Color();
  for (let i = 0; i < spruceCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tx = side * (42 + ((i * 17.3) % 148));
    const tz = -108 - ((i * 9.7) % 62);
    const sc = 0.85 + ((i * 0.37) % 1.15);
    const shoreElev = -1.2 + Math.max(0, (Math.abs(tx) - 42) * 0.14);
    dummy.position.set(tx, shoreElev, tz);
    dummy.rotation.set(0, i * 1.13, 0);
    dummy.scale.set(sc * 0.92, sc * (0.98 + (i % 3) * 0.16), sc * 0.92);
    dummy.updateMatrix();
    spruceInst.setMatrixAt(i, dummy.matrix);
    const shade = 0.78 + ((i * 0.19) % 0.38);
    sColor.setRGB(shade * 0.92, shade * 1.0, shade * 0.92);
    spruceInst.setColorAt(i, sColor);
  }
  spruceInst.instanceMatrix.needsUpdate = true;
  if (spruceInst.instanceColor) spruceInst.instanceColor.needsUpdate = true;
  spruceInst.userData.skipGTAO = true;
  group.add(spruceInst);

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

  // Outdoor Weather Particles (single-draw-call snow in day / golden fireflies at night!)
  const weatherCount = 850;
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
    if (isSnow) {
      if (currentMoodKey === 'evening') {
        weatherMat.color.set('#ffd675');
        weatherMat.size = 0.28;
        weatherMat.opacity = 0.88;
        weatherMat.blending = THREE.AdditiveBlending;
      } else {
        weatherMat.color.set('#f4f8ff');
        weatherMat.size = 0.20;
        weatherMat.opacity = 0.82;
        weatherMat.blending = THREE.NormalBlending;
      }
      weatherMat.needsUpdate = true;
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
      spruceTex.dispose();
      spruceCardGeo.dispose();
      spruceCardMat.dispose();
      mistTex.dispose();
      mistGeo.dispose();
      mistMat.dispose();
      lake.dispose();
    },
  };
}
