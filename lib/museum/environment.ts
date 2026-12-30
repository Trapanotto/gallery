import * as THREE from 'three';
import type { DetailWork } from './detail-work.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createAlpineLakeSurface, type AnimatedWaterSurface } from './water.ts';
import { createFountainWater } from './fountain-water.ts';
import { createPavilion, type Pavilion } from './pavilion.ts';
import { ISLAND, MOORING, islandHeight, toLocal } from './pavilion-spec.ts';
import { loadPHModel } from './ph-models.ts';
import { mergeStatic } from './merge-static.ts';
import { createRower, GRIP_Z } from './rower.ts';
import { createSeecafe } from './seecafe.ts';
import { createLandscape, type HeightField } from './landscape.ts';
import { SUN_DIRECTIONS } from './outdoor-shading.ts';
import { textures } from './texture-stream.ts';
import { mapInMetres, weatherExterior } from './exterior-finish.ts';
import { isOutsideBuilding } from './navigation.ts';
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
  /** Tileable noise the outdoor shaders share. */
  noise: THREE.Texture;
  resetBoatToPier: () => void;
  pavilion: Pavilion;
  /** Ties the boat up at the island when it is near enough, and says where one steps ashore. */
  landOnIsland: () => [number, number] | null;
  /** True while the boat waits at the island. */
  boatAtIsland: () => boolean;
  setMood: (mood: LightingMood) => {
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    skyHorizon: THREE.Color;
    skyZenith: THREE.Color;
  };
  setWeather: (mode: WeatherMode) => void;
  /** Puts furniture outside, where it takes snow like everything else. */
  furnish: (furniture: THREE.Group) => void;
  setQualityTier: (preset: QualityPreset) => void;
  updateVisibility: (camX: number, camZ: number, camY?: number) => void;
  /** Fires once the forest stands, so shadows can be redrawn. */
  onPlanted: (cb: () => void) => void;
  refineTerrain: (work: DetailWork) => Promise<void>;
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
    sunDir: SUN_DIRECTIONS.morning,
    sunColor: '#ffe9c4',
    skyZenith: '#1b4c8e',
    skyHorizon: '#bdd7ed',
    cloudColor: '#f7f9fc',
    cloudShadow: '#7b97b7',
    fogColor: '#bcd3e7',
  },
  golden: {
    sunDir: SUN_DIRECTIONS.golden,
    sunColor: '#ffa95c',
    skyZenith: '#213a66',
    skyHorizon: '#e59962',
    cloudColor: '#ffd4a3',
    cloudShadow: '#6b4d5a',
    fogColor: '#d09e7d',
  },
  evening: {
    sunDir: SUN_DIRECTIONS.evening,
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

export function createAlpineEnvironment(field: HeightField, compact: boolean): EnvironmentSystem {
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

  const landscape = createLandscape({
    field,
    compact,
    // Dwarf spruces in the stone planters on the terrace and the plaza
    potted: [-10.8, 10.8].flatMap((x) => [[x - 0.52, 0.60, -46.8, 0.98], [x + 0.55, 0.60, -46.8, 0.76]])
      .concat([-15.2, 15.2].flatMap((x) => [[x - 0.5, 0.02, 42.5, 1.16], [x + 0.5, 0.02, 42.5, 0.92]])) as Array<[number, number, number, number]>,
  });
  group.add(landscape.group);
  const weather = (root: THREE.Object3D) => weatherExterior(root, landscape.uniforms.uSnow as THREE.IUniform<number>, landscape.uniforms.tNoise.value as THREE.Texture);
  const lake = createAlpineLakeSurface({ outdoor: landscape.uniforms, heightTexture: landscape.heightTexture, scenery: landscape.group, compact });
  group.add(lake.mesh);
  const pavilion = createPavilion(landscape.uniforms, compact);
  pavilion.setMood('morning');
  pavilion.group.userData.afterEntrance = true;
  group.add(pavilion.group);

  // Near exterior stone terrace extending smoothly beyond the Belvedere panoramic window (1024x1024 limestone pavers + normal map!)
  const pTex = textures.get('paving_albedo', { srgb: true });
  const pNormTex = textures.get('paving_normal');
  const pRoughTex = textures.get('paving_arm');
  const terraceMat = new THREE.MeshStandardMaterial({ map: pTex, normalMap: pNormTex, roughnessMap: pRoughTex, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 1, metalness: 0 });
  mapInMetres(terraceMat, 4.8);
  const copingMat = new THREE.MeshStandardMaterial({ color: '#77726a', map: textures.get('concrete_albedo', { srgb: true }), normalMap: textures.get('concrete_normal'), normalScale: new THREE.Vector2(0.12, 0.12), roughness: 1, metalness: 0 });
  mapInMetres(copingMat, 2.6);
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
  const topRailSideGeo = new THREE.BoxGeometry(15.24, 0.045, 0.055);
  for (const side of [-1, 1]) {
    const cx = side * 10.2;
    const pSide = new THREE.Mesh(parapetSideGeo, terraceMat);
    pSide.position.set(cx, 0.24, -48.7);
    pSide.castShadow = true;
    pSide.receiveShadow = true;
    group.add(pSide);
    const cSide = new THREE.Mesh(copingSideGeo, copingMat);
    cSide.position.set(cx, 0.56, -48.7);
    cSide.castShadow = true;
    cSide.receiveShadow = true;
    group.add(cSide);
    const rSide = new THREE.Mesh(topRailSideGeo, bronzeRailMat);
    rSide.position.set(side * 10.09, 1.04, -48.7);
    rSide.castShadow = true;
    rSide.receiveShadow = true;
    group.add(rSide);
  }
  const postGeo = new THREE.BoxGeometry(0.045, 0.48, 0.045);
  for (const px of [-14.65, -11.61, -8.57, -5.53, -2.49, 2.49, 5.53, 8.57, 11.61, 14.65]) {
    const post = new THREE.Mesh(postGeo, bronzeRailMat);
    post.position.set(px, 0.80, -48.7);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);
  }

  // The parapet returns along both ends of the terrace
  for (const side of [-1, 1]) {
    const x = side * 17.69;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 11.2), terraceMat);
    wall.position.set(x, 0.24, -42.79);
    wall.castShadow = true;
    wall.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.09, 11.15), copingMat);
    cap.position.set(x, 0.56, -42.765);
    cap.castShadow = true;
    cap.receiveShadow = true;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 11.5), bronzeRailMat);
    rail.position.set(x, 1.04, -42.95);
    rail.castShadow = true;
    rail.receiveShadow = true;
    group.add(wall, cap, rail);
    for (let pz = -48.7; pz <= -37.1; pz += 2.88) {
      const post = new THREE.Mesh(postGeo, bronzeRailMat);
      post.position.set(x, 0.80, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);
    }
  }

  // Stone descending steps onto 1024×1024 Weathered Smoked-Larch Wooden Alpine Pier (Holzsteg, z in [-64.0, -50.8], y = -0.85)
  const pierSet = (name: string, srgb = false) => textures.get(`${name}`, { srgb, repeat: [1, 3], fill: srgb ? [92, 69, 48] : undefined });
  const pierTex = pierSet('pier_albedo', true);
  const pierClearNormalTex = pierSet('pier_normal');
  // Only fetched if the visitor switches the weather to snow.
  let pierSnow: { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } | null = null;
  const getPierSnow = () => (pierSnow ??= {
    map: textures.get('pier_snow_albedo', { srgb: true, repeat: [1, 3], fill: [200, 205, 215], priority: 0 }),
    normal: textures.get('pier_snow_normal', { repeat: [1, 3], priority: 0 }),
    rough: textures.get('pier_snow_arm', { repeat: [1, 3], fill: [240, 240, 240], priority: 0 }),
  });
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
  const bollardLights: THREE.PointLight[] = [];
  const wetCollarMat = new THREE.MeshStandardMaterial({ color: '#171410', roughness: 0.35, metalness: 0.04 });
  for (const [px, pz] of [[-2.48, -52.5], [2.48, -52.5], [-2.48, -57.5], [2.48, -57.5], [-2.48, -63.2], [2.48, -63.2]]) {
    const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 2.2, 12), pilingMat);
    pile.position.set(px, -2.18, pz);
    const wetCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.42, 12), wetCollarMat);
    wetCollar.position.set(px, -1.52, pz);
    const baseCollar = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.05, 0.19), bronzeRailMat);
    baseCollar.position.set(px, -0.825, pz);
    baseCollar.castShadow = true;
    baseCollar.receiveShadow = true;
    const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.62, 0.10), bronzeRailMat);
    bollard.position.set(px, -0.46, pz);
    bollard.castShadow = true;
    bollard.receiveShadow = true;
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.11), bollardGlowMat);
    lamp.position.set(px, -0.10, pz);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.045, 0.17), bronzeRailMat);
    cap.position.set(px, 0.0, pz);
    cap.castShadow = true;
    cap.receiveShadow = true;
    group.add(pile, wetCollar, baseCollar, bollard, lamp, cap);
    if (pz > -60) {
      const bLight = new THREE.PointLight('#ffca82', 6.0, 6.5, 2.0);
      bLight.position.set(px, -0.32, pz);
      group.add(bLight);
      bollardLights.push(bLight);
    }
  }
  // Textured subtle alpine snow caps on benches, 6 bollards, telescope & docked rowboat thwarts (synced to boat!)
  const snowNormCan = document.createElement('canvas');
  snowNormCan.width = snowNormCan.height = 128;
  const snCtx = snowNormCan.getContext('2d')!;
  const snImg = snCtx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const n1 = Math.sin(x * 0.24 + y * 0.13) * Math.cos(y * 0.29 - x * 0.11);
    const n2 = (hash2D(x, y, 17.7) - 0.5) * 0.9;
    const i = (y * 128 + x) * 4;
    snImg.data[i] = Math.round(128 + (n1 * 10 + n2 * 14));
    snImg.data[i + 1] = Math.round(128 + (n1 * 8 - n2 * 14));
    snImg.data[i + 2] = 246;
    snImg.data[i + 3] = 255;
  }
  snCtx.putImageData(snImg, 0, 0);
  const snowNormTex = new THREE.CanvasTexture(snowNormCan);
  snowNormTex.wrapS = snowNormTex.wrapT = THREE.RepeatWrapping;
  snowNormTex.repeat.set(3, 1);
  const snowEdgeMat = new THREE.MeshStandardMaterial({
    color: '#e5e3dd',
    roughness: 0.82,
    metalness: 0.0,
    normalMap: snowNormTex,
    normalScale: new THREE.Vector2(0.28, 0.28),
    envMapIntensity: 0.24,
  });
  const makeSnowCushion = (bx: number, by: number, bz: number, w: number, d: number) => {
    const pw = w + 0.03, pd = d + 0.03;
    const geo = new THREE.PlaneGeometry(pw, pd, 48, 14).rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = Math.abs(p.getX(i)) / (pw / 2), v = Math.abs(p.getZ(i)) / (pd / 2);
      const rim = Math.min(1, (1 - u) * pw * 2.8, (1 - v) * pd * 2.8);
      const lumps = 0.82 + 0.18 * Math.sin(p.getX(i) * 4.1 + bx) * Math.sin(p.getZ(i) * 6.3 + bz);
      const edgeDrape = rim < 0.28 ? -0.014 * (1 - rim / 0.28) : 0;
      p.setY(i, edgeDrape + 0.058 * Math.pow(Math.max(0, rim), 0.58) * lumps);
    }
    geo.computeVertexNormals();
    const cushion = new THREE.Mesh(geo, snowEdgeMat);
    cushion.position.set(bx, by, bz);
    cushion.receiveShadow = true;
    return cushion;
  };
  const snowTrimGroup = new THREE.Group();
  snowTrimGroup.add(makeSnowCushion(0, -0.32, -62.5, 3.0, 0.8));
  const telSnowCap = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 8).scale(0.9, 0.34, 3.1), snowEdgeMat);
  telSnowCap.position.set(1.92, 0.742, -62.25);
  telSnowCap.rotation.x = -0.12;
  snowTrimGroup.add(telSnowCap);
  const snowSeats = new THREE.Group(); // its own group: the pier's is not drawn from the forecourt
  snowSeats.visible = false;
  // A settled cushion of snow on the seats of the terrace and the forecourt, thinner towards the edges
  for (const [bx, by, bz, w, d] of [[-8, 0.53, -43.5, 3.2, 0.85], [8, 0.53, -43.5, 3.2, 0.85], [-9.5, -0.083, 36, 3.2, 0.7], [9.5, -0.083, 36, 3.2, 0.7]]) {
    snowSeats.add(makeSnowCushion(bx, by, bz, w, d));
  }
  const bolCapSnowGeo = new THREE.SphereGeometry(0.105, 14, 10).scale(1, 0.34, 1);
  for (const [px, pz] of [[-2.48, -52.5], [2.48, -52.5], [-2.48, -57.5], [2.48, -57.5], [-2.48, -63.2], [2.48, -63.2]]) {
    const bc = new THREE.Mesh(bolCapSnowGeo, snowEdgeMat);
    bc.position.set(px, 0.028, pz);
    snowTrimGroup.add(bc);
  }
  snowTrimGroup.visible = false;
  group.add(snowTrimGroup);
  const interactables: InteractiveTarget[] = [];
  const seecafe = createSeecafe((k) => onEnvSfx?.(k));
  group.add(seecafe.group);
  interactables.push(seecafe.interactable);
  let onEnvSfx: ((k: SoundEffectKind) => void) | null = null;
  let onBoardBoat: (() => void) | null = null;
  let onUseTelescope: (() => void) | null = null;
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
  const telBrassMat = new THREE.MeshStandardMaterial({ color: '#a88446', metalness: 0.88, roughness: 0.30 });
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
  const oarShaftGeo = new THREE.CylinderGeometry(0.0185, 0.0205, 2.3, 14);
  oarShaftGeo.rotateX(Math.PI * 0.5);
  const oarGripGeo = new THREE.CylinderGeometry(0.0225, 0.0215, 0.26, 18);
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
  const oarPommelGeo = new THREE.SphereGeometry(0.0245, 20, 14);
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
    oar.position.set(0, 0.012, -0.61);
    oar.castShadow = true;
    const grip = new THREE.Mesh(oarGripGeo, oarGripMat);
    grip.position.set(0, 0.012, GRIP_Z);
    grip.castShadow = true;
    const pommel = new THREE.Mesh(oarPommelGeo, oarGripMat);
    pommel.position.set(0, 0.012, GRIP_Z + 0.13);
    pommel.castShadow = true;
    const ferrule = new THREE.Mesh(oarFerruleGeo, telBrassMat);
    ferrule.position.set(0, 0.012, GRIP_Z - 0.125);
    const blade = new THREE.Mesh(oarBladeGeo, oarAshMat);
    blade.position.set(0, 0.012, -1.21);
    blade.castShadow = true;
    pivot.add(oar, grip, pommel, ferrule, blade);
    // Resting cleanly outboard along gunwale (positive Y rotates local -Z blade toward -X left/outboard!)
    pivot.rotation.order = 'YXZ'; // swing first, then dip in the oar's own plane
    pivot.rotation.set(0.04, -side * 0.12, 0);
    boatGroup.add(pivot);
  };
  buildOarSide(-1, leftOarPivot);
  buildOarSide(1, rightOarPivot);
  const rower = createRower({ left: leftOarPivot, right: rightOarPivot });
  boatGroup.add(rower.group);
  // How hard each oar is worked: forwards, backwards or, when turning, one against the other
  const stroke = { left: 0, right: 0, wantLeft: 0, wantRight: 0, beat: 0 };
  group.add(boatGroup);
  boatGroup.userData.mirrorMover = true;

  // Feathered procedural V-wake trailing behind moving rowboat
  const wakeCan = document.createElement('canvas');
  wakeCan.width = wakeCan.height = 128;
  const wkCtx = wakeCan.getContext('2d')!;
  wkCtx.clearRect(0, 0, 128, 128);
  wkCtx.lineCap = 'round';
  for (const [w, alpha] of [[14, 0.16], [7, 0.34], [2.5, 0.55]] as const) {
    wkCtx.strokeStyle = `rgba(224,240,248,${alpha})`;
    wkCtx.lineWidth = w;
    wkCtx.beginPath();
    wkCtx.moveTo(64, 16);
    wkCtx.quadraticCurveTo(44, 58, 16, 114);
    wkCtx.moveTo(64, 16);
    wkCtx.quadraticCurveTo(84, 58, 112, 114);
    wkCtx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const ry = 36 + i * 20;
    wkCtx.strokeStyle = `rgba(224,240,248,${0.26 - i * 0.045})`;
    wkCtx.lineWidth = 4 - i * 0.5;
    wkCtx.beginPath();
    wkCtx.arc(64, ry, 10 + i * 7.5, Math.PI * 0.18, Math.PI * 0.82);
    wkCtx.stroke();
  }
  wkCtx.globalCompositeOperation = 'destination-in';
  const wkMask = wkCtx.createRadialGradient(64, 60, 8, 64, 64, 62);
  wkMask.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  wkMask.addColorStop(0.62, 'rgba(255,255,255,0.75)');
  wkMask.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  wkCtx.fillStyle = wkMask;
  wkCtx.fillRect(0, 0, 128, 128);
  const boatWakeTex = new THREE.CanvasTexture(wakeCan);
  const boatWakeGeo = new THREE.PlaneGeometry(2.6, 3.8);
  boatWakeGeo.rotateX(-Math.PI / 2);
  const boatWakeMat = new THREE.MeshBasicMaterial({ color: '#e2f1f8', map: boatWakeTex, transparent: true, opacity: 0.0, depthWrite: false });
  const boatWakeMesh = new THREE.Mesh(boatWakeGeo, boatWakeMat);
  boatWakeMesh.position.set(boatX, -1.565, boatZ + 1.65);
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
    getLabel: () => (moored ? 'Zurückrudern' : 'Zur Insel rudern'),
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
  terPlinth.castShadow = true;
  terPlinth.receiveShadow = true;
  const terRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.085, 16, 64), new THREE.MeshStandardMaterial({ color: '#9c7742', metalness: 0.88, roughness: 0.28 }));
  terRing.position.set(-12.5, 1.85, -42.5);
  terRing.rotation.y = 0.42;
  terRing.castShadow = true;
  terRing.receiveShadow = true;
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
    const sStep = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.16, 0.68), terraceMat); // tread and riser
    sStep.position.set(0, sy + 0.075, sz);
    sStep.receiveShadow = true;
    group.add(sStep);
  }
  const stepFoot = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.5, 0.9), terraceMat);
  stepFoot.position.set(0, -0.853, 30.2);
  stepFoot.receiveShadow = true;
  group.add(stepFoot);
  const southPlaza = new THREE.Mesh(new THREE.BoxGeometry(44.0, 0.5, 16.0), terraceMat);
  southPlaza.position.set(0, -0.85, 38.4);
  southPlaza.receiveShadow = true;
  group.add(southPlaza);
  // Plaza low stone border curbs
  const plazaCurbSide = new THREE.BoxGeometry(0.45, 0.36, 15.8);
  for (const side of [-1, 1]) {
    const pc = new THREE.Mesh(plazaCurbSide, copingMat);
    pc.position.set(side * 21.8, -0.42, 38.4);
    group.add(pc);
  }
  for (const side of [-1, 1]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(18.8, 0.36, 0.45), copingMat);
    curb.position.set(side * 12.6, -0.42, 46.2);
    group.add(curb);
  }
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
  const facMap = textures.get('jura_albedo', { srgb: true, repeat: [3.5, 1.5] });
  const facNorm = textures.get('travertine_normal', { repeat: [3.5, 1.5] });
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
  const welPlaque = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.42), Object.assign(new THREE.MeshStandardMaterial({ map: welTex, roughness: 0.6, metalness: 0 }), { userData: { skipAutoPbr: true } }));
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

  // Coarser, darker courses of the same stone carry the walls and stand in the lake
  const plinthMat = facadeTrimMat.clone();
  plinthMat.color.set('#a1988a');
  plinthMat.roughness = 0.9;
  mapInMetres(plinthMat, 7.2);
  terraceBase.material = plinthMat;
  mapInMetres(facadeMat, 11.4);
  mapInMetres(facadeTrimMat, 11.4);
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
    const wingPlinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 1.9, 0.72), plinthMat);
    wingPlinth.position.set(sx, -0.93, 14.40);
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
  // Lake and valley sides: the same stone, with tall bronze-framed blind windows
  const cladding = new Map<THREE.Material, THREE.BufferGeometry[]>();
  // Behind the panes, six ways of leaving a window: linen drawn, half drawn, a blind let down, a glimpse of the room
  const linen = document.createElement('canvas');
  linen.width = 768; linen.height = 512;
  const lin = linen.getContext('2d')!;
  for (let v = 0; v < 6; v++) {
    const x0 = v * 128;
    lin.save(); lin.beginPath(); lin.rect(x0, 0, 128, 512); lin.clip();
    const room = lin.createLinearGradient(0, 0, 0, 512);
    for (const [at, c] of [[0, '#e6d6b8'], [0.1, '#a99a80'], [0.4, '#6d6252'], [0.75, '#3d362d'], [1, '#241f1a']] as Array<[number, string]>) room.addColorStop(at, c);
    lin.fillStyle = room; lin.fillRect(x0, 0, 128, 512);
    lin.fillStyle = '#fff3d6'; lin.fillRect(x0 + 8 + v * 3, 26 + (v % 3) * 9, 104, 5); // the light slot in the ceiling
    if (v % 2) { lin.fillStyle = '#4b3d28'; lin.fillRect(x0 + 34, 214, 62, 74); lin.fillStyle = ['#7d8a86', '#9a6a4a', '#5f7487'][(v - 1) / 2]; lin.fillRect(x0 + 38, 218, 54, 66); }
    const curtain = (from: number, to: number, seed: number) => {
      for (let x = from; x < to; x++) {
        const u = x / 128, fold = Math.sin(x * 0.34 + Math.sin(x * 0.11 + seed) * 2.4) * 0.5 + Math.sin(x * 0.83 + seed * 3) * 0.22;
        const g = lin.createLinearGradient(0, 0, 0, 512), l = 0.74 + fold * 0.2 - 0.04 * u;
        for (const [at, k] of [[0, 1], [0.35, 0.86], [0.8, 0.6], [1, 0.44]]) g.addColorStop(at, `rgb(${246 * l * k | 0},${236 * l * k | 0},${214 * l * k | 0})`);
        lin.fillStyle = g; lin.fillRect(x0 + x, 0, 1, 512 - Math.round(3 + 2 * Math.sin(x * 0.4 + seed)));
      }
    };
    if (v === 0) curtain(0, 128, 1.3);
    if (v === 1) { curtain(0, 40, 2.6); curtain(96, 128, 0.7); }
    if (v === 2) { curtain(0, 60, 4.1); curtain(66, 128, 5.2); }
    if (v === 3 || v === 5) { const h = v === 3 ? 300 : 170, g = lin.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#e9ddc4'); g.addColorStop(1, '#a4977e'); lin.fillStyle = g; lin.fillRect(x0, 0, 128, h); lin.fillStyle = '#5d5342'; lin.fillRect(x0, h, 128, 5); }
    if (v === 4) curtain(0, 74, 3.3);
    lin.restore();
  }
  const linenTex = new THREE.CanvasTexture(linen);
  linenTex.colorSpace = THREE.SRGBColorSpace;
  const blindMat = new THREE.MeshStandardMaterial({ color: '#46525b', roughness: 0.06, metalness: 1, envMapIntensity: 1.15, emissiveMap: linenTex });
  let blindCount = 0;
  const clad = (w: number, x: number, z: number, turn: number, windows: number, withWall = true) => {
    const wall = new THREE.Object3D();
    const box = (bw: number, bh: number, bd: number, bx: number, by: number, bz: number, mat: THREE.Material) => {
      wall.position.set(x, 0, z);
      wall.rotation.y = turn;
      wall.updateMatrix();
      cladding.set(mat, [...(cladding.get(mat) ?? []), new THREE.BoxGeometry(bw, bh, bd).translate(bx, by, bz).applyMatrix4(wall.matrix)]);
    };
    if (withWall) {
      box(w, 12.0, 0.30, 0, 5.9, 0, facadeMat);
      box(w + 0.3, 0.42, 0.72, 0, 11.86, 0.08, copingMat);
      box(w + 0.1, 2.3, 0.62, 0, -1.02, 0.06, plinthMat);
      for (const by of [3.8, 7.4]) box(w + 0.06, 0.16, 0.42, 0, by, 0, facadeTrimMat);
    }
    for (let i = 0; i < windows; i++) {
      const bx = ((i + 0.5) / windows - 0.5) * w;
      box(1.5, 6.5, 0.10, bx, 5.6, 0.20, blindMat);
      const pane = cladding.get(blindMat)!.at(-1)!.attributes.uv, kind = [0, 2, 1, 3, 0, 4, 2, 5][blindCount++ * 3 % 8];
      for (let q = 0; q < pane.count; q++) pane.setX(q, (kind + 0.01 + pane.getX(q) * 0.98) / 6);
      box(1.5, 0.05, 0.10, bx, 6.9, 0.25, bronzeRailMat);
      for (const s of [-1, 1]) box(0.10, 6.7, 0.34, bx + s * 0.8, 5.6, 0.22, bronzeRailMat);
      box(1.7, 0.10, 0.34, bx, 8.95, 0.22, bronzeRailMat);
      box(1.9, 0.14, 0.44, bx, 2.27, 0.24, copingMat);
      box(0.05, 6.5, 0.12, bx, 5.6, 0.25, bronzeRailMat);
    }
  };
  for (const side of [-1, 1]) {
    clad(36.9, side * 36.1, -28.42, Math.PI, 6);
    clad(31, side * 37.5, 14.6, 0, 5, false); // the forecourt side already has its wall
    clad(43.2, side * 54.42, -7.0, side * Math.PI / 2, 7);
  }
  const claddingMeshes: THREE.Mesh[] = [];
  for (const [mat, parts] of cladding) {
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    claddingMeshes.push(mesh);
    parts.forEach((p) => p.dispose());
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
  // The south wall opens on the axis of the entrance: two piers and three steps down to the park
  for (const side of [-1, 1]) {
    const southWall = new THREE.Mesh(new THREE.BoxGeometry(18.6, 1.35, 0.55), facadeMat);
    southWall.position.set(side * 12.8, -0.18, 48.2);
    const southCap = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.12, 0.70), perimMat);
    southCap.position.set(side * 12.8, 0.54, 48.2);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.1, 0.95), facadeMat);
    pier.position.set(side * 3.5, -0.1, 48.2);
    const pierCap = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.14, 1.12), perimMat);
    pierCap.position.set(side * 3.5, 1.02, 48.2);
    for (const m of [southWall, southCap, pier, pierCap]) m.castShadow = m.receiveShadow = true;
    group.add(southWall, southCap, pier, pierCap);
  }
  const landing = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.6, 2.4), terraceMat);
  landing.position.set(0, -0.903, 47.61);
  landing.receiveShadow = true;
  group.add(landing);
  for (let i = 1; i <= 2; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(6.02, 0.6, 0.42), terraceMat);
    step.position.set(0, -0.9 - i * 0.155, 48.96 + (i - 1) * 0.42);
    step.castShadow = step.receiveShadow = true;
    group.add(step);
  }

  // Rolling southern & flanking Alpine foothills surrounding South Forecourt Plaza (kills empty grey-green void!)
  moveRange(southMarkA, southOutdoorGroup);
  // Matte weathered architectural patinated zinc-bronze dome shell (high-res 48x96 curve + subtle micro-grain!)
  const domeMarkStart = group.children.length;
  const domeNorm = textures.get('travertine_normal', { repeat: [8, 3] });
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
  const fDrainRingMat = new THREE.MeshStandardMaterial({ map: fGrateTex, metalness: 0.2, roughness: 0.85, envMapIntensity: 0.32 });
  const fDrainRing = new THREE.Mesh(fDrainRingGeo, fDrainRingMat);
  fDrainRing.position.set(0, -0.594, 38.5);
  group.add(fDrainRing);
  const fExtraGeos: THREE.BufferGeometry[] = [];
  const fountainWater = createFountainWater(landscape.uniforms, facMap);
  const fWater = new THREE.Mesh(new THREE.CircleGeometry(3.18, 48), fountainWater.water);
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
  const fBowlWater = new THREE.Mesh(fBowlWaterGeo, fountainWater.water);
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
    const fStreamMesh = new THREE.Mesh(mergedStreams, fountainWater.jets);
    fStreamMesh.userData.skipGTAO = true;
    fStreamGroup.add(fStreamMesh);
  }

  // Soft splash-mist particles concentrated strictly at upper bowl & lower basin impact rings (ZERO dotted bead chains!)
  const fDropCount = 140;
  const fDropPos = new Float32Array(fDropCount * 3);
  // XZ stores the radial direction, Y the starting height of each impact ring.
  const fDropSeeds = new Float32Array(fDropCount);
  for (let i = 0; i < fDropCount; i++) {
    const angle = (i % 10) * (Math.PI * 2 / 10) + (hash2D(i, 1, 9.7) - 0.5) * 0.34;
    fDropPos[i * 3] = Math.cos(angle);
    fDropPos[i * 3 + 1] = i < fDropCount / 2 ? 0.53 : -0.28;
    fDropPos[i * 3 + 2] = Math.sin(angle);
    fDropSeeds[i] = hash2D(i, 2, 33.1);
  }
  const fDropGeo = new THREE.BufferGeometry();
  fDropGeo.setAttribute('position', new THREE.BufferAttribute(fDropPos, 3));
  fDropGeo.setAttribute('dropSeed', new THREE.BufferAttribute(fDropSeeds, 1));
  // Include the full outward motion of the lower ring (maximum radius 1.58 m).
  fDropGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.7);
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
  const dropPhase = { value: 0 };
  fDropMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDropPhase = dropPhase;
    shader.vertexShader = `attribute float dropSeed;
      uniform float uDropPhase;
      ${shader.vertexShader}`.replace('#include <begin_vertex>', `
        float phase = fract(dropSeed + uDropPhase);
        bool upper = position.y > 0.0;
        float radius = upper ? 0.66 + phase * 0.28 : 1.24 + phase * 0.34;
        vec3 transformed = position;
        transformed.xz *= radius;
        transformed.y += sin(phase * PI) * (upper ? 0.22 : 0.24);
      `);
  };
  const fDrops = new THREE.Points(fDropGeo, fDropMat);
  fDrops.position.z = 38.5;
  fDrops.userData.skipGTAO = true;
  const fSpray = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.05, 8, 28),
    new THREE.MeshBasicMaterial({ color: '#e4f0f5', transparent: true, opacity: 0.08, depthWrite: false }),
  );
  fSpray.rotation.x = Math.PI / 2;
  fSpray.position.set(0, 0.54, 38.5);
  fImpactRing.visible = fRipple.visible = fRippleOuter.visible = false; // the water shader draws its own rings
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
    [-28.7, 35.4, 1.15], [28.7, 36.0, 1.15],
  ];
  loadPHModel('shrub_02', { targetHeight: 1.08, castShadow: true, doubleSideFoliage: true }).then((proto) => {
    weather(proto);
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
    weather(proto);
    for (const [px, pz] of plazaPlanterSpecs) {
      const f = proto.clone(true); f.position.set(px, 0.0, pz + 0.16); f.rotation.y = px; markFoliageSkip(f, true); southOutdoorGroup.add(f);
    }
    for (const [px, pz] of [[-28.2, 39.2], [28.2, 39.6], [-28.3, 33.0], [28.2, 44.1], [-28.1, 44.8], [28.4, 32.6]] as Array<[number, number]>) {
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
    weather(w);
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
  const gravelMat = new THREE.MeshStandardMaterial({
    color: '#aeb6bb', roughness: 0.94, metalness: 0.0,
    map: textures.get('pebbles_albedo', { srgb: true, repeat: [2.3, 23.6] }),
    normalMap: textures.get('pebbles_normal', { repeat: [2.3, 23.6] }),
  });
  const doorOakMat = new THREE.MeshStandardMaterial({ color: '#4a3a2b', roughness: 0.62, metalness: 0.05, map: textures.get('oak_albedo', { srgb: true, repeat: [0.5, 1] }), envMapIntensity: 0.6 });
  const parkWalkGeo = new THREE.BoxGeometry(3.2, 0.08, 33.0);
  const parkWallGeo = new THREE.BoxGeometry(0.38, 0.58, 15.0);
  const parkCapGeo = new THREE.BoxGeometry(0.48, 0.09, 15.2);
  for (const side of [-1, 1]) {
    const pWalk = new THREE.Mesh(parkWalkGeo, gravelMat);
    pWalk.position.set(side * 25.0, -1.09, 32.5);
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
    for (const s of [-1, 1]) {
      const edging = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 33), bronzeRailMat);
      edging.position.set(side * 25.0 + s * 1.61, -1.10, 32.5);
      edging.userData.skipReflector = true;
      group.add(edging);
    }
    {
      // The walk ends at the staff door: a stone landing, a hood with a lamp, a boot scraper
      const x = side * 25.0, zw = 14.76;
      const part = (w: number, h: number, d: number, px: number, py: number, pz: number, mat: THREE.Material) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x + px, py, pz);
        m.castShadow = m.receiveShadow = true;
        m.userData.skipReflector = true;
        group.add(m);
      };
      part(3.0, 0.14, 1.5, 0, -1.03, zw + 0.75, facadeTrimMat);
      for (const s of [-1, 1]) part(0.12, 2.3, 0.2, s * 0.63, 0.19, zw + 0.06, bronzeRailMat);
      part(1.38, 0.12, 0.2, 0, 1.38, zw + 0.06, bronzeRailMat);
      part(1.14, 2.28, 0.06, 0, 0.18, zw + 0.03, doorOakMat);
      for (let i = -3; i <= 3; i++) part(0.008, 2.2, 0.004, i * 0.155, 0.18, zw + 0.062, bronzeRailMat);
      part(0.03, 0.46, 0.03, 0.44, 0.12, zw + 0.12, telBrassMat);
      for (const s of [-1, 1]) part(0.03, 0.03, 0.06, 0.44, 0.12 + s * 0.19, zw + 0.09, telBrassMat);
      part(1.9, 0.06, 0.95, 0, 1.62, zw + 0.45, bronzeRailMat);
      part(0.5, 0.03, 0.09, 0, 1.575, zw + 0.5, extSconceGlowMat);
      part(0.3, 0.12, 0.012, -0.98, 0.42, zw + 0.008, telBrassMat);
      part(0.12, 0.2, 0.03, 0.98, 0.3, zw + 0.015, bronzeRailMat);
      part(0.6, 0.02, 0.36, 0, -0.95, zw + 0.42, bronzeRailMat);
    }
    group.add(pWalk, pBorderWall, pBorderCap);
  }
  // Follows the ground, straight at first and then swinging off into the trees
  const walkGeo = new THREE.BufferGeometry();
  const walkPos: number[] = [], walkUv: number[] = [], walkIndex: number[] = [];
  const across = [-1.9, -1.6, -0.8, 0, 0.8, 1.6, 1.9];
  const rows = 60;
  for (let i = 0; i <= rows; i++) {
    const z = 49.3 + (i / rows) * 42;
    const bend = Math.max(0, z - 62);
    const x0 = -0.011 * bend * bend;
    for (const a of across) {
      const x = x0 + a * (1 + 0.012 * Math.sin(z * 1.7 + a));
      const edge = Math.abs(a) > 1.7;
      const y = z < 52 ? -1.05 : Math.max(field.at(x, z) + 0.05, THREE.MathUtils.lerp(-1.05, -3, Math.min(1, (z - 52) / 8)));
      walkPos.push(x, edge ? y - 0.14 : y, z);
      walkUv.push(x / 3.22, z / 33); // the gravel texture repeats 2.3 by 23.6 times, so 1.4 m per tile
    }
    if (i < rows) for (let k = 0; k < across.length - 1; k++) {
      const n = i * across.length + k, m = n + across.length;
      walkIndex.push(n, m, n + 1, n + 1, m, m + 1);
    }
  }
  walkGeo.setAttribute('position', new THREE.Float32BufferAttribute(walkPos, 3));
  walkGeo.setAttribute('uv', new THREE.Float32BufferAttribute(walkUv, 2));
  walkGeo.setIndex(walkIndex);
  walkGeo.computeVertexNormals();
  const walkMat = gravelMat.clone();
  walkMat.color.set('#8f9aa2');
  const axisWalk = new THREE.Mesh(walkGeo, walkMat);
  axisWalk.receiveShadow = true;
  axisWalk.userData.skipReflector = true;
  group.add(axisWalk);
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
      applyLamps();
      onEnvSfx?.('switch');
    },
  });

  // Light the lamps throw on the paving
  const poolCan = document.createElement('canvas');
  poolCan.width = poolCan.height = 256;
  const poolCtx = poolCan.getContext('2d')!;
  const poolGrad = poolCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, v] of [[0, 1], [0.12, 0.86], [0.28, 0.5], [0.5, 0.2], [0.75, 0.05], [1, 0]]) poolGrad.addColorStop(at, `rgba(${v * 255},${v * 255},${v * 255},1)`);
  poolCtx.fillStyle = poolGrad;
  poolCtx.fillRect(0, 0, 256, 256);
  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(poolCan), color: '#ffab5c', transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const lampPoolGeo = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2);
  const plazaLights: THREE.PointLight[] = [];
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
    const pool = new THREE.Mesh(lampPoolGeo, lampPoolMat);
    pool.position.set(lx, -0.585, lz);
    pool.userData.skipGTAO = true;
    group.add(pool);
    if (lz < 40) {
      const light = new THREE.PointLight('#ffb566', 0, 11, 1.8);
      light.position.set(lx, 2.55, lz);
      plazaLights.push(light);
    }
  }

  moveRange(southMarkB, southOutdoorGroup);
  // Twin dark-stone architectural terrace planters with 3D dwarf alpine pines flanking the vista
  const planterGeo = new THREE.BoxGeometry(2.4, 0.65, 1.4);
  const potSoilMat = new THREE.MeshStandardMaterial({ color: '#241b13', roughness: 1 });
  // Raised stone rim with earth between, instead of a solid block
  const fillPlanter = (x: number, top: number, z: number) => {
    const soil = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.03, 1.22), potSoilMat);
    soil.position.set(x, top + 0.012, z);
    soil.receiveShadow = true;
    group.add(soil);
    for (const [w, d, dx, dz] of [[2.4, 0.1, 0, 0.65], [2.4, 0.1, 0, -0.65], [0.1, 1.2, 1.15, 0], [0.1, 1.2, -1.15, 0]]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.09, d), copingMat);
      rim.position.set(x + dx, top + 0.045, z + dz);
      rim.castShadow = rim.receiveShadow = true;
      group.add(rim);
    }
  };
  for (const sx of [-10.8, 10.8]) {
    const planter = new THREE.Mesh(planterGeo, copingMat);
    planter.position.set(sx, 0.28, -46.8);
    group.add(planter);
    fillPlanter(sx, 0.605, -46.8);
  }

  const dummy = new THREE.Object3D();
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

  // Warm distant Alpine hamlet window & eave lights anchored directly to actual chalet/chapel sites
  const vlCoords: number[] = [];
  for (let si = 0; si < landscape.sites.length; si++) {
    const [sx, sz] = landscape.sites[si];
    const baseY = Math.max(field.at(sx, sz), -1.2);
    const nLights = si < 5 ? 4 : 2;
    for (let li = 0; li < nLights; li++) {
      const ox = (hash2D(si, li, 11.3) - 0.5) * 4.8;
      const oz = (hash2D(si, li, 27.9) - 0.5) * 3.8 + 1.8;
      const oy = 1.8 + hash2D(si, li, 43.1) * 2.8;
      vlCoords.push(sx + ox, baseY + oy, sz + oz);
    }
  }
  const vlPos = new Float32Array(vlCoords);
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
  const vlMat = new THREE.PointsMaterial({ color: '#ffcb74', map: vlDotTex, size: 0.9, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending });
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

    landscape.setMood(mood);
    seecafe.setNight(mood === 'evening' ? 1 : mood === 'golden' ? 0.3 : 0);
    vlPoints.visible = mood === 'evening';
    vlMat.opacity = mood === 'evening' ? 0.72 : 0.0;
    birdInst.visible = mood !== 'evening';
    blindMat.emissive.set(mood === 'evening' ? '#ffb45e' : mood === 'golden' ? '#a89484' : '#a3aaae');
    blindMat.emissiveIntensity = mood === 'evening' ? 0.85 : 0.3;

    lake.forceNextRender?.();
    return { sunDir, sunColor, skyHorizon, skyZenith };
  };

  // South Forecourt Plaza dwarf-pine planters flanking the exterior fountain
  const southMarkC = group.children.length;
  for (const sx of [-15.2, 15.2]) {
    const planter = new THREE.Mesh(planterGeo, copingMat);
    planter.position.set(sx, -0.30, 42.5);
    group.add(planter);
    fillPlanter(sx, 0.025, 42.5);
  }

  // Outdoor Weather Particles (1,600 fine delicate depth-varied snowflakes / fireflies!)
  moveRange(southMarkC, southOutdoorGroup);
  group.add(...claddingMeshes);
  // Seal 360° exterior foundations, Sanctuary side facades & Skybridge under-wall so terrain at y = -1.14 shows zero gaps
  const addExtBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    fExtraGeos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.skipReflector = true;
    group.add(m);
  };
  for (const s of [-1, 1]) {
    // Sanctuary (WC-Tempel / Schatzkammer) exterior side facades, cornice, roof slab & plinth
    addExtBox(0.65, 6.72, 11.2, s * 17.95, 3.36, 19.85, facadeMat);
    addExtBox(0.86, 0.24, 11.45, s * 17.98, 6.82, 19.88, facadeTrimMat);
    addExtBox(9.75, 0.34, 11.1, s * 13.375, 6.60, 19.95, copingMat);
    addExtBox(0.76, 1.72, 11.35, s * 17.98, -0.80, 19.88, plinthMat);
    // South return wall foundation
    addExtBox(9.6, 1.70, 0.86, s * 13.8, -0.80, 25.25, plinthMat);
    // North Apse exterior foundation plinths
    addExtBox(0.68, 1.70, 23.2, s * 14.42, -0.81, -25.6, plinthMat);
    // Ground-level closure under elevated Skybridge link (keeps y = 5.6..8.9 glass window clear)
    addExtBox(3.7, 6.89, 0.44, s * 16.25, 1.795, -26.38, facadeMat);
    addExtBox(3.82, 1.72, 0.56, s * 16.25, -0.80, -26.38, plinthMat);
  }
  // South Porch & Steps solid foundation skirt
  addExtBox(22.8, 1.30, 5.4, 0, -1.00, 27.7, plinthMat);
  // Rotunda exterior drum foundation ring
  const drumBaseGeo = new THREE.LatheGeometry([
    new THREE.Vector2(16.72, -1.65),
    new THREE.Vector2(17.32, -1.65),
    new THREE.Vector2(17.32, 0.02),
    new THREE.Vector2(16.72, 0.02),
  ], 48);
  fExtraGeos.push(drumBaseGeo);
  const drumBaseMesh = new THREE.Mesh(drumBaseGeo, plinthMat);
  drumBaseMesh.castShadow = true;
  drumBaseMesh.receiveShadow = true;
  drumBaseMesh.userData.skipReflector = true;
  group.add(drumBaseMesh);
  // The pier boards bring their own snow texture
  pierWoodMat.userData.weathered = true;
  // So does the boat, which carries its snow on the thwarts
  boatGroup.traverse((o) => { if (o instanceof THREE.Mesh) o.material.userData.weathered = true; });
  for (const part of [group, southOutdoorGroup, northPierGroup, extDomeGroup]) weather(part);
  const weatherCount = 1800;
  const wPos = new Float32Array(weatherCount * 3);
  const wSeed = new Float32Array(weatherCount);
  for (let i = 0; i < weatherCount; i++) {
    const zonePick = i % 4;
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
    } else if (zonePick === 2) {
      // Helvetia Open-Sky Botanical Courtyard
      wPos[i * 3] = -42 + ((i * 3.7) % 12);
      wPos[i * 3 + 1] = (i * 1.3) % 11;
      wPos[i * 3 + 2] = -13 + ((i * 4.1) % 14);
    } else {
      // Camera-following lake/pier/island snowfall volume
      wPos[i * 3] = ((i * 5.9) % 44) - 22;
      wPos[i * 3 + 1] = ((i * 1.7) % 14) - 1.2;
      wPos[i * 3 + 2] = -60 + (((i * 6.1) % 44) - 22);
    }
    wSeed[i] = (i * 0.618) % 1;
  }
  const weatherGeo = new THREE.BufferGeometry();
  const weatherPosition = new THREE.BufferAttribute(wPos, 3).setUsage(THREE.DynamicDrawUsage);
  weatherGeo.setAttribute('position', weatherPosition);
  const wDotCan = document.createElement('canvas');
  wDotCan.width = wDotCan.height = 32;
  const wctx = wDotCan.getContext('2d')!;
  const wg = wctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  wg.addColorStop(0, 'rgba(255,255,255,0.95)');
  wg.addColorStop(0.42, 'rgba(255,255,255,0.52)');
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
  group.add(snowSeats);
  // One draw per material for all the masonry and metalwork that stands still
  const moving = [
    ...rower.hands, pavilion.group, boatGroup, boatHit, boatWakeMesh, telHit, fountainHit, valveMesh, extSwitchHit, extDome, plazaBfInst, curbDebrisInst,
    fRipple, fRippleOuter, fStreamGroup, fDrops, coinSplashRing, snowTrimGroup, snowSeats, landscape.group, lake.mesh, ...flagMeshes,
  ];
  const mergedGeos = [northPierGroup, southOutdoorGroup, extDomeGroup, leftOarPivot, rightOarPivot].flatMap((g) => mergeStatic(g, { keep: moving, ownsGeometry: false }));
  mergedGeos.push(...mergeStatic(boatGroup, { keep: [leftOarPivot, rightOarPivot, boatSnowGroup, rower.group], ownsGeometry: false }));
  mergedGeos.push(...mergeStatic(group, { keep: [...moving, northPierGroup, southOutdoorGroup, extDomeGroup], ownsGeometry: false }));
  // Lights stay out of the groups that get hidden: a changing light count rebuilds every shader
  group.add(...plazaLights);
  for (const o of group.children) if (o !== landscape.group && o !== lake.mesh) o.userData.lakeside = true;

  let weatherMode: WeatherMode = 'clear';
  let currentMoodKey: LightingMood = 'morning';
  let allowPlazaButterflies = true;

  function applyLamps(): void {
    const byDay = currentMoodKey === 'morning' && weatherMode === 'clear';
    const night = currentMoodKey === 'evening';
    const level = !extLampsOn ? 0 : byDay ? 0.1 : night ? 1 : 0.55;
    bollardGlowMat.emissiveIntensity = 0.04 + level * 2.6;
    extSconceGlowMat.emissiveIntensity = 0.04 + level * 2.1;
    for (const l of bollardLights) l.intensity = byDay ? 0 : level * 8.3;
    for (const l of plazaLights) l.intensity = byDay ? 0 : level * 26;
    lampPoolMat.opacity = byDay ? 0 : level * (night ? 0.30 : 0.10);
  }
  applyLamps();

  const applyWeatherVisuals = () => {
    const isSnow = weatherMode === 'snow';
    weatherPoints.visible = isSnow;
    snowTrimGroup.visible = isSnow;
    snowSeats.visible = isSnow;
    plazaBfInst.visible = allowPlazaButterflies && weatherMode === 'clear' && currentMoodKey !== 'evening';
    landscape.setWeather(weatherMode);
    applyLamps();
    terraceMat.color.set(currentMoodKey === 'evening' ? '#a7a7ac' : '#ffffff'); // moonlit paving stays below the sky
    boatSnowGroup.visible = isSnow && !boatUndocked;
    if (isSnow) {
      const snow = getPierSnow();
      pierWoodMat.map = snow.map;
      pierWoodMat.roughnessMap = snow.rough;
      pierWoodMat.normalMap = snow.normal;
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
        weatherMat.size = 0.24;
        weatherMat.opacity = 0.86;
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
  let lastCamX = 0;
  let lastCamZ = 0;
  const aground = (x: number, z: number) => {
    if (Math.hypot(x - ISLAND.x, z - ISLAND.z) > 19) return false;
    const [lx, lz] = toLocal(x, z);
    if (lx > -1.4 && lx < 3.7 && lz > 5 && lz < 15.6) return true; // the quay
    return [0, 1.3].some((r) => [0, 2, 4].some((a) => islandHeight(lx + Math.sin(a) * r, lz + Math.cos(a) * r) + ISLAND.floorY > -2.05));
  };
  let moored = false;
  let boatHeave = 0;
  let boatRoll = 0;
  let boatPitch = 0;
  let fountainScale = 1.0;

  return {
    group,
    lake,
    onPlanted: landscape.onPlanted,
    refineTerrain: landscape.refineTerrain,
    interactables,
    setCallbacks: (cbs) => {
      if (cbs.onSfx) onEnvSfx = cbs.onSfx;
      if (cbs.onBoardBoat) onBoardBoat = cbs.onBoardBoat;
      if (cbs.onUseTelescope) onUseTelescope = cbs.onUseTelescope;
    },
    noise: landscape.uniforms.tNoise.value as THREE.Texture,
    pavilion,
    boatAtIsland: () => moored,
    landOnIsland: () => {
      const [mx, mz] = MOORING.boat;
      if (Math.hypot(boatX - mx, boatZ - mz) > MOORING.reach + 3) return null;
      [boatX, boatZ] = MOORING.boat;
      boatYaw = MOORING.yaw;
      boatVel = boatTurnVel = 0;
      boatOccupied = isRowingActive = false;
      moored = true;
      boatGroup.position.set(boatX, boatBasePos.y + boatHeave, boatZ);
      boatGroup.rotation.set(boatPitch, boatYaw, boatRoll);
      boatHit.position.set(boatX, boatBasePos.y + 0.35, boatZ);
      boatHit.rotation.y = boatYaw;
      return MOORING.step;
    },
    getBoatTransform: () => ({ x: boatX, y: boatBasePos.y, z: boatZ, yaw: boatYaw, heave: boatHeave, roll: boatRoll, pitch: boatPitch }),
    updateBoatControl: (dt: number, fwd: number, turn: number, inBoat: boolean) => {
      boatOccupied = inBoat;
      if (inBoat) moored = false;
      if (!inBoat) {
        isRowingActive = false;
        return;
      }
      const cDt = Math.max(0, Math.min(0.05, dt));
      const rowing = Math.abs(fwd) > 0.05 || Math.abs(turn) > 0.05;
      isRowingActive = rowing;
      if (rowing) {
        boatUndocked = true;
        oarPhase += cDt * (2.5 + Math.abs(fwd) * 0.9);
      }
      stroke.wantLeft = THREE.MathUtils.clamp(fwd + turn * 0.8, -1, 1);
      stroke.wantRight = THREE.MathUtils.clamp(fwd - turn * 0.8, -1, 1);
      const targetTurn = -turn * 1.25;
      boatTurnVel = THREE.MathUtils.lerp(boatTurnVel, targetTurn, Math.min(1, cDt * 4.2));
      boatYaw += boatTurnVel * cDt;

      const accel = fwd * 4.6;
      boatVel += accel * cDt;
      boatVel *= Math.exp(-cDt * 1.85);
      boatVel = THREE.MathUtils.clamp(boatVel, -2.1, 4.2);

      // Boat bow faces local -Z; yaw rotates around +Y
      const nextX = THREE.MathUtils.clamp(boatX - Math.sin(boatYaw) * boatVel * cDt, -58, 62);
      const nextZ = THREE.MathUtils.clamp(boatZ - Math.cos(boatYaw) * boatVel * cDt, -150, -53);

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
      } else if (aground(nextX, nextZ)) {
        // Glide along the shore rather than stick to it
        if (!aground(nextX, boatZ)) boatX = nextX;
        else if (!aground(boatX, nextZ)) boatZ = nextZ;
        boatVel *= 0.6;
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
      moored = false;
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
      pavilion.setMood(mood);
      const r = setMood(mood);
      curSunDir = r.sunDir;
      curSunCol = r.sunColor;
      curHorizon = r.skyHorizon;
      applyWeatherVisuals();
      return r;
    },
    furnish: (furniture) => {
      weather(furniture);
      group.add(furniture);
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
      lake.setMirrorConfig?.(profile.lakeMirrorEnabled, profile.lakeUpdateInterval, profile.lakeMirrorSize);
      landscape.setQualityTier(preset);
    },
    updateVisibility: (camX: number, camZ: number, camY = 0) => {
      lastCamX = camX;
      lastCamZ = camZ;
      // Entrance door and lake window can be seen from the whole axis; what the camera looks away from is culled
      const isHigh = camY > 11.8;
      const outside = isHigh || isOutsideBuilding(camX, camZ, camY);
      const onAxis = Math.abs(camX) < 18 && camZ > -37 && camZ < 25;
      const inWing = !outside && Math.abs(camX) > 21 && Math.abs(camX) < 54.2 && camZ > -28.2 && camZ < 13.8;
      southOutdoorGroup.visible = camZ > 14.0 || outside || onAxis;
      northPierGroup.visible = camZ < -14.0 || (outside && camZ < 16.0) || onAxis;
      extDomeGroup.visible = outside;
      landscape.setGroundVisible(!inWing);
      lake.mesh.visible = !inWing;
      pavilion.group.visible = camZ < -14 || (outside && camZ < 16) || (onAxis && camZ < 10);
      if (camZ < -40 || outside) pavilion.update(camX, camZ);
      lake.setMirrorActive?.(camZ <= -10.0 || (outside && camZ < 15.0));
    },
    forceLakeReflectorRefresh: () => {
      lake.forceNextRender?.();
    },
    update: (time: number) => {
      const dt = Math.max(0, Math.min(0.05, time - lastEnvTime));
      lastEnvTime = time;
      landscape.update(time);
      seecafe.update(time);
      boatSnowGroup.visible = weatherMode === 'snow' && !boatUndocked;
      lake.update(time, curSunDir, curSunCol, curHorizon);
      // Gentle Wooden Alpine Rowboat wave heave/roll + live mooring rope & oar rowing stroke
      boatHeave = Math.sin(time * 1.15) * 0.048 + Math.sin(time * 2.1) * 0.015;
      boatRoll = Math.sin(time * 0.92 + 0.6) * 0.036;
      boatPitch = Math.cos(time * 1.08) * 0.022;
      boatGroup.position.set(boatX, boatBasePos.y + boatHeave, boatZ);
      boatGroup.rotation.set(boatPitch, boatYaw, boatRoll - boatTurnVel * 0.06);
      updateMooringRope(boatHeave, boatRoll, boatPitch);
      rower.setVisible(boatOccupied);
      if (boatOccupied) {
        const ease = Math.min(1, dt * 5);
        stroke.left += ((isRowingActive ? stroke.wantLeft : 0) - stroke.left) * ease;
        stroke.right += ((isRowingActive ? stroke.wantRight : 0) - stroke.right) * ease;
        // Facing the bow, the hands push forward while the blade is in the water and come back with it lifted
        const swing = -Math.cos(oarPhase), pull = Math.sin(oarPhase);
        for (const [pivot, side, work] of [[leftOarPivot, 1, stroke.left], [rightOarPivot, -1, stroke.right]] as const) {
          const power = Math.min(1, Math.abs(work) * 1.4);
          const wet = THREE.MathUtils.smoothstep(pull * Math.sign(work), -0.25, 0.45);
          const y = side * (1.06 + swing * 0.3 * power);
          const x = THREE.MathUtils.lerp(-0.3, THREE.MathUtils.lerp(-0.25, -0.425, wet), power);
          pivot.rotation.x += (x - pivot.rotation.x) * Math.min(1, dt * 12);
          pivot.rotation.y += (y - pivot.rotation.y) * Math.min(1, dt * 12);
        }
        const beat = Math.floor(oarPhase / (Math.PI * 2));
        if (beat !== stroke.beat) { stroke.beat = beat; if (isRowingActive) onEnvSfx?.('oar'); }
        rower.update(swing * Math.min(1, Math.abs(stroke.left) + Math.abs(stroke.right)));
      } else {
        stroke.left = stroke.right = 0;
        leftOarPivot.rotation.x = THREE.MathUtils.lerp(leftOarPivot.rotation.x, 0.04, Math.min(1, dt * 4));
        leftOarPivot.rotation.y = THREE.MathUtils.lerp(leftOarPivot.rotation.y, 0.12, Math.min(1, dt * 4));
        rightOarPivot.rotation.x = THREE.MathUtils.lerp(rightOarPivot.rotation.x, 0.04, Math.min(1, dt * 4));
        rightOarPivot.rotation.y = THREE.MathUtils.lerp(rightOarPivot.rotation.y, -0.12, Math.min(1, dt * 4));
      }
      if (boatUndocked && Math.abs(boatVel) > 0.15) {
        boatWakeMesh.visible = true;
        boatWakeMesh.position.set(boatX + Math.sin(boatYaw) * 1.65, -1.565, boatZ + Math.cos(boatYaw) * 1.65);
        boatWakeMesh.rotation.y = boatYaw;
        const wPulse = (time * 0.9) % 1.0;
        boatWakeMesh.scale.setScalar(0.92 + wPulse * 0.45);
        boatWakeMat.opacity = (0.55 + 0.45 * Math.sin(wPulse * Math.PI)) * Math.min(0.32, Math.abs(boatVel) * 0.09);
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
      fountainWater.setFlow(fountainScale);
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
        // Each tier draws a prefix of the same interleaved courtyard, plaza and lake particles.
        const count = Math.min(weatherCount, weatherGeo.drawRange.count);
        const arr = wPos;
        const night = currentMoodKey === 'evening';
        for (let i = 0; i < count; i++) {
          const s = wSeed[i];
          if (night) {
            arr[i * 3] += Math.sin(time * 0.9 + s * 20) * 0.008;
            arr[i * 3 + 1] += Math.cos(time * 0.7 + s * 16) * 0.006;
          } else {
            arr[i * 3 + 1] -= 0.025 + s * 0.022;
            arr[i * 3] += Math.sin(time * 0.6 + s * 18) * 0.008;
            if (arr[i * 3 + 1] < -1.2) arr[i * 3 + 1] = 12.5;
            if (i % 4 === 3 && lastCamZ < -45) {
              while (arr[i * 3] - lastCamX > 22) arr[i * 3] -= 44;
              while (arr[i * 3] - lastCamX < -22) arr[i * 3] += 44;
              while (arr[i * 3 + 2] - lastCamZ > 22) arr[i * 3 + 2] -= 44;
              while (arr[i * 3 + 2] - lastCamZ < -22) arr[i * 3 + 2] += 44;
            }
          }
        }
        // A culled frame may still have a pending range. The current prefix supersedes it.
        weatherPosition.clearUpdateRanges();
        if (count < weatherCount) weatherPosition.addUpdateRange(0, count * 3);
        weatherPosition.needsUpdate = true;
      }
      dropPhase.value = (time * 1.1) % 1;
      fRipple.scale.setScalar(0.94 + Math.sin(time * 2.2) * 0.08);
      fRippleOuter.scale.setScalar(0.96 + Math.cos(time * 1.7) * 0.07);
    },
    dispose: () => {
      landscape.dispose();
      seecafe.dispose();
      pavilion.dispose();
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
      fountainWater.dispose();
      fRippleMat.dispose();
      fRippleOuterMat.dispose();
      fImpactRingMat.dispose();
      fBowlFoamMat.dispose();
      fRingMat.dispose();
      fGrateTex.dispose();
      fDrainRingMat.dispose();
      fDrainRingGeo.dispose();
      plazaInlayMat.dispose();
      fluteGrooveMat.dispose();
      stairDrainGeo.dispose();
      welTex.dispose();
      mergedGeos.forEach((g) => g.dispose());
      linenTex.dispose();
      blindMat.dispose();
      curbDebrisGeo.dispose();
      curbDebrisMat.dispose();
      fExtraGeos.forEach((g) => g.dispose());
      postGeo.dispose();
      terraceMat.dispose();
      pNormTex.dispose();
      copingMat.dispose();
      plinthMat.dispose();
      bronzeRailMat.dispose();
      planterGeo.dispose();
      if (pierSnow) Object.values(pierSnow).forEach((t) => t.dispose());
      pierClearNormalTex.dispose();
      domeNorm.dispose();
      boatWoodTex.dispose();
      boatWoodNorm.dispose();
      pRoughTex.dispose();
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
      rower.dispose();
      boatWakeGeo.dispose();
      boatWakeTex.dispose();
      boatWakeMat.dispose();
      hullGeo.dispose();
      gunwaleGeo.dispose();
      moorSegGeo.dispose();
      gravelMat.dispose();
      parkWalkGeo.dispose();
      parkWallGeo.dispose();
      parkCapGeo.dispose();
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
      vlGeo.dispose();
      vlDotTex.dispose();
      vlMat.dispose();
      snowNormTex.dispose();
      lake.dispose();
    },
  };
}
