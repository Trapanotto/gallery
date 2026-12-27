import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DIMENSIONS,
  PARTITION_WALLS,
  BENCHES,
  FURNITURE,
  CATEGORIES,
  type QualityPreset,
} from './architecture-spec.ts';
import { TIER_PROFILES } from './device-profile.ts';
import type { MaterialLibrary } from './materials.ts';
import { createReflectivePool, type AnimatedWaterSurface } from './water.ts';
import { createPolishedFloor, type PolishedFloor } from './polished-floor.ts';
import { createRoomPicture } from './room-picture.ts';
import { createGlassSheen } from './glass.ts';
import { createCeilingDetail } from './ceiling.ts';
import { buildSculpturalTree, createBotanicalSprigTexture, createCourtyardFoliage, type FoliageSystem } from './foliage.ts';
import { createMuseumFurnishings } from './furnishings.ts';
import { mergeStatic } from './merge-static.ts';
import { createSanctuaryAndVault, type SanctuarySystem, type InteractiveTarget } from './sanctuary.ts';
import { loadPHModel } from './ph-models.ts';
import { createLivedIn } from './lived-in.ts';
import type { SoundEffectKind } from './audio.ts';
import { isOutsideBuilding } from './navigation.ts';

export interface OutdoorDoorState {
  southOpen: boolean;
  northOpen: boolean;
  courtyardOpen: boolean;
}

export interface BuiltArchitecture {
  group: THREE.Group;
  pools: AnimatedWaterSurface[];
  floorReflectors: PolishedFloor[];
  foliage: FoliageSystem;
  /** Stands on the terrace; the environment takes it over, weather and all. */
  outdoorFurniture: THREE.Group;
  /** Shows on the easels upstairs what their painters were copying. */
  paintCopies: (hung: Array<{ position: readonly number[]; normal?: readonly number[]; src: string }>) => void;
  sanctuary: SanctuarySystem;
  interactables: InteractiveTarget[];
  setCallbacks: (cbs: { onSfx?: (k: SoundEffectKind) => void; onToggleLights?: (zone: 'rotunda' | 'helvetia' | 'oneiric') => boolean; onOpenCatalog?: (id: string) => void }) => void;
  furnishingsInteractables: InteractiveTarget[];
  getDoorStates: () => OutdoorDoorState;
  godRayMat: THREE.ShaderMaterial;
  dustPoints: THREE.Points;
  coveMaterials: THREE.MeshStandardMaterial[];
  helvetiaCoveMaterials: THREE.MeshStandardMaterial[];
  oneiricCoveMaterials: THREE.MeshStandardMaterial[];
  oneiricAccentMaterials: THREE.MeshStandardMaterial[];
  skylightGlowMat: THREE.MeshStandardMaterial;
  setFloorReflectionsVisible: (visible: boolean) => void;
  setQualityTier: (preset: QualityPreset) => void;
  updateVisibility: (camX: number, camZ: number, camY?: number) => void;
  forceReflectorsRefresh: () => void;
  setSun: (dir: THREE.Vector3) => void;
  splashPool: (x: number, z: number, strength?: number) => void;
  update: (dt: number, time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, playerPos: THREE.Vector3) => void;
  dispose: () => void;
}

/**
 * Generates a true 3D 24-flute concave classical limestone column shaft with subtle entasis!
 */
/** Round door pulls on standoffs, one on each side of a leaf that lies in the x–y plane. */
function makePullBars(length = 1.1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(new THREE.CylinderGeometry(0.015, 0.015, length, 14).translate(0, 0, side * 0.115));
    for (const y of [-0.38, 0.38]) parts.push(new THREE.CylinderGeometry(0.009, 0.009, 0.07, 10).rotateX(Math.PI / 2).translate(0, y * length, side * 0.08));
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

function createFlutedColumnGeometry(topR: number, botR: number, height: number, flutes = 24): THREE.BufferGeometry {
  const segR = flutes * 4;
  const segH = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let iy = 0; iy <= segH; iy++) {
    const t = iy / segH;
    // Gentle classical entasis curve
    const entasis = Math.sin(t * Math.PI) * 0.024;
    const baseR = THREE.MathUtils.lerp(botR, topR, t) + entasis;
    const y = (t - 0.5) * height;
    // Fade flutes softly to smooth collar at very top & bottom
    const fluteFade = THREE.MathUtils.smoothstep(t, 0.0, 0.06) * (1 - THREE.MathUtils.smoothstep(t, 0.94, 1.0));
    for (let ix = 0; ix <= segR; ix++) {
      const u = ix / segR;
      const a = u * Math.PI * 2;
      const groove = Math.sin(a * flutes) * 0.5 + 0.5;
      const r = baseR - Math.pow(groove, 1.6) * 0.032 * fluteFade;
      positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
      uvs.push(u * 2, t * 6.4); // same scale both ways, or the grain reads as timber
    }
  }
  const stride = segR + 1;
  for (let iy = 0; iy < segH; iy++) {
    for (let ix = 0; ix < segR; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // First and last column of vertices coincide: share their normal, or a seam runs up the shaft
  const nor = geo.attributes.normal;
  const n = new THREE.Vector3(), m = new THREE.Vector3();
  for (let iy = 0; iy <= segH; iy++) {
    const a = iy * stride, b = a + segR;
    n.fromBufferAttribute(nor, a).add(m.fromBufferAttribute(nor, b)).normalize();
    nor.setXYZ(a, n.x, n.y, n.z);
    nor.setXYZ(b, n.x, n.y, n.z);
  }
  return geo;
}

function makeEngravedSignTexture(
  kicker: string,
  title: string,
  accent: string,
  dark: boolean,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  // Transparent background so typography reads like real lettering painted directly onto the plaster wall!
  ctx.clearRect(0, 0, c.width, c.height);

  ctx.fillStyle = accent;
  ctx.fillRect(18, 28, 56, 4);

  ctx.fillStyle = dark ? '#d2c2a3' : '#2e2820';
  ctx.font = '600 27px Inter, Arial, sans-serif';
  ctx.fillText(kicker.toUpperCase(), 18, 72);

  ctx.fillStyle = dark ? '#f4efe6' : '#0a0b0a';
  ctx.font = '600 58px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, 18, 142, 990);
  // Hairlines this fine fade away across a room
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = ctx.fillStyle;
  ctx.strokeText(title, 18, 142, 990);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function makeSoftDotTexture(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,248,232,1.0)');
  g.addColorStop(0.35, 'rgba(255,244,220,0.45)');
  g.addColorStop(1, 'rgba(255,244,220,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Printed faces stay smooth; the automatic stone relief would pit the lettering. */
function printed<T extends THREE.Material>(mat: T): T {
  mat.userData.skipAutoPbr = true;
  return mat;
}

function makeFriezeTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1536;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  // Warm veined Jura-limestone plaque backing harmonizing with travertine entablature (zero sterile white!)
  ctx.fillStyle = '#cfc3ad';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let k = 0; k < 340; k++) {
    const shade = k % 3;
    ctx.fillStyle = shade === 0 ? 'rgba(92,76,54,0.08)' : shade === 1 ? 'rgba(156,140,116,0.09)' : 'rgba(246,238,220,0.09)';
    ctx.fillRect((k * 131) % 1536, (k * 47) % 192, 48 + (k % 96), 3 + (k % 6));
  }
  ctx.strokeStyle = 'rgba(72,58,42,0.26)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, c.width - 20, c.height - 20);
  ctx.strokeStyle = 'rgba(248,240,224,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(15, 15, c.width - 30, c.height - 30);
  ctx.fillStyle = 'rgba(20,16,12,0.34)';
  ctx.font = '600 68px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2 + 2, c.height / 2 + 7);
  ctx.fillStyle = '#282017';
  ctx.fillText(text, c.width / 2, c.height / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function buildMuseumArchitecture(mats: MaterialLibrary): BuiltArchitecture {
  const group = new THREE.Group();
  const pools: AnimatedWaterSurface[] = [];
  const floorReflectors: PolishedFloor[] = [];
  const coveMaterials: THREE.MeshStandardMaterial[] = [];
  const helvetiaCoveMaterials: THREE.MeshStandardMaterial[] = [];
  const oneiricCoveMaterials: THREE.MeshStandardMaterial[] = [];
  const oneiricAccentMaterials: THREE.MeshStandardMaterial[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const matIds = new Map<THREE.Material, number>();
  let nextMatId = 1;
  const getMatId = (m: THREE.Material) => {
    let id = matIds.get(m);
    if (!id) { id = nextMatId++; matIds.set(m, id); }
    return id;
  };
  const boxBuckets = new Map<string, { mat: THREE.Material; cast: boolean; receive: boolean; skipGTAO: boolean; geos: THREE.BufferGeometry[] }>();

  // Jura limestone comes in slabs of one size, whatever the body it clads: courses run through
  // from pier to wall, and a narrow pier shows whole slabs instead of a squeezed picture of many
  const SLABS = 9.4 * 1.4; // metres per picture, times the repeat of the material
  const layStone = (geo: THREE.BufferGeometry, mat: THREE.Material, arc?: number) => {
    if (mat !== mats.travertine && mat !== mats.travertineDark) return;
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
      if (ny > 0.7) uv.setXY(i, x / SLABS, z / SLABS);
      else uv.setXY(i, (nx > nz ? z + 3.1 : arc !== undefined ? arc + x : x) / SLABS, y / SLABS);
    }
  };
  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    cast = false,
    receive = true,
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(x, y, z);
    layStone(geo, mat);
    const skipGTAO = mat === mats.glassLowIron || mat === mats.glassSkylight;
    const key = `${getMatId(mat)}|${cast ? 1 : 0}|${receive ? 1 : 0}|${skipGTAO ? 1 : 0}`;
    let b = boxBuckets.get(key);
    if (!b) {
      b = { mat, cast, receive, skipGTAO, geos: [] };
      boxBuckets.set(key, b);
    }
    b.geos.push(geo);
  };

  // World-space planar top/bottom UVs so multi-slab wing floors align seamlessly with ZERO diagonal sheen seam!
  const addWorldUVFloorBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    tileScale: number,
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(x, y, z);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(norm.getY(i)) > 0.5) {
        uv.setXY(i, pos.getX(i) * tileScale, pos.getZ(i) * tileScale);
      }
    }
    uv.needsUpdate = true;
    const key = `${getMatId(mat)}|0|1|0`;
    let b = boxBuckets.get(key);
    if (!b) {
      b = { mat, cast: false, receive: true, skipGTAO: false, geos: [] };
      boxBuckets.set(key, b);
    }
    b.geos.push(geo);
  };

  const addBoxMesh = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    cast = false,
    receive = true,
  ) => {
    const geo = trackGeo(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    if (mat === mats.glassLowIron || mat === mats.glassSkylight) {
      mesh.userData.skipGTAO = true;
    }
    group.add(mesh);
    return mesh;
  };

  const addContactShadow = (x: number, y: number, z: number, sx: number, sz: number, opacity = 0.72) => {
    const geo = trackGeo(new THREE.PlaneGeometry(sx, sz));
    geo.rotateX(-Math.PI / 2);
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: mats.contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y + 0.016, z);
    m.userData.skipGTAO = true;
    group.add(m);
  };

  const warmCoveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffe5bf',
      emissive: '#ffcf91',
      emissiveIntensity: 1.55,
      roughness: 0.4,
    }),
  );
  coveMaterials.push(warmCoveMat);

  const coolCoveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#e6eff7',
      emissive: '#d8e7f5',
      emissiveIntensity: 0.95,
      roughness: 0.4,
    }),
  );
  helvetiaCoveMaterials.push(coolCoveMat);

  // Soft muted amber cove strictly for Oneiric (bound to light-switch-oneiric)
  const oneiricCoveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#c9a476',
      emissive: '#a87d4a',
      emissiveIntensity: 0.42,
      roughness: 0.5,
    }),
  );
  oneiricCoveMaterials.push(oneiricCoveMat);
  // Gently lifted dark architectural acoustic soffit for Oneiric outer ceilings (warm-neutral -> zero cool-blue glow band!)
  const oneiricSoffitMat = trackMat(mats.plasterDark.clone());
  oneiricSoffitMat.color.set('#535562'); // amber light on a blue ceiling would turn it olive
  oneiricSoffitMat.emissive.set('#191819');
  oneiricSoffitMat.emissiveIntensity = 0.28;
  oneiricSoffitMat.roughness = 0.78;
  oneiricSoffitMat.envMapIntensity = 0.72;

  const skylightGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#eef5fb',
      emissive: '#dfecf7',
      emissiveIntensity: 0.9,
      roughness: 0.25,
      side: THREE.DoubleSide,
    }),
  );

  // =========================================================================
  // 1. GRAND ENTRY PORTICO (Compression space, z in [16, 25], x in [-8.5, 8.5])
  // =========================================================================
  // Slight vertical separation (-0.008) guarantees ZERO coplanar Z-fighting with rotFloor (y = 0.0)!
  addBox(17.4, 0.3, 8.9, 0, -0.158, 20.85, mats.basaltFloor, false, true);
  // Ceremonial travertine carpet inlay guiding the eye straight North (strictly south of rotFloorRefl!)
  addBox(6.6, 0.016, 8.8, 0, 0.004, 20.85, mats.travertineFloor, false, true);
  for (const sx of [-3.34, 3.34]) {
    addBox(0.08, 0.018, 8.8, sx, 0.006, 20.85, mats.brass, false, true);
  }
  // Crisp brushed-brass floor threshold transition strips framing portico dark side wing inlays (seated onto -0.008 basalt!)
  for (const sx of [-4.72, 4.72]) {
    addBox(0.08, 0.020, 9.0, sx, 0.002, 20.6, mats.brass, false, true);
  }
  // Portico ceiling with smooth warm honed limestone soffit (zero coarse stipple!)
  const porticoCeilMat = trackMat(mats.travertineSmooth.clone());
  porticoCeilMat.color.set('#e5ddd0');
  porticoCeilMat.normalScale.set(0.08, 0.08);
  porticoCeilMat.roughness = 0.88;
  addBox(17.8, 0.4, 8.2, 0, DIMENSIONS.ENTRY_HEIGHT + 0.2, 21.2, porticoCeilMat, true, true);
  for (const cz of [18.5, 21.8]) {
    addBox(11.0, 0.05, 0.18, 0, DIMENSIONS.ENTRY_HEIGHT - 0.02, cz, warmCoveMat);
    for (const dx of [-4.2, 4.2]) {
      const dl = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.14, 16)), warmCoveMat);
      dl.rotation.x = Math.PI / 2;
      dl.position.set(dx, DIMENSIONS.ENTRY_HEIGHT - 0.015, cz);
      dl.userData.skipGTAO = true;
      group.add(dl);
    }
  }
  // Side walls split cleanly around WC Temple (East) and Secret Vault (West) doorways (z in [19.4, 21.8])
  for (const s of [-1, 1]) {
    addBox(0.55, DIMENSIONS.ENTRY_HEIGHT, 3.4, s * 8.6, DIMENSIONS.ENTRY_HEIGHT / 2, 17.7, mats.travertine, true, true);
    addBox(0.55, DIMENSIONS.ENTRY_HEIGHT, 3.4, s * 8.6, DIMENSIONS.ENTRY_HEIGHT / 2, 23.5, mats.travertine, true, true);
    addBox(0.55, 2.0, 2.4, s * 8.6, 4.6, 20.6, mats.travertine, true, true);
  }
  // South Entrance Wall split cleanly around openable monumental double doors (x in [-2.4, +2.4], y in [0, 4.2])
  addBox(6.4, DIMENSIONS.ENTRY_HEIGHT, 0.6, -5.6, DIMENSIONS.ENTRY_HEIGHT / 2, 25.3, mats.travertineDark, true, true);
  addBox(6.4, DIMENSIONS.ENTRY_HEIGHT, 0.6, 5.6, DIMENSIONS.ENTRY_HEIGHT / 2, 25.3, mats.travertineDark, true, true);
  addBox(4.8, 1.4, 0.6, 0, 4.9, 25.3, mats.travertineDark, true, true);
  // Architectural Stiled Bronze-and-Glass Monumental South Main Doors (start open!)
  const buildSouthDoorLeaf = (sign: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(sign * 2.36, 0.032, 25.25); // clears 30mm entrance doormat when closed!
    const dir = -sign; // extends inward toward x=0
    const cx = dir * 1.17;
    const leafParts: Array<[number, number, number, number, number, number, THREE.Material]> = [
      // Outer blackened-bronze perimeter stiles & rails
      [0.20, 4.128, 0.14, dir * 0.10, 2.064, 0, mats.bronzeDark],
      [0.20, 4.128, 0.14, dir * 2.24, 2.064, 0, mats.bronzeDark],
      [2.34, 0.388, 0.14, cx, 0.194, 0, mats.bronzeDark],
      [2.34, 0.30, 0.14, cx, 3.978, 0, mats.bronzeDark],
      [2.34, 0.18, 0.14, cx, 1.208, 0, mats.bronzeDark],
      // Solid lower satin-bronze kick panel
      [1.94, 0.78, 0.10, cx, 0.768, 0, mats.bronze],
      // Satin-bronze flanking rails framing tall central low-iron glazed sidelight
      [0.52, 2.54, 0.10, dir * 0.46, 2.568, 0, mats.bronze],
      [0.52, 2.54, 0.10, dir * 1.88, 2.568, 0, mats.bronze],
    ];
    for (const [pw, ph, pd, px, py, pz, pm] of leafParts) {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pw, ph, pd)), pm);
      m.position.set(px, py, pz);
      m.castShadow = true;
      pivot.add(m);
    }
    const lite = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 2.54, 0.04)), mats.glassLowIron);
    lite.position.set(cx, 2.568, 0);
    lite.userData.skipGTAO = true;
    pivot.add(lite);
    // Twin vertical brushed-brass pull bars with standoff brackets on inside & outside
    for (const sz of [-0.14, 0.14]) {
      const bar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 1.38, 12)), mats.brass);
      bar.position.set(dir * 2.08, 1.528, sz);
      pivot.add(bar);
      for (const sy of [1.018, 2.038]) {
        const br = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 8)), mats.brass);
        br.rotation.x = Math.PI / 2;
        br.position.set(dir * 2.08, sy, sz * 0.6);
        pivot.add(br);
      }
    }
    const hitMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.34, 4.128, 0.28)), trackMat(new THREE.MeshBasicMaterial({ visible: false })));
    hitMesh.position.set(cx, 2.064, 0);
    hitMesh.userData.skipGTAO = true;
    hitMesh.userData.skipReflector = true;
    pivot.add(hitMesh);
    group.add(pivot);
    return { pivot, hitMesh };
  };
  const { pivot: southDoorL, hitMesh: sdMeshL } = buildSouthDoorLeaf(-1);
  const { pivot: southDoorR, hitMesh: sdMeshR } = buildSouthDoorLeaf(1);
  let southOpen = true;
  let southAngle = 1.36;
  southDoorL.rotation.y = southAngle;
  southDoorR.rotation.y = -southAngle;
  // Fluted entry piers framing the grand North archway into the Rotunda + honed Valser plinths & brass collars
  for (const sx of [-6.5, -5.0, 5.0, 6.5]) {
    addBox(0.75, DIMENSIONS.ENTRY_HEIGHT, 0.85, sx, DIMENSIONS.ENTRY_HEIGHT / 2, 16.5, mats.travertineDark, true, true);
    addBox(0.86, 0.22, 0.96, sx, 0.11, 16.5, mats.valserMonolith, false, true);
    addBox(0.88, 0.03, 0.98, sx, 0.23, 16.5, mats.brass, false, true);
  }
  // Wide corner return seals closing faint outer-pier slivers in Entry Portico
  for (const s of [-1, 1]) {
    addBox(2.2, DIMENSIONS.ENTRY_HEIGHT, 1.4, s * 7.8, DIMENSIONS.ENTRY_HEIGHT / 2, 16.6, mats.travertineDark, false, true);
  }
  // Engraved stone frieze mounted cleanly below Rotunda cornice with crisp brass border frame
  const friezeTex = makeFriezeTexture('KUNSTHALLE  TRAPANOTTO');
  disposables.push(friezeTex);
  const friezeMat = trackMat(new THREE.MeshStandardMaterial({ map: friezeTex, color: '#cfc8bb', roughness: 0.65, metalness: 0.04 }));
  const friezeMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8.6, 0.96)), friezeMat);
  friezeMesh.position.set(0, 5.02, 17.108);
  friezeMesh.rotation.y = 0; // faces +Z toward entering visitor
  group.add(friezeMesh);
  addBox(8.76, 0.05, 0.06, 0, 5.51, 17.09, mats.brass);
  addBox(8.76, 0.05, 0.06, 0, 4.53, 17.09, mats.brass);
  addBox(0.05, 1.03, 0.06, -4.36, 5.02, 17.09, mats.brass);
  addBox(0.05, 1.03, 0.06, 4.36, 5.02, 17.09, mats.brass);
  // Header lintel above archway sealing drum seam cleanly with smooth honed limestone soffit underside
  const porticoSoffitMat = trackMat(mats.travertineSmooth.clone());
  porticoSoffitMat.color.set('#d3cabb');
  porticoSoffitMat.map = null; // stretched grain read as timber
  porticoSoffitMat.normalScale.set(0.08, 0.08);
  porticoSoffitMat.roughness = 0.86;
  addBox(17.8, 1.168, 1.20, 0, 5.008, 16.54, porticoSoffitMat, true, true); // top 5.592 < 5.596 CeilingDetail, seals 3 cm sky gap!
  // Portico baseboards split cleanly around WC Temple, Secret Vault & Lift doorways
  addBox(0.06, 0.16, 3.4, -8.3, 0.08, 17.7, mats.bronzeDark);
  addBox(0.06, 0.16, 3.4, -8.3, 0.08, 23.5, mats.bronzeDark);
  addBox(0.06, 0.16, 3.4, 8.3, 0.08, 17.7, mats.bronzeDark);
  addBox(0.06, 0.16, 0.62, 8.3, 0.08, 22.11, mats.bronzeDark);
  addBox(0.06, 0.16, 0.82, 8.3, 0.08, 24.79, mats.bronzeDark);

  // =========================================================================
  // 2. PANTHEON OCULUS ROTUNDA (r = 16.8m, coffered dome + reflecting pool)
  // =========================================================================
  // Outer ring floor around the recessed pool (r from 4.8 to 17.2)
  const rotFloorGeo = trackGeo(new THREE.RingGeometry(DIMENSIONS.ROTUNDA_POOL_R, DIMENSIONS.ROTUNDA_OUTER_R + 0.5, 72));
  rotFloorGeo.rotateX(-Math.PI / 2);
  const rotFloor = new THREE.Mesh(rotFloorGeo, mats.travertineFloor);
  rotFloor.position.set(0, 0, 0);
  rotFloor.receiveShadow = true;
  group.add(rotFloor);

  // Subtle matte-satin brass radial floor compass lines radiating across the Rotunda stone (zero grazing dots!)
  const outerBrassRingOrder = 1; // after the floor, which would otherwise cover them
  const brassCompassMat = mats.brass.clone();
  brassCompassMat.color.set('#b8975c');
  brassCompassMat.metalness = 0.52;
  brassCompassMat.roughness = 0.64;
  brassCompassMat.clearcoat = 0.0;
  brassCompassMat.envMapIntensity = 0.35;
  brassCompassMat.depthWrite = false; // flush inlays: biased depth would show as a step to the AO
  brassCompassMat.polygonOffset = true;
  brassCompassMat.roughness = 0.46;
  brassCompassMat.polygonOffsetFactor = -6;
  brassCompassMat.polygonOffsetUnits = -6;
  trackMat(brassCompassMat);
  const brassRingGeo = trackGeo(new THREE.RingGeometry(8.6, 8.69, 72));
  brassRingGeo.rotateX(-Math.PI / 2);
  const brassRing = new THREE.Mesh(brassRingGeo, brassCompassMat);
  brassRing.renderOrder = outerBrassRingOrder;
  brassRing.position.set(0, 0.015, 0);
  group.add(brassRing);
  const outerBrassRingGeo = trackGeo(new THREE.RingGeometry(12.22, 12.30, 72));
  outerBrassRingGeo.rotateX(-Math.PI / 2);
  const outerBrassRing = new THREE.Mesh(outerBrassRingGeo, brassCompassMat);
  outerBrassRing.renderOrder = outerBrassRingOrder;
  outerBrassRing.position.set(0, 0.015, 0);
  group.add(outerBrassRing);

  // Curved Rotunda Drum Wall merged cleanly into boxBuckets (cuts ~90 draw calls!)
  const segCount = 48;
  const segArc = (2 * Math.PI * DIMENSIONS.ROTUNDA_OUTER_R) / segCount;
  const pushDrumBox = (w: number, h: number, d: number, x: number, y: number, z: number, rotY: number, mat: THREE.Material, cast = false, receive = true) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(0, y, 0);
    layStone(geo, mat, -rotY * Math.hypot(x, z));
    geo.rotateY(rotY);
    geo.translate(x, 0, z);
    const key = `${getMatId(mat)}|${cast ? 1 : 0}|${receive ? 1 : 0}|0`;
    let b = boxBuckets.get(key);
    if (!b) { b = { mat, cast, receive, skipGTAO: false, geos: [] }; boxBuckets.set(key, b); }
    b.geos.push(geo);
  };
  for (let i = 0; i < segCount; i++) {
    const angle = (i + 0.5) * ((2 * Math.PI) / segCount);
    const rSeg = DIMENSIONS.ROTUNDA_OUTER_R + (i % 2) * 0.004;
    const cx = Math.cos(angle) * rSeg;
    const cz = Math.sin(angle) * rSeg;
    const rotY = -angle + Math.PI / 2;

    const isSouthOpening = cz > 10 && Math.abs(cx) < 6.4;
    const isWingOpening = Math.abs(cx) > 12 && Math.abs(cz) < DIMENSIONS.WING_PORTAL_HALF_Z + 0.25;
    const isNorthOpening = cz < -6 && Math.abs(cx) < 14.0;

    // Lower drum segment (0 -> 5.6m)
    if (!isSouthOpening && !isWingOpening && !isNorthOpening) {
      pushDrumBox(segArc + 0.06, DIMENSIONS.MEZZ_Y, 0.65, cx, DIMENSIONS.MEZZ_Y / 2, cz, rotY, mats.travertine, true, true);
    }

    // Upper drum segment (5.6 -> 11.4m) — stays open over West/East portals & North Apse!
    if (!isWingOpening && !isNorthOpening) {
      pushDrumBox(segArc + 0.06, DIMENSIONS.ROTUNDA_SPRING_Y - DIMENSIONS.MEZZ_Y, 0.65, cx, (DIMENSIONS.MEZZ_Y + DIMENSIONS.ROTUNDA_SPRING_Y) / 2, cz, rotY, mats.travertine, true, true);
      if (cz > DIMENSIONS.ROTUNDA_MEZZ_Z_CUT) {
        const k = (rSeg - 0.31) / rSeg; // skirting along the balcony, closing the joint to the wall
        pushDrumBox(segArc, 0.14, 0.06, cx * k, DIMENSIONS.MEZZ_Y + 0.07, cz * k, rotY, mats.bronzeDark, true, true);
      }
    }

    // Architectural arch spandrels above Wing portals (South handled cleanly by wide Entry lintel!)
    if (isWingOpening) {
      pushDrumBox(segArc + 0.06, 0.55, 0.72, cx, 5.55, cz, rotY, mats.travertineDark, false, true);
      pushDrumBox(segArc + 0.06, 0.85, 0.72, cx, 10.98, cz, rotY, mats.travertineDark, false, true);
    }
  }

  // Classical cornice ring + concealed warm cove light right under Dome Springing (y = 11.4m)
  const corniceGeo = trackGeo(new THREE.TorusGeometry(DIMENSIONS.ROTUNDA_OUTER_R - 0.32, 0.28, 12, 72));
  corniceGeo.rotateX(Math.PI / 2);
  const cornice = new THREE.Mesh(corniceGeo, mats.travertineDark);
  cornice.position.set(0, DIMENSIONS.ROTUNDA_SPRING_Y, 0);
  group.add(cornice);
  const rotCoveGeo = trackGeo(new THREE.TorusGeometry(DIMENSIONS.ROTUNDA_OUTER_R - 0.55, 0.08, 8, 72));
  rotCoveGeo.rotateX(Math.PI / 2);
  const rotCove = new THREE.Mesh(rotCoveGeo, warmCoveMat);
  rotCove.position.set(0, DIMENSIONS.ROTUNDA_SPRING_Y - 0.16, 0);
  group.add(rotCove);

  // Peristyle Ring of 16 Monumental 3D Fluted Limestone Columns (Attic base, 24-flute shaft, necking & capital!)
  const colShaftGeo = trackGeo(createFlutedColumnGeometry(0.45, 0.52, DIMENSIONS.ROTUNDA_SPRING_Y - 1.35, 24));
  const colBaseGeo = trackGeo(new THREE.BoxGeometry(1.36, 0.34, 1.36));
  const colLowerTorusGeo = trackGeo(new THREE.TorusGeometry(0.60, 0.075, 12, 36));
  colLowerTorusGeo.rotateX(Math.PI / 2);
  const colScotiaGeo = trackGeo(new THREE.CylinderGeometry(0.55, 0.59, 0.14, 36));
  const colPlinthGeo = trackGeo(new THREE.TorusGeometry(0.54, 0.045, 10, 36));
  colPlinthGeo.rotateX(Math.PI / 2);
  const colCapGeo = trackGeo(new THREE.BoxGeometry(1.2, 0.28, 1.36));
  const colEchinusGeo = trackGeo(new THREE.CylinderGeometry(0.595, 0.46, 0.20, 36));
  const colRingGeo = trackGeo(new THREE.TorusGeometry(0.48, 0.042, 10, 36));
  colRingGeo.rotateX(Math.PI / 2);

  const colPositions: Array<{ x: number; z: number; angle: number }> = [];
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2 + Math.PI / 16;
    const cx = Math.cos(angle) * DIMENSIONS.ROTUNDA_COLUMN_R;
    const cz = Math.sin(angle) * DIMENSIONS.ROTUNDA_COLUMN_R;
    if (cz > 11.5 && Math.abs(cx) < 5.0) continue;
    if (Math.abs(cz) < 4.6 && Math.abs(cx) > 10.5) continue;
    if (cz < -9.2 && Math.abs(cx) < 13.8) continue;
    colPositions.push({ x: cx, z: cz, angle });
    addContactShadow(cx, 0, cz, 2.35, 2.35);
  }
  const makeColInst = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, cast = false, receive = false, at = colPositions) => {
    const inst = new THREE.InstancedMesh(geo, mat, at.length);
    inst.castShadow = cast;
    inst.receiveShadow = receive;
    const dCol = new THREE.Object3D();
    at.forEach((p, idx) => {
      dCol.position.set(p.x, y, p.z);
      dCol.rotation.set(0, -p.angle, 0);
      dCol.updateMatrix();
      inst.setMatrixAt(idx, dCol.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  };
  const columnStone = trackMat(mats.travertineSmooth.clone());
  columnStone.color.set('#dcd4c4'); // paler than the walls behind them
  columnStone.map = null; // honed limestone drums; the flutes carry the relief
  columnStone.normalScale.set(0.14, 0.14);
  makeColInst(colBaseGeo, columnStone, 0.17, true, true);
  makeColInst(colLowerTorusGeo, columnStone, 0.40);
  makeColInst(colScotiaGeo, mats.travertineDark, 0.51);
  makeColInst(colPlinthGeo, mats.brass, 0.62);
  makeColInst(colShaftGeo, columnStone, 0.66 + (DIMENSIONS.ROTUNDA_SPRING_Y - 1.35) / 2, true, true);
  makeColInst(colRingGeo, mats.brass, DIMENSIONS.ROTUNDA_SPRING_Y - 0.64);
  makeColInst(colEchinusGeo, columnStone, DIMENSIONS.ROTUNDA_SPRING_Y - 0.44);
  makeColInst(colCapGeo, mats.travertineDark, DIMENSIONS.ROTUNDA_SPRING_Y - 0.22, true, false);

  // Collars where the shafts pass through the balcony
  const throughBalcony = colPositions.filter((p) => p.z > DIMENSIONS.ROTUNDA_MEZZ_Z_CUT);
  const collarGeo = trackGeo(new THREE.CylinderGeometry(0.66, 0.54, 0.16, 36));
  const collarRingGeo = trackGeo(new THREE.TorusGeometry(0.535, 0.03, 8, 36).rotateX(Math.PI / 2));
  makeColInst(collarGeo, columnStone, DIMENSIONS.MEZZ_Y - 0.54 - 0.08, false, true, throughBalcony);
  makeColInst(collarRingGeo, mats.brass, DIMENSIONS.MEZZ_Y - 0.54 - 0.19, false, false, throughBalcony);
  makeColInst(collarRingGeo, mats.brass, DIMENSIONS.MEZZ_Y + 0.03, false, false, throughBalcony);

  // Continuous circular entablature architrave ring seated solidly across all column abacus capitals!
  const architravePts = [
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R - 0.62, DIMENSIONS.ROTUNDA_SPRING_Y - 0.12),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R + 0.62, DIMENSIONS.ROTUNDA_SPRING_Y - 0.12),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R + 0.62, DIMENSIONS.ROTUNDA_SPRING_Y + 0.36),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R - 0.74, DIMENSIONS.ROTUNDA_SPRING_Y + 0.36),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R - 0.74, DIMENSIONS.ROTUNDA_SPRING_Y + 0.25),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R - 0.67, DIMENSIONS.ROTUNDA_SPRING_Y + 0.21),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R - 0.67, DIMENSIONS.ROTUNDA_SPRING_Y + 0.05),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R - 0.62, DIMENSIONS.ROTUNDA_SPRING_Y + 0.05),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_COLUMN_R - 0.62, DIMENSIONS.ROTUNDA_SPRING_Y - 0.12),
  ];
  // Each face is turned on its own, so that the edges stay crisp instead of being shaded round like a pipe
  const architraveFaces = architravePts.slice(1).map((p, i) => new THREE.LatheGeometry([architravePts[i], p], 96));
  const architrave = new THREE.Mesh(trackGeo(mergeGeometries(architraveFaces)!), columnStone);
  architraveFaces.forEach((g) => g.dispose());
  architrave.castShadow = architrave.receiveShadow = true;
  group.add(architrave);

  // Smooth 96-seg Pantheon Lathe Dome Shell + Continuous Merged Radial Ribs (sealed cornice seam!)
  const domeMeridians = 24;
  const domeMat = mats.cofferedConcrete;
  const domeShellPts: THREE.Vector2[] = [];
  for (let s = 0; s <= 32; s++) {
    const t = s / 32;
    const rad = THREE.MathUtils.lerp(DIMENSIONS.ROTUNDA_OUTER_R + 0.14, DIMENSIONS.ROTUNDA_OCULUS_R, t * 0.9 + t * t * 0.1);
    const y = (DIMENSIONS.ROTUNDA_SPRING_Y - 0.18) + Math.sin(t * Math.PI * 0.5) * (DIMENSIONS.ROTUNDA_DOME_HEIGHT + 0.18);
    // The shell lies behind the coffers and only meets them in the plain band round the oculus
    const behind = 0.62 * (1 - THREE.MathUtils.smoothstep(t, 0.84, 1));
    domeShellPts.push(new THREE.Vector2(rad + behind * Math.cos(t * 1.25), y + behind * Math.sin(t * 1.25)));
  }
  const domeShell = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(domeShellPts, 96)), domeMat);
  group.add(domeShell);
  // The vault keeps the sun out, so that it falls through the oculus alone (seen by the shadow map only)
  const sunStop = trackMat(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
  const domeShade = new THREE.Mesh(domeShell.geometry, sunStop);
  domeShade.castShadow = true;
  domeShade.userData.skipGTAO = domeShade.userData.skipReflector = domeShade.userData.skipLakeReflector = true;
  group.add(domeShade);

  // Coffers carved into the shell: five rings of three-stepped wells that narrow towards the
  // oculus, every face following the curve of the vault.
  {
    const rings = 5;
    const T0 = 0.045, T1 = 0.80; // plain bands at the springing and round the oculus
    const at = (u: number, t: number, depth: number) => {
      const rad = THREE.MathUtils.lerp(DIMENSIONS.ROTUNDA_OUTER_R - 0.34, DIMENSIONS.ROTUNDA_OCULUS_R - 0.06, t * 0.9 + t * t * 0.1) + depth * Math.cos(t * 1.25);
      const y = DIMENSIONS.ROTUNDA_SPRING_Y - 0.10 + Math.sin(t * Math.PI * 0.5) * (DIMENSIONS.ROTUNDA_DOME_HEIGHT + 0.02) + depth * Math.sin(t * 1.25);
      return new THREE.Vector3(Math.cos(u) * rad, y, Math.sin(u) * rad);
    };
    const shell = { pos: [] as number[], uv: [] as number[] };
    const wells = { pos: [] as number[], uv: [] as number[], col: [] as number[] };
    type P = [number, number, number];
    const quad = (into: typeof shell, a: P, b: P, c: P, d: P) => {
      for (const [u, t, z] of [a, b, c, a, c, d]) {
        const p = at(u, t, z);
        into.pos.push(p.x, p.y, p.z);
        into.uv.push(u * 2.6, (t + z * 0.12) * 5.2);
      }
    };
    // a–b is the outer edge of a face, c–d the inner; shade darkens the inner corners of each step
    const patch = (into: typeof shell, a: P, b: P, c: P, d: P, n: number, shade: [number, number] = [1, 1]) => {
      if (into === wells) for (let i = 0; i < n; i++) for (const s of [shade[0], shade[0], shade[1], shade[0], shade[1], shade[1]]) wells.col.push(s, s * 0.985, s * 0.96);
      const mix = (p: P, q: P, f: number): P => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
      for (let i = 0; i < n; i++) quad(into, mix(a, b, i / n), mix(a, b, (i + 1) / n), mix(d, c, (i + 1) / n), mix(d, c, i / n));
    };
    const bay = (Math.PI * 2) / domeMeridians;
    const edges = Array.from({ length: rings + 1 }, (_, i) => T0 + (T1 - T0) * (1 - Math.pow(1 - i / rings, 1.18)));
    const steps: Array<[number, number]> = [[0.13, 0], [0.135, 0.17], [0.21, 0.17], [0.215, 0.32], [0.29, 0.32], [0.295, 0.45], [0.38, 0.45]]; // [inset, depth]
    const shades: Array<[number, number]> = [[1, 1], [0.95, 0.42], [0.42, 0.86], [0.80, 0.34], [0.34, 0.74], [0.68, 0.28], [0.28, 0.62]];
    const rosettes: THREE.Matrix4[] = [];
    for (let m = 0; m < domeMeridians; m++) {
      const u0 = m * bay, u1 = u0 + bay;
      patch(shell, [u0, 0, 0], [u1, 0, 0], [u1, T0, 0], [u0, T0, 0], 4);
      for (let k = 0; k < 4; k++) patch(shell, [u0, THREE.MathUtils.lerp(T1, 1, k / 4), 0], [u1, THREE.MathUtils.lerp(T1, 1, k / 4), 0], [u1, THREE.MathUtils.lerp(T1, 1, (k + 1) / 4), 0], [u0, THREE.MathUtils.lerp(T1, 1, (k + 1) / 4), 0], 4);
      for (let r = 0; r < rings; r++) {
        const t0 = edges[r], t1 = edges[r + 1];
        // Wells are cut on a slant, as in the Pantheon: the lower lip is wider than the upper
        const corner = ([inset, depth]: [number, number]): [P, P, P, P] => {
          const du = bay * inset, lo = (t1 - t0) * inset * (1 + depth * 0.9), hi = (t1 - t0) * inset * (1 - depth * 0.9);
          return [[u0 + du, t0 + lo, depth], [u1 - du, t0 + lo, depth], [u1 - du, t1 - hi, depth], [u0 + du, t1 - hi, depth]];
        };
        let outer: [P, P, P, P] = [[u0, t0, 0], [u1, t0, 0], [u1, t1, 0], [u0, t1, 0]];
        for (const [si, step] of steps.entries()) {
          const inner = corner(step);
          const into = step === steps[0] ? shell : wells;
          for (let e = 0; e < 4; e++) patch(into, outer[e], outer[(e + 1) % 4], inner[(e + 1) % 4], inner[e], 4, shades[si]);
          outer = inner;
        }
        patch(wells, outer[0], outer[1], outer[2], outer[3], 4, [0.62, 0.62]);
        const [c0, c1, c2, c3] = outer.map((c) => at(...c));
        const inward = c1.clone().sub(c0).cross(c3.clone().sub(c0)).normalize();
        const p = c0.clone().add(c1).add(c2).add(c3).multiplyScalar(0.25);
        if (inward.dot(p) > 0) inward.negate();
        p.addScaledVector(inward, 0.015);
        const size = THREE.MathUtils.lerp(1, 0.42, r / rings);
        rosettes.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), inward), new THREE.Vector3(size, size, 1)));
      }
    }
    const wellStone = trackMat(mats.travertine.clone());
    wellStone.vertexColors = true;
    for (const [part, mat] of [[shell, mats.travertine], [wells, wellStone]] as const) {
      const g = trackGeo(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(part.uv, 2));
      if (part === wells) g.setAttribute('color', new THREE.Float32BufferAttribute(wells.col, 3));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const petals = [...Array(8)].map((_, i) => new THREE.SphereGeometry(0.075, 5, 3).scale(1.5, 0.8, 0.5).translate(0.14, 0, 0).rotateZ((i / 8) * Math.PI * 2));
    const rosette = trackGeo(mergeGeometries([new THREE.SphereGeometry(0.09, 8, 5).scale(1, 1, 0.7), ...petals])!);
    const rosetteInst = new THREE.InstancedMesh(rosette, mats.brass, rosettes.length);
    rosettes.forEach((matrix, i) => rosetteInst.setMatrixAt(i, matrix));
    rosetteInst.userData.skipGTAO = true;
    group.add(rosetteInst);
  }
  const cDummy = new THREE.Object3D();

  // Bronze Oculus Compression Ring & delicate radial skylight mullions (casting real architectural shadows!)
  const oculusY = DIMENSIONS.ROTUNDA_SPRING_Y + DIMENSIONS.ROTUNDA_DOME_HEIGHT;
  const oculusRingGeo = trackGeo(new THREE.TorusGeometry(DIMENSIONS.ROTUNDA_OCULUS_R, 0.34, 14, 48));
  oculusRingGeo.rotateX(Math.PI / 2);
  const oculusRing = new THREE.Mesh(oculusRingGeo, mats.bronzeDark);
  oculusRing.position.y = oculusY;
  oculusRing.castShadow = true;
  group.add(oculusRing);

  const oculusBrassGeo = trackGeo(new THREE.TorusGeometry(DIMENSIONS.ROTUNDA_OCULUS_R - 0.18, 0.06, 8, 48));
  oculusBrassGeo.rotateX(Math.PI / 2);
  const oculusBrass = new THREE.Mesh(oculusBrassGeo, mats.brass);
  oculusBrass.position.y = oculusY - 0.24;
  group.add(oculusBrass);

  // Subtle architectural glass louver spokes across Oculus (casts crisp sunlit shadow bars!)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    const sp = addBoxMesh(DIMENSIONS.ROTUNDA_OCULUS_R * 2, 0.16, 0.07, 0, oculusY + 0.1, 0, mats.bronzeDark, true, false);
    sp.rotation.y = a;
  }

  // Sculptural Brushed-Brass & Frosted-Alabaster Museum Wall Sconces (Rotunda piers + Oneiric wall piers — 2 InstancedMeshes!)
  const sconceBracketGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.56, 0.10));
  const sconceDiffGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.44, 12));
  const sconceDiffMat = trackMat(new THREE.MeshStandardMaterial({ color: '#fff2d8', emissive: '#ffcf8a', emissiveIntensity: 1.35, roughness: 0.32 }));
  const sconcePositions: Array<{ x: number; y: number; z: number; rotY: number }> = [];
  // 8 Rotunda drum sconces (skip South/North/Wing openings)
  for (let i = 0; i < 8; i++) {
    const ang = ((i + 0.5) / 8) * Math.PI * 2;
    const r = DIMENSIONS.ROTUNDA_OUTER_R - 0.42;
    const sx = Math.cos(ang) * r;
    const sz = Math.sin(ang) * r;
    if (Math.abs(sx) < 6.2 && sz > 8) continue;
    if (Math.abs(sx) < 12.5 && sz < -8) continue;
    if (Math.abs(sx) > 12 && Math.abs(sz) < 5.5) continue;
    sconcePositions.push({ x: sx, y: 3.1, z: sz, rotY: -ang - Math.PI / 2 });
  }
  // Apse side-wall sconces + the two free bays of the Oneiric wing (no floating Rotunda sconces!)
  const extraSconces: Array<[number, number, number, number]> = [
    [-13.91, 3.1, -28.5, Math.PI * 0.5],
    [13.91, 3.1, -28.5, -Math.PI * 0.5],
    // Only the free middle bays: everywhere else a painting hangs
    [36.0, 2.7, -27.55, 0],
    [36.0, 2.7, 13.55, Math.PI],
  ];
  for (const [ex, ey, ez, er] of extraSconces) {
    if (sconcePositions.length >= 16) break;
    sconcePositions.push({ x: ex, y: ey, z: ez, rotY: er });
  }
  const sconceBracketInst = new THREE.InstancedMesh(sconceBracketGeo, mats.brass, sconcePositions.length);
  const sconceDiffInst = new THREE.InstancedMesh(sconceDiffGeo, sconceDiffMat, sconcePositions.length);
  const sconceWashGeo = trackGeo(new THREE.PlaneGeometry(1.15, 2.35));
  const sconceWashMat = trackMat(new THREE.MeshBasicMaterial({ map: mats.iesLightWashTex, color: '#ffd494', transparent: true, opacity: 0.44, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const sconceWashInst = new THREE.InstancedMesh(sconceWashGeo, sconceWashMat, sconcePositions.length);
  sconceWashInst.userData.skipGTAO = true;
  sconcePositions.forEach((sp, i) => {
    cDummy.position.set(sp.x, sp.y, sp.z);
    cDummy.rotation.set(0, sp.rotY, 0);
    cDummy.scale.setScalar(1.0);
    cDummy.updateMatrix();
    sconceBracketInst.setMatrixAt(i, cDummy.matrix);
    cDummy.translateZ(0.022);
    cDummy.updateMatrix();
    sconceWashInst.setMatrixAt(i, cDummy.matrix);
    cDummy.translateZ(0.063);
    cDummy.updateMatrix();
    sconceDiffInst.setMatrixAt(i, cDummy.matrix);
  });
  sconceBracketInst.instanceMatrix.needsUpdate = true;
  sconceDiffInst.instanceMatrix.needsUpdate = true;
  sconceWashInst.instanceMatrix.needsUpdate = true;
  group.add(sconceBracketInst, sconceDiffInst, sconceWashInst);

  // Shaft of sunlight through the oculus, slanted along the sun (see setSun) so that it ends in the disc of light
  const godRayGeo = trackGeo(new THREE.CylinderGeometry(DIMENSIONS.ROTUNDA_OCULUS_R - 0.35, DIMENSIONS.ROTUNDA_OCULUS_R, oculusY, 48, 8, true));
  godRayGeo.translate(0, -oculusY / 2, 0);
  const godRayMat = trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color('#fff1d4') },
        uOpacity: { value: 0.095 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec3 vWp;
        void main() {
          vUv = uv;
          vWp = (modelMatrix * vec4(position, 1.0)).xyz;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec3 vWp;
        void main() {
          float reach = length(vWp.xz);
          if (reach > 16.0) discard; // a low moon would send the shaft out through the walls
          float edgeFade = pow(abs(dot(vNormalV, vViewDir)), 1.85);
          float vertFade = smoothstep(0.0, 0.20, vUv.y) * smoothstep(1.0, 0.93, vUv.y);
          float streak = 0.45 + 0.55 * smoothstep(0.25, 0.90, 0.5 + 0.5 * sin(vUv.x * 31.4159 + uTime * 0.14) * sin(vUv.x * 18.849 - uTime * 0.09 + 1.2));
          float alpha = edgeFade * vertFade * streak * uOpacity * (1.0 - smoothstep(9.0, 15.2, reach)); // gone before it could cut an edge into the wall
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    }),
  );
  const godRay = new THREE.Mesh(godRayGeo, godRayMat);
  godRay.matrixAutoUpdate = false;
  godRay.frustumCulled = false;
  const setSun = (dir: THREE.Vector3) => {
    const kx = dir.x / dir.y, kz = dir.z / dir.y;
    godRay.matrix.set(1, kx, 0, 0, 0, 1, 0, oculusY, 0, kz, 1, 0, 0, 0, 0, 1);
    godRay.matrixWorldNeedsUpdate = true;
  };
  godRay.userData.skipGTAO = true;
  group.add(godRay);

  // Sunlit drifting dust motes across Rotunda Oculus & Helvetia Courtyard (160 delicate feathered sprites!)
  const dustTex = makeSoftDotTexture();
  disposables.push(dustTex);
  const dustCount = 160;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    if (i < 104) {
      const a = (i * 2.3999) % (Math.PI * 2);
      const r = Math.sqrt(((i * 7) % 53) / 53) * 5.2;
      dustPos[i * 3] = Math.cos(a) * r;
      dustPos[i * 3 + 1] = 2.0 + ((i * 0.73) % 13.5);
      dustPos[i * 3 + 2] = Math.sin(a) * r;
    } else {
      const j = i - 104;
      const a = (j * 2.3999) % (Math.PI * 2);
      const r = Math.sqrt(((j * 5) % 29) / 29) * 4.5;
      dustPos[i * 3] = -36.0 + Math.cos(a) * r;
      dustPos[i * 3 + 1] = 1.6 + ((j * 0.61) % 8.5);
      dustPos[i * 3 + 2] = -6.0 + Math.sin(a) * r;
    }
  }
  const dustGeo = trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = trackMat(
    new THREE.PointsMaterial({
      color: '#fff4de',
      map: dustTex,
      size: 0.08,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.userData.skipGTAO = true;
  group.add(dustPoints);

  // Rotunda Reflecting Pool (recessed smooth basalt basin + beveled travertine curb + grain-free mirror Reflector!)
  const poolBasinGeo = trackGeo(new THREE.CylinderGeometry(DIMENSIONS.ROTUNDA_POOL_R + 0.05, DIMENSIONS.ROTUNDA_POOL_R + 0.05, 0.38, 64));
  const poolBasin = new THREE.Mesh(poolBasinGeo, mats.basaltWall);
  poolBasin.position.y = -0.25;
  poolBasin.receiveShadow = true;
  group.add(poolBasin);
  // Dark inner vertical pool wall lining
  const poolWallGeo = trackGeo(new THREE.CylinderGeometry(DIMENSIONS.ROTUNDA_POOL_R, DIMENSIONS.ROTUNDA_POOL_R, 0.42, 64, 1, true));
  const poolWall = new THREE.Mesh(poolWallGeo, mats.basaltWall);
  poolWall.position.y = -0.02;
  group.add(poolWall);
  // Crisp architectural chamfered honed-limestone pool coping profile (outer->inner CCW = upward normals!)
  const curbPts = [
    new THREE.Vector2(DIMENSIONS.ROTUNDA_POOL_R - 0.02, -0.04),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_POOL_CURB_R + 0.06, -0.04),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_POOL_CURB_R + 0.06, 0.22),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_POOL_CURB_R - 0.04, 0.28),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_POOL_R + 0.06, 0.28),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_POOL_R - 0.02, 0.22),
    new THREE.Vector2(DIMENSIONS.ROTUNDA_POOL_R - 0.02, -0.04),
  ];
  const curb = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(curbPts, 96)), mats.travertineDark);
  curb.castShadow = true;
  curb.receiveShadow = true;
  group.add(curb);
  const curbBrassGeo = trackGeo(new THREE.RingGeometry(DIMENSIONS.ROTUNDA_POOL_R + 0.12, DIMENSIONS.ROTUNDA_POOL_R + 0.165, 96));
  curbBrassGeo.rotateX(-Math.PI / 2);
  const curbBrass = new THREE.Mesh(curbBrassGeo, mats.brass);
  curbBrass.position.y = 0.283;
  group.add(curbBrass);
  // Recessed slotted dark-bronze perimeter overflow drain grate ring (strictly outside stone curb!)
  const drainRingGeo = trackGeo(new THREE.RingGeometry(DIMENSIONS.ROTUNDA_POOL_CURB_R + 0.058, DIMENSIONS.ROTUNDA_POOL_CURB_R + 0.152, 96));
  drainRingGeo.rotateX(-Math.PI / 2);
  const drainRingMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1c1916', metalness: 0, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  const drainRing = new THREE.Mesh(drainRingGeo, drainRingMat);
  drainRing.position.y = 0.008;
  drainRing.receiveShadow = true;
  group.add(drainRing);
  const slats = 480;
  const slatInst = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(0.084, 0.012, 0.039)), mats.bronzeDark, slats);
  const slatAt = new THREE.Object3D();
  for (let i = 0; i < slats; i++) {
    const a = (i / slats) * Math.PI * 2;
    slatAt.position.set(Math.cos(a) * (DIMENSIONS.ROTUNDA_POOL_CURB_R + 0.105), 0.011, Math.sin(a) * (DIMENSIONS.ROTUNDA_POOL_CURB_R + 0.105));
    slatAt.rotation.set(0, -a, 0);
    slatAt.updateMatrix();
    slatInst.setMatrixAt(i, slatAt.matrix);
  }
  slatInst.receiveShadow = true;
  group.add(slatInst);
  const drainOuterRimGeo = trackGeo(new THREE.TorusGeometry(DIMENSIONS.ROTUNDA_POOL_CURB_R + 0.156, 0.008, 8, 96));
  drainOuterRimGeo.rotateX(Math.PI / 2);
  const drainOuterRim = new THREE.Mesh(drainOuterRimGeo, mats.brass);
  drainOuterRim.position.y = 0.003;
  group.add(drainOuterRim);
  // Rotunda Palladian Stone & Brass Floor Inlays (16 warm honed-stone keystones linked by a delicate brass ring + 16 brass compass diamonds!)
  const inlayStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: '#8f8577', roughness: 0.78, metalness: 0.02, envMapIntensity: 0.25 }));
  const inlayKeyRingGeo = trackGeo(new THREE.RingGeometry(6.775, 6.825, 96));
  inlayKeyRingGeo.rotateX(-Math.PI / 2);
  const inlayKeyRing = new THREE.Mesh(inlayKeyRingGeo, brassCompassMat);
  inlayKeyRing.renderOrder = outerBrassRingOrder;
  inlayKeyRing.position.y = 0.0112;
  inlayKeyRing.receiveShadow = true;
  group.add(inlayKeyRing);
  const inlayValserGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.010, 0.22));
  const inlayBrassGeo = trackGeo(new THREE.BoxGeometry(0.13, 0.009, 0.13));
  const inlayDiamondGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.004, 0.24));
  const inlayValserInst = new THREE.InstancedMesh(inlayValserGeo, inlayStoneMat, 16);
  const inlayBrassInst = new THREE.InstancedMesh(inlayBrassGeo, mats.brass, 16);
  inlayValserInst.receiveShadow = true;
  inlayValserInst.userData.skipGTAO = true;
  inlayBrassInst.userData.skipGTAO = true;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    cDummy.position.set(Math.cos(a) * 6.8, 0.007, Math.sin(a) * 6.8);
    cDummy.rotation.set(0, -a, 0);
    cDummy.scale.setScalar(1.0);
    cDummy.updateMatrix();
    inlayValserInst.setMatrixAt(i, cDummy.matrix);
    cDummy.position.set(Math.cos(a) * 11.8, 0.007, Math.sin(a) * 11.8);
    cDummy.rotation.set(0, -a + Math.PI * 0.25, 0);
    cDummy.updateMatrix();
    inlayBrassInst.setMatrixAt(i, cDummy.matrix);
  }
  inlayValserInst.instanceMatrix.needsUpdate = true;
  inlayBrassInst.instanceMatrix.needsUpdate = true;
  group.add(inlayValserInst, inlayBrassInst);

  // Flush Recessed Brass Floor Uplight Wells with warm radial filament-core lens (no flat white stickers!)
  const wellCollarGeo = trackGeo(new THREE.RingGeometry(0.092, 0.155, 28).rotateX(-Math.PI / 2));
  const wellLensGeo = trackGeo(new THREE.CircleGeometry(0.096, 24).rotateX(-Math.PI / 2));
  const wellLensCan = document.createElement('canvas');
  wellLensCan.width = wellLensCan.height = 128;
  const wlCtx = wellLensCan.getContext('2d')!;
  const wlGrad = wlCtx.createRadialGradient(64, 64, 4, 64, 64, 64);
  wlGrad.addColorStop(0.0, 'rgba(255,244,210,1.0)');
  wlGrad.addColorStop(0.32, 'rgba(255,212,136,0.92)');
  wlGrad.addColorStop(0.68, 'rgba(92,68,38,0.88)');
  wlGrad.addColorStop(1.0, 'rgba(28,24,20,0.98)');
  wlCtx.fillStyle = wlGrad;
  wlCtx.fillRect(0, 0, 128, 128);
  const wellLensTex = new THREE.CanvasTexture(wellLensCan);
  wellLensTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(wellLensTex);
  const wellLensMat = trackMat(new THREE.MeshBasicMaterial({ map: wellLensTex, transparent: true, opacity: 0.96 }));
  const wellPts: Array<[number, number]> = [
    [-9.2, 6.2], [9.2, 6.2], [-9.2, -6.2], [9.2, -6.2],
    [-11.8, 10.6], [11.8, 10.6], [-11.8, -10.6], [11.8, -10.6],
    [-12.2, DIMENSIONS.STAIR_Z_START + 0.5], [12.2, DIMENSIONS.STAIR_Z_START + 0.5],
  ];
  const wellCollarInst = new THREE.InstancedMesh(wellCollarGeo, mats.bronzeDark, wellPts.length);
  const wellLensInst = new THREE.InstancedMesh(wellLensGeo, wellLensMat, wellPts.length);
  wellCollarInst.userData.skipGTAO = true;
  wellLensInst.userData.skipGTAO = true;
  wellPts.forEach(([wx, wz], i) => {
    cDummy.position.set(wx, 0.008, wz);
    cDummy.rotation.set(0, 0, 0);
    cDummy.scale.setScalar(1.0);
    cDummy.updateMatrix();
    wellCollarInst.setMatrixAt(i, cDummy.matrix);
    wellLensInst.setMatrixAt(i, cDummy.matrix);
  });
  wellCollarInst.instanceMatrix.needsUpdate = true;
  wellLensInst.instanceMatrix.needsUpdate = true;
  group.add(wellCollarInst, wellLensInst);

  // Recessed Linear Bronze Perimeter Floor Climate Grilles (4 North window sill + 8 outer gallery walls!)
  const grilleGeo = trackGeo(new THREE.BoxGeometry(1.8, 0.012, 0.28));
  const grilleMat = trackMat(new THREE.MeshStandardMaterial({ color: '#2e2a23', metalness: 0.65, roughness: 0.48, envMapIntensity: 0.32 }));
  const grilleSpecs: Array<[number, number, number]> = [
    [-8.0, -35.6, 0], [-4.8, -35.6, 0], [4.8, -35.6, 0], [8.0, -35.6, 0],
    [-46.0, -27.0, 0], [-36.0, -27.0, 0], [-26.0, -27.0, 0], [-36.0, 13.0, 0],
    [26.0, -27.0, 0], [36.0, -27.0, 0], [46.0, -27.0, 0], [36.0, 13.0, 0],
  ];
  const grilleInst = new THREE.InstancedMesh(grilleGeo, grilleMat, grilleSpecs.length);
  grilleInst.userData.skipGTAO = true;
  grilleSpecs.forEach(([gx, gz, gr], i) => {
    cDummy.position.set(gx, 0.007, gz);
    cDummy.rotation.set(0, gr, 0);
    cDummy.scale.setScalar(1.0);
    cDummy.updateMatrix();
    grilleInst.setMatrixAt(i, cDummy.matrix);
  });
  grilleInst.instanceMatrix.needsUpdate = true;
  group.add(grilleInst);

  // Helvetia Courtyard glass box charcoal-stone & brass inlaid floor border curb (clean butt-jointed corners, zero overshoot!)
  const curbStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: '#3b3934', roughness: 0.76, metalness: 0.04, envMapIntensity: 0.22 }));
  for (const [bx, bz, bw, bd] of [[-36.0, -13.2, 12.58, 0.18], [-36.0, 1.2, 12.58, 0.18], [-42.2, -6.0, 0.18, 14.22], [-29.8, -6.0, 0.18, 14.22]]) {
    addBox(bw, 0.012, bd, bx, 0.007, bz, curbStoneMat);
  }
  for (const [bx, bz, bw, bd] of [[-36.0, -13.2, 12.44, 0.04], [-36.0, 1.2, 12.44, 0.04], [-42.2, -6.0, 0.04, 14.36], [-29.8, -6.0, 0.04, 14.36]]) {
    addBox(bw, 0.014, bd, bx, 0.008, bz, mats.brass);
  }
  for (const off of [0.85, 1.32]) {
    const ox = 36.0;
    const oz = -6.0;
    const hw = 6.0 + off;
    const hd = 7.0 + off;
    addBox(hw * 2, 0.004, 0.045, ox, 0.0112, oz - hd, mats.brass);
    addBox(hw * 2, 0.004, 0.045, ox, 0.0112, oz + hd, mats.brass);
    addBox(0.045, 0.004, hd * 2, ox - hw, 0.0112, oz, mats.brass);
    addBox(0.045, 0.004, hd * 2, ox + hw, 0.0112, oz, mats.brass);
  }
  // Crisp 0°-aligned square brass corner medallions centered cleanly at Oneiric outer rectangle corners!
  const cornerMedGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.005, 0.11));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const dm = new THREE.Mesh(cornerMedGeo, mats.brass);
    dm.position.set(36.0 + sx * 7.32, 0.0114, -6.0 + sz * 8.32);
    dm.userData.skipGTAO = true;
    group.add(dm);
  }
  void inlayDiamondGeo;

  // 3D Stepped Dark-Valser Baseboards & Brushed-Brass Dado Chair-Rail Moldings along Apse side walls
  for (const sx of [-14.2, 14.2]) {
    const sideIn = sx < 0 ? 0.06 : -0.06;
    addBox(0.09, 0.24, 21.0, sx + sideIn, 0.12, -25.5, mats.valserMonolith);
    addBox(0.10, 0.025, 21.0, sx + sideIn, 0.255, -25.5, mats.brass);
    addBox(0.08, 0.075, 21.0, sx + sideIn, 1.28, -25.5, mats.travertineDark);
    addBox(0.09, 0.022, 21.0, sx + sideIn, 1.23, -25.5, mats.brass);
  }

  // Engraved Architectural Bronze Room Wayfinding Plates with 4 tiny corner brass standoff bolts!
  const makeWayfindingPlaque = (code: string, label: string, x: number, y: number, z: number, rotY: number) => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 160;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#1b1916'; ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#c4a46a'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = '#c4a46a'; ctx.font = '600 22px Inter, Arial, sans-serif';
    ctx.fillText(code.toUpperCase(), 32, 58);
    ctx.fillStyle = '#f4eee2'; ctx.font = '500 50px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(label, 32, 118);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    disposables.push(tex);
    const pg = new THREE.Group();
    pg.position.set(x, y, z);
    pg.rotation.y = rotY;
    const plate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.92, 0.29)), trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.44, metalness: 0.35 })));
    pg.add(plate);
    const boltGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.02, 8).rotateX(Math.PI / 2));
    for (const [bx, by] of [[-0.42, 0.11], [0.42, 0.11], [-0.42, -0.11], [0.42, -0.11]]) {
      const bolt = new THREE.Mesh(boltGeo, mats.brass);
      bolt.position.set(bx, by, 0.006);
      pg.add(bolt);
    }
    pg.userData.skipGTAO = true;
    group.add(pg);
  };
  makeWayfindingPlaque('WESTFLÜGEL · EG', 'HELVETIA', -15.42, 1.85, 5.18, Math.PI / 2);
  makeWayfindingPlaque('OSTFLÜGEL · EG', 'ONEIRIC', 15.42, 1.85, 5.18, -Math.PI / 2);
  makeWayfindingPlaque('EMPORE · +5.6 M', 'GALERIE OG', -14.12, 1.85, DIMENSIONS.STAIR_Z_START + 0.15, Math.PI / 2);
  makeWayfindingPlaque('EMPORE · +5.6 M', 'GALERIE OG', 14.12, 1.85, DIMENSIONS.STAIR_Z_START + 0.15, -Math.PI / 2);
  makeWayfindingPlaque('NORDTERRASSE', 'ALPENSEE', -10.8, 1.85, DIMENSIONS.APSE_Z_MIN + 0.64, 0);

  addContactShadow(0, 0, 0, DIMENSIONS.ROTUNDA_POOL_CURB_R * 2.25, DIMENSIONS.ROTUNDA_POOL_CURB_R * 2.25);

  // Subtle wet dark-stone inner waterline ring hiding basin wall seam (matte to avoid cyan grazing line)
  const wetRimMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.88, metalness: 0.0, envMapIntensity: 0.08 }));
  const wetRimGeo = trackGeo(new THREE.TorusGeometry(DIMENSIONS.ROTUNDA_POOL_R - 0.02, 0.06, 12, 96));
  wetRimGeo.rotateX(Math.PI / 2);
  const wetRim = new THREE.Mesh(wetRimGeo, wetRimMat);
  wetRim.position.y = -0.035;
  group.add(wetRim);

  // Central seamless honed sculpture island rising out of the water
  const islandGeo = trackGeo(new THREE.CylinderGeometry(DIMENSIONS.ROTUNDA_ISLAND_R, DIMENSIONS.ROTUNDA_ISLAND_R + 0.24, 0.48, 72));
  const island = new THREE.Mesh(islandGeo, mats.travertineSmooth);
  island.position.y = -0.02;
  island.receiveShadow = true;
  island.castShadow = true;
  group.add(island);
  const islandTrimGeo = trackGeo(new THREE.TorusGeometry(DIMENSIONS.ROTUNDA_ISLAND_R - 0.04, 0.032, 12, 72));
  islandTrimGeo.rotateX(Math.PI / 2);
  const islandTrim = new THREE.Mesh(islandTrimGeo, mats.brass);
  islandTrim.position.y = 0.236;
  group.add(islandTrim);
  // Drawn live in its own pool, so that nothing stands in the way where the picture is taken
  for (const m of [island, islandTrim]) m.userData.mirrorMover = true;

  // Real-time planar reflective water disk tucked flush inside basalt basin wall (silky mirror from steep Skybridge angle!)
  const rotWaterGeo = new THREE.CircleGeometry(DIMENSIONS.ROTUNDA_POOL_R + 0.08, 48);
  const around = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
  const rotPicture = createRoomPicture({ room: around(-16.8, -0.04, -36.8, 16.8, 19.8, 16.8), eye: new THREE.Vector3(0, 0.6, 0), face: 512, water: true, zone: around(-17.5, 0, -37.0, 17.5, 19.8, 17.5) });
  disposables.push(rotPicture);
  const rotWater = createReflectivePool({
    geometry: rotWaterGeo,
    textureSize: 512,
    deepColor: '#09151c',
    shallowColor: '#11222b',
    rippleStrength: 0.0025,
    rippleFreq: 0.48,
    rippleSpeed: 0.12,
    reflectivity: 0.96,
    opacity: 0.96,
    causticIntensity: 0.22,
    picture: rotPicture,
  });
  rotWater.mesh.rotation.x = -Math.PI / 2;
  rotWater.mesh.position.set(0, -0.04, 0);
  group.add(rotWater.mesh);
  pools.push(rotWater);

  // Rotunda South Mezzanine Balcony Ring (y = 5.6m, z >= -5.2m) built from exact XZ arc points!
  // Zero Euler rotation ambiguity — slab, soffit, glass balustrade & brass handrail share the exact same arc!
  const mezzHalfAngle = Math.acos(Math.max(-1, Math.min(1, DIMENSIONS.ROTUNDA_MEZZ_Z_CUT / DIMENSIONS.ROTUNDA_MEZZ_INNER_R)));
  // Center South = +Z axis => angle = 0 in (x = sin(a)*r, z = cos(a)*r)
  const balShape = new THREE.Shape();
  const balSegs = 96;
  for (let i = 0; i <= balSegs; i++) {
    const a = -mezzHalfAngle + (i / balSegs) * (mezzHalfAngle * 2);
    const px = Math.sin(a) * (DIMENSIONS.ROTUNDA_OUTER_R + 0.12);
    const py = -Math.cos(a) * (DIMENSIONS.ROTUNDA_OUTER_R + 0.12); // rotateX(-PI/2) maps (x, y) -> (x, 0, -y) = (+Z south!)
    if (i === 0) balShape.moveTo(px, py);
    else balShape.lineTo(px, py);
  }
  for (let i = balSegs; i >= 0; i--) {
    const a = -mezzHalfAngle + (i / balSegs) * (mezzHalfAngle * 2);
    const px = Math.sin(a) * DIMENSIONS.ROTUNDA_MEZZ_INNER_R;
    const py = -Math.cos(a) * DIMENSIONS.ROTUNDA_MEZZ_INNER_R;
    balShape.lineTo(px, py);
  }
  balShape.closePath();
  const balSlabGeo = trackGeo(new THREE.ExtrudeGeometry(balShape, { depth: 0.54, bevelEnabled: false }));
  balSlabGeo.rotateX(-Math.PI / 2);
  {
    // Extruded shapes are mapped in metres: bring them to the slab size of the walls
    const uv = balSlabGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / SLABS, uv.getY(i) / SLABS);
  }
  const balSlab = new THREE.Mesh(balSlabGeo, mats.travertineDark);
  balSlab.position.y = DIMENSIONS.MEZZ_Y - 0.54;
  balSlab.receiveShadow = true;
  balSlab.castShadow = true;
  group.add(balSlab);
  // Crisp curved brushed-bronze inner fascia lip framing the 0.54m mezzanine balcony edge
  const balFasciaPts: THREE.Vector3[] = [];
  for (let i = 0; i <= balSegs; i++) {
    const a = -mezzHalfAngle + (i / balSegs) * (mezzHalfAngle * 2);
    balFasciaPts.push(new THREE.Vector3(Math.sin(a) * (DIMENSIONS.ROTUNDA_MEZZ_INNER_R - 0.02), DIMENSIONS.MEZZ_Y - 0.52, Math.cos(a) * (DIMENSIONS.ROTUNDA_MEZZ_INNER_R - 0.02)));
  }
  group.add(new THREE.Mesh(trackGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(balFasciaPts), 96, 0.048, 6, false)), mats.bronze));

  // Brass handrail + stanchion posts + curved low-iron glass balustrade sitting flush on the South Mezzanine inner edge
  const railPts: THREE.Vector3[] = [];
  for (let i = 0; i <= balSegs; i++) {
    const a = -mezzHalfAngle + (i / balSegs) * (mezzHalfAngle * 2);
    const rx = Math.sin(a) * (DIMENSIONS.ROTUNDA_MEZZ_INNER_R + 0.08);
    const rz = Math.cos(a) * (DIMENSIONS.ROTUNDA_MEZZ_INNER_R + 0.08);
    railPts.push(new THREE.Vector3(rx, DIMENSIONS.MEZZ_Y + 1.06, rz));
    if (i % 6 === 0) {
      addBox(0.055, 1.06, 0.055, rx, DIMENSIONS.MEZZ_Y + 0.53, rz, mats.bronzeDark);
    }
  }
  const railCurve = new THREE.CatmullRomCurve3(railPts);
  const railTube = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(railCurve, 96, 0.042, 8, false)), mats.brass);
  group.add(railTube);
  // Crisp brushed-brass end flange collars seating curved handrail cleanly at both ends
  for (const endPt of [railPts[0], railPts[railPts.length - 1]]) {
    const collar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.072, 0.072, 0.06, 12).rotateZ(Math.PI / 2)), mats.brass);
    collar.position.copy(endPt);
    collar.userData.skipReflector = true;
    group.add(collar);
  }

  const glassBalPts = new THREE.BufferGeometry();
  const gPos: number[] = [];
  for (let i = 0; i < balSegs; i++) {
    const p0 = railPts[i];
    const p1 = railPts[i + 1];
    const y0 = DIMENSIONS.MEZZ_Y + 0.06;
    const y1 = DIMENSIONS.MEZZ_Y + 1.02;
    gPos.push(p0.x, y0, p0.z, p1.x, y0, p1.z, p1.x, y1, p1.z);
    gPos.push(p0.x, y0, p0.z, p1.x, y1, p1.z, p0.x, y1, p0.z);
  }
  glassBalPts.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
  glassBalPts.computeVertexNormals();
  trackGeo(glassBalPts);
  const glassBalMesh = new THREE.Mesh(glassBalPts, mats.glassLowIron);
  glassBalMesh.userData.skipGTAO = true;
  group.add(glassBalMesh);

  // Point-fixed brushed brass glass spider clamps along Rotunda Mezzanine balustrade
  const spiderGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.06, 12));
  spiderGeo.rotateX(Math.PI / 2);
  for (let i = 0; i <= balSegs; i += 6) {
    const p = railPts[i];
    for (const sy of [DIMENSIONS.MEZZ_Y + 0.22, DIMENSIONS.MEZZ_Y + 0.88]) {
      const sp = new THREE.Mesh(spiderGeo, mats.brass);
      sp.position.set(p.x, sy, p.z);
      sp.lookAt(0, sy, 0);
      group.add(sp);
    }
  }
  // Radial glass-and-brass end guardrails closing both northern open edges of Rotunda-Empore
  for (const endAng of [-mezzHalfAngle, mezzHalfAngle]) {
    const r0 = DIMENSIONS.ROTUNDA_MEZZ_INNER_R + 0.08;
    const r1 = DIMENSIONS.ROTUNDA_OUTER_R - 0.34;
    const eLen = r1 - r0;
    const eMid = (r0 + r1) / 2;
    const ex = Math.sin(endAng) * eMid;
    const ez = Math.cos(endAng) * eMid;
    const eRotY = endAng + Math.PI / 2;
    const eRail = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.036, eLen, 10).rotateZ(Math.PI / 2)), mats.brass);
    eRail.position.set(ex, DIMENSIONS.MEZZ_Y + 1.06, ez);
    eRail.rotation.y = -eRotY;
    const eGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(eLen, 0.96, 0.03)), mats.glassLowIron);
    eGlass.position.set(ex, DIMENSIONS.MEZZ_Y + 0.54, ez);
    eGlass.rotation.y = -eRotY;
    eGlass.userData.skipGTAO = true;
    const eShoe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(eLen, 0.08, 0.06)), mats.bronzeDark);
    eShoe.position.set(ex, DIMENSIONS.MEZZ_Y + 0.04, ez);
    eShoe.rotation.y = -eRotY;
    group.add(eRail, eGlass, eShoe);
  }

  // =========================================================================
  // 3. NORTH SCULPTURE APSE, TWIN STAIRCASES, SKYBRIDGE & ALPINE WINDOW
  // =========================================================================
  // Ground floor North Apse stone paving dropped 8mm below rotFloor -> ZERO Z-fighting!
  addBox(30.4, 0.3, 27.6, 0, -0.158, -24.2, mats.travertineFloor, false, true);
  // Subtle bronze center sightline inlay leading straight to the Alpine Lake window
  for (const sx of [-2.4, 2.4]) addBox(0.06, 0.012, 26.8, sx, 0.0, -24.0, mats.brass);

  // Apse side enclosure walls butted cleanly (zero overlap!)
  const linkY = DIMENSIONS.MEZZ_Y;
  const linkTop = linkY + 3.3;
  for (const s of [-1, 1]) {
    const wallTop = DIMENSIONS.APSE_HEIGHT + 0.5;
    addBox(0.55, DIMENSIONS.APSE_HEIGHT, 11.8, s * 14.3, DIMENSIONS.APSE_HEIGHT / 2, -32.1, mats.travertine, true, true);
    addBox(0.75, wallTop, 13.95, s * 14.3, wallTop / 2, -15.025, mats.travertine, true, true);
    // Doorway at the head of the stairs (z in [-26.2, -22.0]), through which the skybridge reaches the upper galleries
    addBox(0.75, linkY - 0.4, 4.2, s * 14.3, (linkY - 0.4) / 2, -24.1, mats.travertine, true, true);
    addBox(0.75, wallTop - linkTop, 4.2, s * 14.3, (wallTop + linkTop) / 2, -24.1, mats.travertine, true, true);
    for (const z of [-26.17, -22.03]) addBox(0.83, linkTop - linkY, 0.07, s * 14.3, (linkTop + linkY) / 2, z, mats.bronzeDark, false, true);
    addBox(0.83, 0.07, 4.2, s * 14.3, linkTop - 0.035, -24.1, mats.bronzeDark, false, true);
    addBox(0.22, 0.035, 3.6, s * 14.12, linkTop - 0.05, -24.1, warmCoveMat);
    for (const z of [-26.10, -22.10]) addBox(0.06, linkTop - linkY - 0.08, 0.045, s * 14.08, (linkTop + linkY) / 2, z, mats.brass);
    // The link itself: glazed towards the lake, stone towards the plaza, flat roof
    addBox(3.08, linkTop - linkY + 0.4, 0.3, s * 16.21, (linkTop + linkY - 0.4) / 2, -21.85, mats.travertine, true, true);
    addBox(3.08, 0.3, 4.76, s * 16.21, linkTop + 0.15, -24.08, mats.travertineDark, true, true);
    addBox(2.2, 0.03, 0.12, s * 16.21, linkTop - 0.012, -24.1, warmCoveMat);
    addBox(3.08, linkTop - linkY, 0.03, s * 16.21, (linkTop + linkY) / 2, -26.3, mats.glassLowIron, false, false);
    const linkShade = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.12, linkTop - linkY + 0.2)), sunStop);
    linkShade.position.set(s * 16.21, (linkTop + linkY) / 2, -26.32);
    linkShade.castShadow = true;
    linkShade.userData.skipGTAO = linkShade.userData.skipReflector = linkShade.userData.skipLakeReflector = true;
    group.add(linkShade);
    addBox(3.08, 0.42, 0.24, s * 16.21, linkY - 0.21, -26.32, mats.travertineDark, true, true);
    for (const x of [14.72, 16.21, 17.7]) addBox(0.06, linkTop - linkY, 0.12, s * x, (linkTop + linkY) / 2, -26.3, mats.bronzeDark, true, true);
    addBox(3.08, 0.07, 0.12, s * 16.21, linkTop - 0.035, -26.3, mats.bronzeDark, true, true);
  }
  // North Apse Coffered Ceiling (starts cleanly NORTH of the Rotunda dome shell — zero dome clipping!)
  addBox(30.0, 0.6, 21.8, 0, DIMENSIONS.APSE_HEIGHT + 0.3, -26.8, mats.cofferedConcrete, true, true);
  // The two corners between that ceiling and the round drum, and the drum itself up to the ceiling
  const drumR = DIMENSIONS.ROTUNDA_OUTER_R + 0.6;
  for (const s of [-1, 1]) {
    const x0 = Math.sqrt(drumR * drumR - 15.9 * 15.9), x1 = 14.9;
    const corner = new THREE.Shape();
    corner.moveTo(s * x0, -15.9);
    corner.lineTo(s * x1, -15.9);
    for (let i = 0; i <= 16; i++) {
      const x = x1 + (x0 - x1) * (i / 16);
      corner.lineTo(s * x, -Math.sqrt(drumR * drumR - x * x));
    }
    const geo = trackGeo(new THREE.ExtrudeGeometry(corner, { depth: 0.6, bevelEnabled: false }));
    geo.rotateX(Math.PI / 2);
    geo.translate(0, DIMENSIONS.APSE_HEIGHT + 0.6, 0);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 30, uv.getY(i) / 22);
    const m = new THREE.Mesh(geo, mats.cofferedConcrete);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  for (let i = 0; i < segCount; i++) {
    const a = (i + 0.5) * ((2 * Math.PI) / segCount);
    const r = drumR - 0.2 + (i % 2) * 0.004;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (z > -8 || Math.abs(x) > 14.9) continue;
    pushDrumBox((2 * Math.PI * drumR) / segCount + 0.06, 2.7, 0.4, x, DIMENSIONS.APSE_HEIGHT - 1.3, z, -a + Math.PI / 2, mats.travertine, true, true);
  }
  for (const bz of [-18.6, -22.8, -27.0, -31.2, -35.4]) {
    addBox(29.0, 0.55, 0.55, 0, DIMENSIONS.APSE_HEIGHT - 0.28, bz, mats.travertineDark);
  }

  // Monumental North Alpine Lake Panoramic Curtain Wall split around openable Terrace Doors (|x|<3.2, y<4.4)!
  addBox(7.0, 13.0, 0.04, -6.7, 6.6, DIMENSIONS.APSE_Z_MIN, mats.glassLowIron, false, false);
  addBox(7.0, 13.0, 0.04, 6.7, 6.6, DIMENSIONS.APSE_Z_MIN, mats.glassLowIron, false, false);
  addBox(6.4, 8.6, 0.04, 0, 8.7, DIMENSIONS.APSE_Z_MIN, mats.glassLowIron, false, false);
  // Openable glass terrace doors with complete 4-sided Swiss bronze frames
  const ndHingeGeo = trackGeo(new THREE.BoxGeometry(0.08, 4.35, 0.10));
  const ndTopRailGeo = trackGeo(new THREE.BoxGeometry(2.97, 0.09, 0.10));
  const ndBotRailGeo = trackGeo(new THREE.BoxGeometry(2.97, 0.12, 0.10));
  const northDoorL = new THREE.Group();
  northDoorL.position.set(-3.16, 0, DIMENSIONS.APSE_Z_MIN);
  const ndPaneL = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.12, 4.3)), mats.glassLowIron);
  ndPaneL.position.set(1.56, 2.15, 0);
  ndPaneL.userData.skipGTAO = true;
  const ndFrameL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.10, 4.35, 0.10)), mats.bronzeDark);
  ndFrameL.position.set(3.1, 2.175, 0);
  const ndHingeL = new THREE.Mesh(ndHingeGeo, mats.bronzeDark);
  ndHingeL.position.set(0.04, 2.175, 0);
  const ndTopL = new THREE.Mesh(ndTopRailGeo, mats.bronzeDark);
  ndTopL.position.set(1.565, 4.305, 0);
  const ndBotL = new THREE.Mesh(ndBotRailGeo, mats.bronzeDark);
  ndBotL.position.set(1.565, 0.06, 0);
  const pullGeo = trackGeo(makePullBars());
  const ndHandleL = new THREE.Mesh(pullGeo, mats.brass);
  ndHandleL.position.set(3.1, 1.35, 0);
  const ndHitL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.16, 4.35, 0.28)), trackMat(new THREE.MeshBasicMaterial({ visible: false })));
  ndHitL.position.set(1.58, 2.175, 0);
  ndHitL.userData.skipGTAO = true;
  ndHitL.userData.skipReflector = true;
  northDoorL.add(ndPaneL, ndFrameL, ndHingeL, ndTopL, ndBotL, ndHandleL, ndHitL);
  group.add(northDoorL);
  const northDoorR = new THREE.Group();
  northDoorR.position.set(3.16, 0, DIMENSIONS.APSE_Z_MIN);
  const ndPaneR = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.12, 4.3)), mats.glassLowIron);
  ndPaneR.position.set(-1.56, 2.15, 0);
  ndPaneR.userData.skipGTAO = true;
  const ndFrameR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.10, 4.35, 0.10)), mats.bronzeDark);
  ndFrameR.position.set(-3.1, 2.175, 0);
  const ndHingeR = new THREE.Mesh(ndHingeGeo, mats.bronzeDark);
  ndHingeR.position.set(-0.04, 2.175, 0);
  const ndTopR = new THREE.Mesh(ndTopRailGeo, mats.bronzeDark);
  ndTopR.position.set(-1.565, 4.305, 0);
  const ndBotR = new THREE.Mesh(ndBotRailGeo, mats.bronzeDark);
  ndBotR.position.set(-1.565, 0.06, 0);
  const ndHandleR = new THREE.Mesh(pullGeo, mats.brass);
  ndHandleR.position.set(-3.1, 1.35, 0);
  const ndHitR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.16, 4.35, 0.28)), trackMat(new THREE.MeshBasicMaterial({ visible: false })));
  ndHitR.position.set(-1.58, 2.175, 0);
  ndHitR.userData.skipGTAO = true;
  ndHitR.userData.skipReflector = true;
  northDoorR.add(ndPaneR, ndFrameR, ndHingeR, ndTopR, ndBotR, ndHandleR, ndHitR);
  group.add(northDoorR);
  let northOpen = true;
  let northAngle = 1.48;
  northDoorL.rotation.y = northAngle;
  northDoorR.rotation.y = -northAngle;

  // Outer thick stone reveal piers flanking window
  for (const sx of [-11.8, 11.8]) {
    addBox(4.8, DIMENSIONS.APSE_HEIGHT, 1.2, sx, DIMENSIONS.APSE_HEIGHT / 2, DIMENSIONS.APSE_Z_MIN, mats.travertineDark, true, true);
  }
  // Refined Swiss gunmetal-bronze frame material for crisp North window & courtyard mullions (zero crushed pure black!)
  const anodizedFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: '#3c424a', metalness: 0.62, roughness: 0.42, envMapIntensity: 1.05 }));
  anodizedFrameMat.userData.skipAutoPbr = true; // smooth anodising: an added grain reads as timber in low sun
  // Vertical mullions (depth 0.26) & Horizontal transoms (depth 0.21 -> ZERO intersection Z-fighting!)
  // Jambs against the piers and a floor track close the frame
  for (const sx of [-1, 1]) {
    addBox(0.12, 13.16, 0.30, sx * 9.34, 6.58, DIMENSIONS.APSE_Z_MIN, anodizedFrameMat, true, false);
    addBox(6.2, 0.10, 0.30, sx * 6.3, 0.05, DIMENSIONS.APSE_Z_MIN, anodizedFrameMat, true, false);
  }
  addBox(6.4, 0.012, 0.16, 0, 0.004, DIMENSIONS.APSE_Z_MIN, anodizedFrameMat, false, false);
  for (const mx of [-6.4, -3.2, 3.2, 6.4]) {
    addBox(0.14, 13.16, 0.26, mx, 6.58, DIMENSIONS.APSE_Z_MIN, anodizedFrameMat, true, false);
  }
  for (const my of [4.4, 8.8, 13.1]) {
    addBox(18.68, 0.16, 0.21, 0, my, DIMENSIONS.APSE_Z_MIN, anodizedFrameMat, true, false);
  }
  // Stone lintel between the head of the glazing and the ceiling
  addBox(18.9, DIMENSIONS.APSE_HEIGHT - 13.16, 1.2, 0, (DIMENSIONS.APSE_HEIGHT + 13.16) / 2, DIMENSIONS.APSE_Z_MIN, mats.travertineDark, true, true);

  // Twin Monumental Straight-Run Stone Staircases widened +0.23m flush into outer Apse walls (zero shaft gap!)
  for (const s of [-1, 1]) {
    const stairW = DIMENSIONS.STAIR_X_OUTER - DIMENSIONS.STAIR_X_INNER + 0.23;
    const cx = s * (DIMENSIONS.STAIR_X_INNER + stairW / 2);
    const run = DIMENSIONS.STAIR_Z_START - DIMENSIONS.STAIR_Z_END;
    const steps = DIMENSIONS.STAIR_STEPS;
    const dz = run / steps;
    const dy = DIMENSIONS.MEZZ_Y / steps;

    const stairShape = new THREE.Shape();
    stairShape.moveTo(0, 0);
    stairShape.lineTo(run, 0);
    stairShape.lineTo(run, DIMENSIONS.MEZZ_Y);
    for (let i = steps - 1; i >= 0; i--) {
      const zStep = i * dz;
      const yStep = (i + 1) * dy;
      stairShape.lineTo(zStep, yStep);
      stairShape.lineTo(zStep, i * dy);
    }
    stairShape.closePath();
    const stairGeo = trackGeo(new THREE.ExtrudeGeometry(stairShape, { depth: stairW, bevelEnabled: false }));
    stairGeo.rotateY(Math.PI / 2);
    stairGeo.translate(-stairW / 2, 0, 0);
    // Rescale ExtrudeGeometry world-unit UVs so stair cheek matches large-format travertine slab wall!
    const stUv = stairGeo.attributes.uv as THREE.BufferAttribute;
    for (let u = 0; u < stUv.count; u++) {
      stUv.setXY(u, stUv.getX(u) * 0.10, stUv.getY(u) * 0.10);
    }
    stUv.needsUpdate = true;
    const stairMesh = new THREE.Mesh(stairGeo, mats.travertine);
    stairMesh.position.set(cx, 0, DIMENSIONS.STAIR_Z_START);
    stairMesh.castShadow = true;
    stairMesh.receiveShadow = true;
    group.add(stairMesh);

    // Sleek sloped dark-stone & brushed-brass stringer cap trimmed cleanly inside first riser (zero floor lip!)
    const strDx = DIMENSIONS.STAIR_Z_START - DIMENSIONS.STAIR_Z_END;
    // Closed string: a solid cheek that stands a hand above the nosings and carries the balusters
    const z0 = DIMENSIONS.STAIR_Z_START, z1 = DIMENSIONS.STAIR_Z_END, mez = DIMENSIONS.MEZZ_Y;
    const stringTop = (z: number) => Math.min(mez, dy + (mez / strDx) * (z0 - z)) + 0.07;
    const cheek = new THREE.Shape();
    cheek.moveTo(z0 + 0.03, 0);
    cheek.lineTo(z0 + 0.03, stringTop(z0));
    cheek.lineTo(z1 + dz, stringTop(z1));
    cheek.lineTo(z1, stringTop(z1));
    cheek.lineTo(z1, mez - 0.1);
    cheek.lineTo(z0 - 0.2, 0);
    cheek.closePath();
    const cheekGeo = trackGeo(new THREE.ExtrudeGeometry(cheek, { depth: 0.17, bevelEnabled: false }));
    cheekGeo.rotateY(-Math.PI / 2);
    const cheekUv = cheekGeo.attributes.uv as THREE.BufferAttribute;
    for (let u = 0; u < cheekUv.count; u++) cheekUv.setXY(u, cheekUv.getX(u) * 0.1, cheekUv.getY(u) * 0.1);
    const cheekMesh = new THREE.Mesh(cheekGeo, mats.travertine);
    cheekMesh.position.x = s > 0 ? DIMENSIONS.STAIR_X_INNER + 0.15 : -DIMENSIONS.STAIR_X_INNER + 0.02;
    cheekMesh.castShadow = cheekMesh.receiveShadow = true;
    group.add(cheekMesh);

    const stairNosingMat = trackMat(new THREE.MeshStandardMaterial({
      color: '#cbb07e', metalness: 0.42, roughness: 0.44, envMapIntensity: 0.65,
    }));
    for (let i = 0; i < steps; i++) {
      const sy = (i + 1) * dy;
      const sz = DIMENSIONS.STAIR_Z_START - (i + 0.5) * dz;
      addBox(stairW - 0.12, 0.026, 0.068, cx, sy + 0.013, sz + dz * 0.41, stairNosingMat);
      // Recessed bronze & warm-LED step-riser wall light every 3rd step flush on outer Apse stone wall!
      if (i % 3 === 1) {
        const lx = s * 13.91;
        addBox(0.032, 0.075, 0.18, lx, sy + 0.24, sz, mats.bronzeDark);
        addBox(0.036, 0.038, 0.13, lx, sy + 0.24, sz, warmCoveMat);
      }
    }

    // Inner glass & blackened-bronze balustrade anchored flush to stair treads with slim stanchions
    const innerX = s * (DIMENSIONS.STAIR_X_INNER + 0.08);
    const pStart = new THREE.Vector3(innerX, 1.06, DIMENSIONS.STAIR_Z_START - 0.15);
    const pEnd = new THREE.Vector3(innerX, DIMENSIONS.MEZZ_Y + 1.06, DIMENSIONS.STAIR_Z_END + 0.1);
    const railCurve = new THREE.CatmullRomCurve3([pStart, pEnd]);
    group.add(new THREE.Mesh(trackGeo(new THREE.TubeGeometry(railCurve, 8, 0.042, 8, false)), mats.brass));
    // Vertical stanchion posts anchored directly into stair steps with crisp cylindrical brass flange rosettes
    const postRosetteGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.076, 0.024, 16));
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const sx = pStart.x;
      const sz = THREE.MathUtils.lerp(pStart.z, pEnd.z, t);
      const syBase = stringTop(sz) - 0.02;
      const syRail = THREE.MathUtils.lerp(pStart.y, pEnd.y, t);
      addBox(0.055, syRail - syBase, 0.055, sx, (syBase + syRail) / 2, sz, mats.bronzeDark);
      const ros = new THREE.Mesh(postRosetteGeo, mats.brass);
      ros.position.set(sx, syBase + 0.03, sz);
      group.add(ros);
    }
    // Matching wall-mounted brushed brass handrail flush along outer Apse wall (x = ±13.925)
    const outerX = s * 13.78;
    const wStart = new THREE.Vector3(outerX, 0.98, DIMENSIONS.STAIR_Z_START - 0.15);
    const wEnd = new THREE.Vector3(outerX, DIMENSIONS.MEZZ_Y + 0.98, DIMENSIONS.STAIR_Z_END + 0.1);
    const wRet = new THREE.Vector3(s * 13.92, DIMENSIONS.MEZZ_Y + 0.98, DIMENSIONS.STAIR_Z_END + 0.1);
    const wCurve = new THREE.CatmullRomCurve3([wStart, wEnd]);
    group.add(new THREE.Mesh(trackGeo(new THREE.TubeGeometry(wCurve, 8, 0.032, 8, false)), mats.brass));
    group.add(new THREE.Mesh(trackGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([wEnd, wRet]), 4, 0.032, 8, false)), mats.brass));
    // Wall bracket standoffs with cylindrical brass wall rosettes seated directly on wall face
    const wallRosetteGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.074, 0.022, 16));
    wallRosetteGeo.rotateZ(Math.PI / 2);
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const by = THREE.MathUtils.lerp(0.98, DIMENSIONS.MEZZ_Y + 0.98, t);
      const bz = THREE.MathUtils.lerp(wStart.z, wEnd.z, t);
      addBox(0.14, 0.045, 0.045, s * 13.85, by, bz, mats.brass);
      const wRos = new THREE.Mesh(wallRosetteGeo, mats.brass);
      wRos.position.set(s * 13.915, by, bz);
      group.add(wRos);
    }

    // Sloped low-iron glass panel quad between pStart and pEnd
    const sgGeo = trackGeo(new THREE.BufferGeometry());
    sgGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          innerX, 0.18, pStart.z,
          innerX, DIMENSIONS.MEZZ_Y + 0.06, pEnd.z,
          innerX, pEnd.y - 0.04, pEnd.z,
          innerX, 0.18, pStart.z,
          innerX, pEnd.y - 0.04, pEnd.z,
          innerX, pStart.y - 0.04, pStart.z,
        ],
        3,
      ),
    );
    sgGeo.computeVertexNormals();
    const sgMesh = new THREE.Mesh(sgGeo, mats.glassLowIron);
    sgMesh.userData.skipGTAO = true;
    group.add(sgMesh);
    // Slim sloped bronze glazing shoe + intermediate stanchion posts for clear balustrade legibility
    const shoeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(innerX, 0.14, pStart.z),
      new THREE.Vector3(innerX, DIMENSIONS.MEZZ_Y + 0.06, pEnd.z),
    ]);
    group.add(new THREE.Mesh(trackGeo(new THREE.TubeGeometry(shoeCurve, 6, 0.034, 6, false)), mats.bronzeDark));
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      const sz = THREE.MathUtils.lerp(pStart.z, pEnd.z, t);
      const yBot = THREE.MathUtils.lerp(0.14, DIMENSIONS.MEZZ_Y + 0.06, t);
      const yTop = THREE.MathUtils.lerp(pStart.y - 0.02, pEnd.y - 0.02, t);
      addBox(0.04, Math.max(0.4, yTop - yBot), 0.04, innerX, (yBot + yTop) / 2, sz, mats.bronzeDark);
    }
  }

  // North Alpine Mezzanine Skybridge (y = 5.6m, z in [-26.2, -22.0], x in [-18.0, +18.0], butt-jointed with flush brass thresholds!)
  addBox(36.0, 0.42, 4.2, 0, DIMENSIONS.MEZZ_Y - 0.214, -24.1, mats.travertineDark, true, true);
  addWorldUVFloorBox(36.0, 0.012, 4.16, 0, DIMENSIONS.MEZZ_Y - 0.004, -24.1, mats.oakParquet, 1 / 28);
  for (const sx of [-1, 1]) {
    addBox(0.14, 0.010, 4.06, sx * DIMENSIONS.WING_X_INNER, DIMENSIONS.MEZZ_Y + 0.004, -24.1, mats.brass, false, true);
  }
  // Glass guardrails along North & South edges of Skybridge (skip stair openings on South edge!)
  const bridgeRail = (length: number, z: number) => {
    const rail = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.036, length, 14).rotateZ(Math.PI / 2)), mats.brass);
    rail.position.set(0, DIMENSIONS.MEZZ_Y + 1.08, z);
    group.add(rail);
    addBox(length, 0.12, 0.075, 0, DIMENSIONS.MEZZ_Y + 0.05, z, mats.bronzeDark, true, true); // glazing shoe
    const bays = Math.round(length / 1.7);
    for (let i = 0; i <= bays; i++) addBox(0.045, 1.06, 0.045, ((i / bays) - 0.5) * (length - 0.06), DIMENSIONS.MEZZ_Y + 0.53, z, mats.bronzeDark, true, false);
  };
  bridgeRail(20.6, -22.05);
  bridgeRail(27.82, -26.15); // stops cleanly at Apse side walls (|x| <= 13.91)
  addBox(20.6, 1.0, 0.03, 0, DIMENSIONS.MEZZ_Y + 0.54, -22.05, mats.glassLowIron);
  addBox(27.82, 1.0, 0.03, 0, DIMENSIONS.MEZZ_Y + 0.54, -26.15, mats.glassLowIron);

  // =========================================================================
  // 4. SYMMETRIC EAST & WEST WINGS (Helvetia Daylight + Oneiric Nocturnal)
  // =========================================================================
  const buildWing = (wing: 'helvetia' | 'oneiric') => {
    const s = wing === 'helvetia' ? -1 : 1;
    const isDark = wing === 'oneiric';
    const floorMat = isDark ? mats.basaltFloor : mats.oakParquet;
    const wallMat = isDark ? mats.plasterDark : mats.plasterWarm;
    const trimMat = isDark ? mats.bronze : mats.bronzeDark;
    const coveMat = isDark ? oneiricCoveMat : coolCoveMat;
    const cx = s * 36.0;

    // Ground Floor ring slab with EXACT non-overlapping corners & world-space UVs (ZERO diagonal floor seam!)
    const floorTileScale = isDark ? 1 / 24 : 1 / 28;
    addWorldUVFloorBox(36.0, 0.3, 15.0, cx, -0.15, -20.5, floorMat, floorTileScale);
    addWorldUVFloorBox(36.0, 0.3, 13.0, cx, -0.15, 7.5, floorMat, floorTileScale);
    addWorldUVFloorBox(12.0, 0.3, 14.0, s * 48.0, -0.15, -6.0, floorMat, floorTileScale);
    addWorldUVFloorBox(12.0, 0.3, 14.0, s * 24.0, -0.15, -6.0, floorMat, floorTileScale);

    // Upper Mezzanine ring slab (exact non-overlapping bands & world-space UVs!)
    const soffitMat = isDark ? oneiricSoffitMat : mats.plasterWarm;
    addWorldUVFloorBox(36.0, 0.16, 15.0, cx, DIMENSIONS.MEZZ_Y - 0.08, -20.5, floorMat, floorTileScale);
    addWorldUVFloorBox(36.0, 0.16, 13.0, cx, DIMENSIONS.MEZZ_Y - 0.08, 7.5, floorMat, floorTileScale);
    addWorldUVFloorBox(12.0, 0.16, 14.0, s * 48.0, DIMENSIONS.MEZZ_Y - 0.08, -6.0, floorMat, floorTileScale);
    addWorldUVFloorBox(12.0, 0.16, 14.0, s * 24.0, DIMENSIONS.MEZZ_Y - 0.08, -6.0, floorMat, floorTileScale);
    // Shadow casters buried in the slab: its own underside lies too close to the lit wall and leaks sun
    for (const [w, d, x, z] of [[36.5, 15.2, cx, -20.5], [36.5, 13.2, cx, 7.5], [12.4, 14, s * 48.1, -6], [12.2, 14, s * 24.0, -6]]) addBox(w, 0.08, d, x, DIMENSIONS.MEZZ_Y - 0.12, z, soffitMat, true, false);
    // Clean plaster soffit undersides
    addBox(36.0, 0.24, 15.0, cx, DIMENSIONS.MEZZ_Y - 0.28, -20.5, soffitMat, true, true);
    addBox(36.0, 0.24, 13.0, cx, DIMENSIONS.MEZZ_Y - 0.28, 7.5, soffitMat, true, true);
    addBox(12.0, 0.24, 14.0, s * 48.0, DIMENSIONS.MEZZ_Y - 0.28, -6.0, soffitMat, true, true);
    addBox(12.0, 0.24, 14.0, s * 24.0, DIMENSIONS.MEZZ_Y - 0.28, -6.0, soffitMat, true, true);

    // Outer Perimeter Walls (full height 11.6m)
    const H = DIMENSIONS.WING_UPPER_HEIGHT;
    addBox(36.8, H, 0.48, cx, H / 2, DIMENSIONS.WING_Z_MIN, wallMat, true, true); // North outer
    addBox(36.8, H, 0.48, cx, H / 2, DIMENSIONS.WING_Z_MAX, wallMat, true, true); // South outer
    addBox(0.48, H, 42.8, s * DIMENSIONS.WING_X_OUTER, H / 2, -7.0, wallMat, true, true); // Far outer
    // Continuous dark Valser-stone waterfront foundation plinth grounding wing bases solidly past lake waterline (y = -1.60 -> -2.29), strictly below indoor y = 0.0!
    // Butt-jointed corner: Far outer plinth starts strictly south of North plinth's south face (zero coplanar corner overlap!)
    addBox(37.2, 2.28, 0.72, cx, -1.15, DIMENSIONS.WING_Z_MIN - 0.12, mats.valserMonolith, false, true);
    addBox(0.72, 2.28, 42.48, s * (DIMENSIONS.WING_X_OUTER + 0.12), -1.15, -6.64, mats.valserMonolith, false, true);
    // Exterior dark-stone drip-edge plinth caps strictly outside North & Far outer walls (butt-jointed, zero indoor overlap)
    addBox(37.2, 0.12, 0.24, cx, 0.02, DIMENSIONS.WING_Z_MIN - 0.28, mats.valserMonolith, false, true);
    addBox(0.24, 0.12, 42.96, s * (DIMENSIONS.WING_X_OUTER + 0.28), 0.02, -6.88, mats.valserMonolith, false, true);

    // Inner Rotunda-side Wing Wall (with openings for South/North Portals and Skybridge!)
    // South bay: z in [4.6, 14.0]
    addBox(0.48, H, 9.4, s * DIMENSIONS.WING_X_INNER, H / 2, 9.3, wallMat, true, true);
    // North bay: z in [-22.0, -4.6] (Skybridge opens at z in [-26.2, -22.0] on mezzanine!)
    addBox(0.48, H, 17.4, s * DIMENSIONS.WING_X_INNER, H / 2, -13.3, wallMat, true, true);
    // Upper wall round the skybridge doorway
    addBox(0.48, H - DIMENSIONS.MEZZ_Y, 2.0, s * DIMENSIONS.WING_X_INNER, (H + DIMENSIONS.MEZZ_Y) / 2, -27.2, wallMat, true, true);
    addBox(0.48, H - linkTop, 4.2, s * DIMENSIONS.WING_X_INNER, (H + linkTop) / 2, -24.1, wallMat, true, true);
    for (const z of [-26.17, -22.03]) addBox(0.56, linkTop - linkY, 0.07, s * DIMENSIONS.WING_X_INNER, (linkTop + linkY) / 2, z, trimMat, false, true);
    addBox(0.56, 0.07, 4.2, s * DIMENSIONS.WING_X_INNER, linkTop - 0.035, -24.1, trimMat, false, true);
    // Ground-floor fill under Skybridge end so GF stays cleanly closed
    addBox(0.48, DIMENSIONS.MEZZ_Y, 6.2, s * DIMENSIONS.WING_X_INNER, DIMENSIONS.MEZZ_Y / 2, -25.0, wallMat, true, true);

    // Monumental portal frames sealing drum-to-wing corners COMPLETELY (zero exterior sky leaks!)
    const jambMat = isDark ? mats.travertineDark : mats.travertine;
    const underDome = DIMENSIONS.ROTUNDA_SPRING_Y - 0.1; // above this only what stands clear of the vault may rise
    for (const pz of [-4.72, 4.72]) {
      addBox(3.8, underDome, 0.78, s * 16.9, underDome / 2, pz, jambMat, true, true);
      addBox(1.5, H + 0.8 - underDome, 0.78, s * 18.05, (H + 0.8 + underDome) / 2, pz, jambMat, true, true);
      // Crisp brushed brass reveal trim framing the Rotunda portal opening
      addBox(0.14, H, 0.08, s * 15.55, H / 2, pz + (pz > 0 ? -0.38 : 0.38), mats.brass);
    }
    for (const bz of [-9.35, 9.35]) {
      const top = H + 1.4, mid = (top + underDome) / 2;
      // Ends inside the wing wall: any further and it buries the pictures hung on the other side
      addBox(3.9, underDome, 8.4, s * 16.15, underDome / 2, bz, jambMat, true, true);
      addBox(1.3, H - underDome, 8.4, s * 17.45, (H + underDome) / 2, bz, jambMat, true, true);
      addBox(2.2, top - H, 8.4, s * 17.9, (top + H) / 2, bz, jambMat, true, true);
      addBox(2.6, top - underDome, 3.2, s * 15.5, mid, Math.sign(bz) * 11.95, jambMat, true, true);
    }
    // Overhead soffit ceiling lid seated strictly outside the 16.8m Rotunda drum (zero bleed inside dome!)
    addBox(2.6, 0.8, 12.0, s * 17.7, H + 0.4, 0, isDark ? mats.travertineDark : mats.travertineDark, true, true);
    // Portal floor bridge strips tucked 8mm under rotFloor & Wing floor (ZERO Z-fighting!) + OG brass threshold
    addBox(3.2, 0.3, 9.8, s * 17.0, -0.158, 0, isDark ? mats.basaltFloor : mats.travertineFloor, false, true);
    addBox(3.2, 0.4, 9.8, s * 17.0, DIMENSIONS.MEZZ_Y - 0.208, 0, isDark ? mats.basaltFloor : mats.travertineFloor, false, true);
    addBox(0.12, 0.012, 8.8, s * 16.55, DIMENSIONS.MEZZ_Y + 0.002, 0, mats.brass, false, true);

    // Crisp recessed baseboards (shadow gap + brass line) + continuous brushed-bronze picture-hanging rails (Galerieschiene)!
    for (const yB of [0, DIMENSIONS.MEZZ_Y]) {
      addBox(35.8, 0.14, 0.06, cx, yB + 0.07, DIMENSIONS.WING_Z_MIN + 0.26, trimMat);
      addBox(35.8, 0.14, 0.06, cx, yB + 0.07, DIMENSIONS.WING_Z_MAX - 0.26, trimMat);
      addBox(0.06, 0.14, 41.8, s * (DIMENSIONS.WING_X_OUTER - 0.26), yB + 0.07, -7.0, trimMat);
      const yRail = yB + 4.65;
      addBox(35.8, 0.042, 0.038, cx, yRail, DIMENSIONS.WING_Z_MIN + 0.26, mats.bronze);
      addBox(35.8, 0.042, 0.038, cx, yRail, DIMENSIONS.WING_Z_MAX - 0.26, mats.bronze);
      addBox(0.038, 0.042, 41.8, s * (DIMENSIONS.WING_X_OUTER - 0.26), yRail, -7.0, mats.bronze);
    }

    // Perimeter Ceiling Cove Light Strips (Oneiric recessed behind slim bronze baffle lip to kill razor wall glare!)
    for (const yC of [DIMENSIONS.WING_GF_CEILING - 0.02, H - 0.04]) {
      addBox(34.0, 0.055, 0.22, cx, yC, DIMENSIONS.WING_Z_MIN + 1.0, coveMat);
      addBox(34.0, 0.055, 0.22, cx, yC, DIMENSIONS.WING_Z_MAX - 1.0, coveMat);
      addBox(0.22, 0.055, 39.0, s * (DIMENSIONS.WING_X_OUTER - 1.0), yC, -7.0, coveMat);
      if (isDark) {
        addBox(34.2, 0.09, 0.06, cx, yC - 0.03, DIMENSIONS.WING_Z_MIN + 1.15, mats.bronzeDark);
        addBox(34.2, 0.09, 0.06, cx, yC - 0.03, DIMENSIONS.WING_Z_MAX - 1.15, mats.bronzeDark);
        addBox(0.06, 0.09, 39.2, s * (DIMENSIONS.WING_X_OUTER - 1.15), yC - 0.03, -7.0, mats.bronzeDark);
      }
    }

    // Ceiling structure over outer wing rings (open sky over Helvetia Courtyard; dark vault over Oneiric!)
    if (!isDark) {
      // Fondation-Beyeler-style white-oak daylight louvers under glowing glass skylight ceiling (non-overlapping!)
      addBox(36.0, 0.25, 15.0, cx, H + 0.12, -20.5, mats.plasterWarm);
      addBox(36.0, 0.25, 13.0, cx, H + 0.12, 7.5, mats.plasterWarm);
      addBox(12.0, 0.25, 14.0, s * 48.0, H + 0.12, -6.0, mats.plasterWarm);
      addBox(12.0, 0.25, 14.0, s * 24.0, H + 0.12, -6.0, mats.plasterWarm);
      // Frosted skylights spread the daylight: direct sun reaches the galleries through the courtyard glass only
      for (const [w, d, x, z] of [[36.2, 15.2, cx, -20.5], [36.2, 13.2, cx, 7.5], [12.2, 14, s * 48.0, -6], [12.2, 14, s * 24.0, -6]]) {
        const lid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.1, d)), sunStop);
        lid.position.set(x, H + 0.12, z);
        lid.castShadow = true;
        lid.userData.skipGTAO = lid.userData.skipReflector = lid.userData.skipLakeReflector = true;
        group.add(lid);
      }
      // Recessed daylight skylight bays with warm timber louver baffles
      for (const lx of [-48, -36, -24]) {
        for (const lz of [-21, 7.5]) {
          const sk = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(7.2, 6.4)), skylightGlowMat);
          sk.rotation.x = Math.PI / 2;
          sk.position.set(lx, H - 0.02, lz);
          group.add(sk);
          for (let b = -3; b <= 3; b++) {
            addBox(7.2, 0.24, 0.06, lx, H - 0.18, lz + b * 0.9, mats.louverOak, true, false);
          }
        }
      }
      // Side skylights along far outer and inner gallery corridors
      for (const lx of [-48, -24]) {
        const sk = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(6.8, 12.2)), skylightGlowMat);
        sk.rotation.x = Math.PI / 2;
        sk.position.set(lx, H - 0.02, -6.0);
        group.add(sk);
        for (let b = -6; b <= 6; b++) {
          addBox(6.8, 0.22, 0.06, lx, H - 0.18, -6.0 + b * 0.92, mats.louverOak, true, false);
        }
      }
    } else {
      // Oneiric Nocturnal Cathedral: lifted dark-slate acoustic ceiling (casts shadows to seal sun!) + ribbed arches + brass rings
      addBox(36.2, 0.5, 42.8, 36.1, H + 0.25, -7.0, oneiricSoffitMat, true, true);
      for (let z = -24; z <= 10; z += 6.8) {
        addBox(35.8, 0.45, 0.38, cx, H - 0.22, z, mats.bronzeDark);
        addBox(35.8, 0.055, 0.12, cx, H - 0.46, z, oneiricCoveMat);
      }
      // Floating champagne-bronze ring chandelier inside the Mirror Pool Atrium (raised cleanly above clock crown!)
      for (const [rr, ry] of [[3.8, 9.35], [2.7, 8.15], [1.7, 7.05]]) {
        const ch = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(rr, 0.065, 10, 48)), mats.brass);
        ch.rotation.x = Math.PI / 2;
        ch.position.set(36.0, ry, -6.0);
        group.add(ch);
        const chGlow = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(rr - 0.04, 0.025, 6, 48)), oneiricCoveMat);
        chGlow.rotation.x = Math.PI / 2;
        chGlow.position.set(36.0, ry - 0.05, -6.0);
        group.add(chGlow);
        // Razor-thin vertical aircraft steel suspension cables anchoring rings cleanly to ceiling (y = 11.15)!
        const cableLen = Math.max(0.5, H - ry);
        const cableGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.011, cableLen, 6));
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * Math.PI * 2 + 0.4;
          const cab = new THREE.Mesh(cableGeo, mats.bronzeDark);
          cab.position.set(36.0 + Math.cos(ang) * rr, ry + cableLen * 0.5, -6.0 + Math.sin(ang) * rr);
          cab.userData.skipGTAO = true;
          group.add(cab);
        }
      }
      // Twin aircraft suspension cables descending to the top crown pivot (y = 4.5) of Oneiric Soft-Time Clock
      const clockCableLen = H - 4.45;
      const clockCableGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, clockCableLen, 6));
      for (const ox of [-0.08, 0.08]) {
        const cc = new THREE.Mesh(clockCableGeo, mats.bronzeDark);
        cc.position.set(36.0 + ox, 4.45 + clockCableLen * 0.5, -6.0);
        cc.userData.skipGTAO = true;
        group.add(cc);
      }
    }

    // Centerpiece Atrium Framing (Glass Botanical Courtyard on West / Dark Mirror Pool Vault on East)
    const aX0 = s < 0 ? -DIMENSIONS.ATRIUM_X_OUTER : DIMENSIONS.ATRIUM_X_INNER;
    const aX1 = s < 0 ? -DIMENSIONS.ATRIUM_X_INNER : DIMENSIONS.ATRIUM_X_OUTER;
    const aZ0 = DIMENSIONS.ATRIUM_Z_MIN;
    const aZ1 = DIMENSIONS.ATRIUM_Z_MAX;
    const aCX = (aX0 + aX1) / 2;
    const aCZ = (aZ0 + aZ1) / 2;
    const aW = Math.abs(aX1 - aX0);
    const aD = aZ1 - aZ0;
    // The court over its water; visitors look in from the galleries around it
    const courtPicture = (height: number) => {
      const p = createRoomPicture({ room: around(aCX - aW / 2 - 11, -0.06, aCZ - aD / 2 - 14, aCX + aW / 2 + 11, 13, aCZ + aD / 2 + 12), eye: new THREE.Vector3(aCX, height, aCZ), face: 512, water: true });
      disposables.push(p);
      return p;
    };

    // Subtle acoustic shadow-gap reveals + flush recessed linear light slots on Helvetia GF ceiling!
    if (!isDark) {
      for (const lz of [4.2, 8.8, -16.8, -22.2]) {
        addBox(30.0, 0.04, 0.10, cx, DIMENSIONS.WING_GF_CEILING - 0.01, lz, mats.bronzeDark);
        addBox(24.0, 0.03, 0.16, cx, DIMENSIONS.WING_GF_CEILING - 0.015, lz + 0.85, coolCoveMat);
      }
    }

    // Structural 0.46m fascia beam + crisp brass lip trim around 12x14m mezzanine atrium edge (butt-jointed -> zero corner overlap!)
    const fH = 0.46;
    const fY = DIMENSIONS.MEZZ_Y - fH / 2 + 0.022; // a low kerb; level with the floor the two would flicker
    const fMat = isDark ? mats.valserMonolith : mats.travertineDark;
    addBox(aW + 0.36, fH, 0.24, aCX, fY, aZ0 - 0.06, fMat);
    addBox(aW + 0.36, fH, 0.24, aCX, fY, aZ1 + 0.06, fMat);
    addBox(0.24, fH, aD - 0.12, aX0 - 0.06, fY, aCZ, fMat);
    addBox(0.24, fH, aD - 0.12, aX1 + 0.06, fY, aCZ, fMat);
    addBox(aW + 0.38, 0.045, 0.06, aCX, DIMENSIONS.MEZZ_Y - fH, aZ0 + 0.06, mats.brass);
    addBox(aW + 0.38, 0.045, 0.06, aCX, DIMENSIONS.MEZZ_Y - fH, aZ1 - 0.06, mats.brass);
    addBox(0.06, 0.045, aD - 0.18, aX0 + 0.06, DIMENSIONS.MEZZ_Y - fH, aCZ, mats.brass);
    addBox(0.06, 0.045, aD - 0.18, aX1 - 0.06, DIMENSIONS.MEZZ_Y - fH, aCZ, mats.brass);

    if (!isDark) {
      // WEST: Full-height blackened-bronze mullioned glass walls enclosing the open-sky Botanical Courtyard!
      // South face (z = aZ1) splits cleanly around a walkable Courtyard Glass Door (x in [-37.2, -34.8], y in [0, 3.6])!
      const glSides: Array<{ x: number; z: number; w: number; d: number; skipDoor?: boolean }> = [
        { x: aCX, z: aZ0, w: aW - 0.04, d: 0.05 },
        { x: aCX, z: aZ1, w: aW - 0.04, d: 0.05, skipDoor: true },
        { x: aX0, z: aCZ, w: 0.05, d: aD - 0.04 },
        { x: aX1, z: aCZ, w: 0.05, d: aD - 0.04 },
      ];
      for (const gs of glSides) {
        if (gs.skipDoor) {
          addBox(4.8, H - 0.4, gs.d, -39.6, (H - 0.4) / 2, gs.z, mats.glassLowIron, false, false);
          addBox(4.8, H - 0.4, gs.d, -32.4, (H - 0.4) / 2, gs.z, mats.glassLowIron, false, false);
          addBox(2.4, H - 4.0, gs.d, -36.0, 3.6 + (H - 4.0) / 2, gs.z, mats.glassLowIron, false, false);
        } else {
          addBox(gs.w, H - 0.4, gs.d, gs.x, (H - 0.4) / 2, gs.z, mats.glassLowIron, false, false);
        }
        // Horizontal transoms (thickness 0.14) vs Vertical mullions (thickness 0.18 -> ZERO intersection Z-fighting!) + corner spider clips
        for (const ty of [0.08, 3.6, 5.44, 8.8, H - 0.14]) {
          if (gs.skipDoor && ty === 0.08) continue;
          const th = ty === 5.44 ? 0.34 : 0.14;
          if (gs.w > gs.d) addBox(gs.w, th, 0.14, gs.x, ty, gs.z, anodizedFrameMat, true, true);
          else addBox(0.14, th, gs.d, gs.x, ty, gs.z, anodizedFrameMat, true, true);
        }
        if (gs.w > gs.d) {
          for (let mx = aX0; mx <= aX1 + 0.05; mx += 3.0) {
            if (gs.skipDoor && Math.abs(mx + 36.0) < 0.5) continue;
            addBox(0.11, H, 0.18, mx, H / 2, gs.z, anodizedFrameMat, true, false);
            for (const ty of [3.6, 5.44, 8.8]) addBox(0.16, 0.16, 0.21, mx, ty, gs.z, mats.brass);
          }
        } else {
          for (let mz = aZ0; mz <= aZ1 + 0.05; mz += 3.5) {
            addBox(0.18, H, 0.11, gs.x, H / 2, mz, anodizedFrameMat, true, false);
            for (const ty of [3.6, 5.44, 8.8]) addBox(0.21, 0.16, 0.16, gs.x, ty, mz, mats.brass);
          }
        }
      }

      // Doorway jamb mullions framing the Courtyard Glass Door cleanly
      for (const dx of [-37.2, -34.8]) {
        addBox(0.11, 3.6, 0.20, dx, 1.8, 1.0, anodizedFrameMat, true, false);
      }

      // Courtyard ground: 4 non-overlapping gravel slabs leaving a clean cutout for the sunken pebble rill!
      const rillW = 3.8;
      const rillD = 9.4;
      const rillCX = aCX - 0.3;
      const rillCZ = aCZ - 0.9;
      const rx0 = rillCX - rillW / 2, rx1 = rillCX + rillW / 2;
      const rz0 = rillCZ - rillD / 2, rz1 = rillCZ + rillD / 2;
      addBox(rx0 - aX0, 0.25, aD, (aX0 + rx0) / 2, -0.14, aCZ, mats.gravel, false, true);
      addBox(aX1 - rx1, 0.25, aD, (rx1 + aX1) / 2, -0.14, aCZ, mats.gravel, false, true);
      addBox(rillW, 0.25, rz0 - aZ0, rillCX, -0.14, (aZ0 + rz0) / 2, mats.gravel, false, true);
      addBox(rillW, 0.25, aZ1 - rz1, rillCX, -0.14, (rz1 + aZ1) / 2, mats.gravel, false, true);

      // Rill stone curb + visibly exposed pebble bed + animated water channel (clear of open door!)
      addBox(rillW, 0.18, rillD, rillCX, -0.115, rillCZ, mats.pebbleBed, false, true);
      addBox(rillW + 0.44, 0.16, 0.24, rillCX, 0.05, rz0 - 0.1, mats.travertineDark, false, true);
      addBox(rillW + 0.44, 0.16, 0.24, rillCX, 0.05, rz1 + 0.1, mats.travertineDark, false, true);
      addBox(0.24, 0.16, rillD, rx0 - 0.1, 0.05, rillCZ, mats.travertineDark, false, true);
      addBox(0.24, 0.16, rillD, rx1 + 0.1, 0.05, rillCZ, mats.travertineDark, false, true);

      const rillWater = createReflectivePool({
        geometry: new THREE.PlaneGeometry(rillW, rillD),
        textureSize: 128,
        deepColor: '#142c33',
        shallowColor: '#36585e',
        rippleStrength: 0.036,
        rippleFreq: 0.85,
        rippleSpeed: 0.22,
        reflectivity: 0.84,
        opacity: 0.78,
        causticIntensity: 0.48,
        picture: courtPicture(0.9),
      });
      rillWater.mesh.rotation.x = -Math.PI / 2;
      rillWater.mesh.position.set(rillCX, 0.035, rillCZ);
      group.add(rillWater.mesh);
      pools.push(rillWater);
    } else {
      // EAST: Sunken Nocturnal Mirror Pool Chamber with low honed basalt parapet & glass guardrails
      addBox(aW, 0.4, aD, aCX, -0.38, aCZ, mats.basaltFloor, false, true);
      // Low basalt curb on GF + glass balustrade on both GF and Mezzanine
      for (const yL of [0, DIMENSIONS.MEZZ_Y]) {
        const bh = yL === 0 ? 0.55 : 0.0;
        if (bh > 0) {
          const addWorldMappedBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, uvScale = 1 / 2.4) => {
            const g = trackGeo(new THREE.BoxGeometry(w, h, d));
            const pos = g.attributes.position as THREE.BufferAttribute;
            const nrm = g.attributes.normal as THREE.BufferAttribute;
            const uv = g.attributes.uv as THREE.BufferAttribute;
            for (let i = 0; i < pos.count; i++) {
              const px = pos.getX(i) + x, py = pos.getY(i) + y, pz = pos.getZ(i) + z;
              const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
              if (nx > 0.5) uv.setXY(i, pz * uvScale, py * uvScale);
              else if (ny > 0.5) uv.setXY(i, px * uvScale, pz * uvScale);
              else uv.setXY(i, px * uvScale, py * uvScale);
            }
            uv.needsUpdate = true;
            const m = new THREE.Mesh(g, mat);
            m.position.set(x, y, z);
            m.castShadow = true;
            m.receiveShadow = true;
            group.add(m);
            return m;
          };
          // Butt-jointed monolithic Valser stone curb walls with world-scaled strata + coping cap
          addWorldMappedBox(aW + 0.28, bh, 0.28, aCX, bh / 2, aZ0, mats.valserQuartzite, 1 / 2.4);
          addWorldMappedBox(aW + 0.28, bh, 0.28, aCX, bh / 2, aZ1, mats.valserQuartzite, 1 / 2.4);
          addWorldMappedBox(0.28, bh, aD - 0.28, aX0, bh / 2, aCZ, mats.valserQuartzite, 1 / 2.4);
          addWorldMappedBox(0.28, bh, aD - 0.28, aX1, bh / 2, aCZ, mats.valserQuartzite, 1 / 2.4);
          addWorldMappedBox(aW + 0.34, 0.032, 0.31, aCX, bh + 0.006, aZ0, mats.valserMonolith, 1 / 2.4);
          addWorldMappedBox(aW + 0.34, 0.032, 0.31, aCX, bh + 0.006, aZ1, mats.valserMonolith, 1 / 2.4);
          addWorldMappedBox(0.31, 0.032, aD - 0.28, aX0, bh + 0.006, aCZ, mats.valserMonolith, 1 / 2.4);
          addWorldMappedBox(0.31, 0.032, aD - 0.28, aX1, bh + 0.006, aCZ, mats.valserMonolith, 1 / 2.4);
          // Clean recessed non-emissive brushed-brass shadow-gap reveal anchoring Mirror Pool (butt-jointed corners!)
          addBox(aW + 0.33, 0.048, 0.04, aCX, 0.024, aZ0 - 0.145, mats.brass);
          addBox(aW + 0.33, 0.048, 0.04, aCX, 0.024, aZ1 + 0.145, mats.brass);
          addBox(0.04, 0.048, aD - 0.24, aX0 - 0.145, 0.024, aCZ, mats.brass);
          addBox(0.04, 0.048, aD - 0.24, aX1 + 0.145, 0.024, aCZ, mats.brass);
          addBox(aW + 0.36, 0.026, 0.06, aCX, 0.055, aZ0 - 0.15, mats.bronzeDark);
          addBox(aW + 0.36, 0.026, 0.06, aCX, 0.055, aZ1 + 0.15, mats.bronzeDark);
          addBox(0.06, 0.026, aD - 0.22, aX0 - 0.15, 0.055, aCZ, mats.bronzeDark);
          addBox(0.06, 0.026, aD - 0.22, aX1 + 0.15, 0.055, aCZ, mats.bronzeDark);
          addContactShadow(aCX, 0, aCZ, aW + 2.6, aD + 2.6);
        }
        const railY = yL + 1.06;
        const postBase = bh > 0 ? bh + 0.022 : yL;
        const postH = railY - 0.02 - postBase;
        const glassH = postH - 0.06;
        const glassY = postBase + 0.04 + glassH * 0.5;
        for (let i = 0; i <= 7; i++) {
          const px = aX0 + (i / 7) * aW, pz = aZ0 + (i / 7) * aD;
          for (const z of [aZ0, aZ1]) addBox(0.04, postH, 0.04, px, postBase + postH * 0.5, z, mats.bronzeDark, true, false);
          if (i > 0 && i < 7) for (const x of [aX0, aX1]) addBox(0.04, postH, 0.04, x, postBase + postH * 0.5, pz, mats.bronzeDark, true, false);
        }
        // Butt-jointed handrail corners (zero Z-fighting overlap!)
        addBox(aW + 0.08, 0.055, 0.08, aCX, railY, aZ0, mats.brass);
        addBox(aW + 0.08, 0.055, 0.08, aCX, railY, aZ1, mats.brass);
        addBox(0.08, 0.055, aD - 0.08, aX0, railY, aCZ, mats.brass);
        addBox(0.08, 0.055, aD - 0.08, aX1, railY, aCZ, mats.brass);
        addBox(aW, glassH, 0.03, aCX, glassY, aZ0, mats.glassLowIron);
        addBox(aW, glassH, 0.03, aCX, glassY, aZ1, mats.glassLowIron);
        addBox(0.03, glassH, aD, aX0, glassY, aCZ, mats.glassLowIron);
        addBox(0.03, glassH, aD, aX1, glassY, aCZ, mats.glassLowIron);
      }
      // Subtle glowing amber waterline strip recessed strictly under Mirror Pool stone overhang
      addBox(aW - 0.24, 0.03, 0.06, aCX, -0.02, aZ0 + 0.12, oneiricCoveMat);
      addBox(aW - 0.24, 0.03, 0.06, aCX, -0.02, aZ1 - 0.12, oneiricCoveMat);
      addBox(0.06, 0.03, aD - 0.24, aX0 + 0.12, -0.02, aCZ, oneiricCoveMat);
      addBox(0.06, 0.03, aD - 0.24, aX1 - 0.12, -0.02, aCZ, oneiricCoveMat);

      const mirrorWater = createReflectivePool({
        geometry: new THREE.PlaneGeometry(aW - 0.02, aD - 0.02),
        textureSize: 512,
        deepColor: '#03060c',
        shallowColor: '#08101c',
        rippleStrength: 0.005,
        rippleFreq: 0.42,
        rippleSpeed: 0.14,
        reflectivity: 0.96,
        opacity: 0.96,
        causticIntensity: 0.0,
        picture: courtPicture(1.4),
      });
      mirrorWater.mesh.rotation.x = -Math.PI / 2;
      mirrorWater.mesh.position.set(aCX, -0.06, aCZ);
      group.add(mirrorWater.mesh);
      pools.push(mirrorWater);
    }

    // Articulated track-lighting rails + INSTANCED spotlights (288 -> 4 draw calls!)
    const railMat = mats.bronzeDark;
    const canGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.082, 0.24, 14));
    const snootGeo = trackGeo(new THREE.CylinderGeometry(0.072, 0.072, 0.065, 14));
    const stemGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 6));
    const lensGeo = trackGeo(new THREE.CircleGeometry(0.056, 10));
    lensGeo.rotateX(Math.PI / 2);
    const spotLedMat = trackMat(
      new THREE.MeshBasicMaterial({ color: isDark ? '#ffe1b0' : '#fff7e6' }),
    );
    const spots: Array<{ x: number; y: number; z: number; rotX: number; rotZ: number }> = [];
    for (const yL of [DIMENSIONS.WING_GF_CEILING - 0.18, H - 0.52]) {
      addBox(31.0, 0.045, 0.055, cx, yL, DIMENSIONS.WING_Z_MIN + 2.2, railMat);
      addBox(31.0, 0.045, 0.055, cx, yL, DIMENSIONS.WING_Z_MAX - 2.2, railMat);
      addBox(0.055, 0.045, 37.0, s * (DIMENSIONS.WING_X_OUTER - 2.2), yL, -7.0, railMat);
      for (let rx = -14; rx <= 14; rx += 3.5) {
        for (const rz of [DIMENSIONS.WING_Z_MIN + 2.2, DIMENSIONS.WING_Z_MAX - 2.2]) {
          // Aim spotlights outward TOWARD the North/South artwork walls!
          spots.push({ x: cx + rx, y: yL - 0.08, z: rz, rotX: rz < 0 ? 0.52 : -0.52, rotZ: 0 });
        }
      }
      // Populate outer West/East 37m track rails aiming outward toward |x| = 53.76 paintings!
      for (let rz = -24.5; rz <= 10.5; rz += 3.5) {
        spots.push({ x: s * (DIMENSIONS.WING_X_OUTER - 2.2), y: yL - 0.08, z: rz, rotX: 0, rotZ: s * 0.52 });
      }
    }
    const stemInst = new THREE.InstancedMesh(stemGeo, railMat, spots.length);
    const canInst = new THREE.InstancedMesh(canGeo, railMat, spots.length);
    const snootInst = new THREE.InstancedMesh(snootGeo, mats.bronze, spots.length);
    const lensInst = new THREE.InstancedMesh(lensGeo, spotLedMat, spots.length);
    lensInst.userData.skipGTAO = true;
    const dummyS = new THREE.Object3D();
    spots.forEach((sp, i) => {
      dummyS.position.set(sp.x, sp.y + 0.03, sp.z);
      dummyS.rotation.set(0, 0, 0);
      dummyS.updateMatrix();
      stemInst.setMatrixAt(i, dummyS.matrix);

      dummyS.position.set(sp.x, sp.y - 0.07, sp.z);
      dummyS.rotation.set(sp.rotX, 0, sp.rotZ);
      dummyS.updateMatrix();
      canInst.setMatrixAt(i, dummyS.matrix);

      const dir = new THREE.Vector3(0, -1, 0).applyEuler(dummyS.rotation);
      dummyS.position.set(sp.x + dir.x * 0.13, sp.y - 0.07 + dir.y * 0.13, sp.z + dir.z * 0.13);
      dummyS.updateMatrix();
      snootInst.setMatrixAt(i, dummyS.matrix);

      dummyS.position.set(sp.x + dir.x * 0.165, sp.y - 0.07 + dir.y * 0.165, sp.z + dir.z * 0.165);
      dummyS.updateMatrix();
      lensInst.setMatrixAt(i, dummyS.matrix);
    });
    group.add(stemInst, canInst, snootInst, lensInst);
  };

  buildWing('helvetia');
  buildWing('oneiric');

  // Sculptural freestanding gallery partition walls + shadow gaps + matte edge-guards & brass crown caps!
  const oneiricEdgeMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1f222a', roughness: 0.64, metalness: 0.22, envMapIntensity: 0.25 }));
  for (const pw of PARTITION_WALLS) {
    const isDark = pw.wing === 'oneiric';
    const mat = isDark ? mats.plasterDark : mats.plasterWarm;
    addBox(pw.w, pw.height, pw.d, pw.x, pw.yBase + pw.height / 2, pw.z, mat, true, true);
    // Crisp recessed base plinth
    addBox(pw.w - 0.04, 0.12, pw.d - 0.04, pw.x, pw.yBase + 0.06, pw.z, isDark ? oneiricEdgeMat : mats.bronzeDark);
    // Top slim brushed-brass crown reveal cap
    addBox(pw.w + 0.03, 0.035, pw.d + 0.03, pw.x, pw.yBase + pw.height + 0.015, pw.z, mats.brass);
    // 4 vertical corner edge-guard strips (velvet matte charcoal-bronze on Oneiric to avoid bright seam glare!)
    const edgeMat = isDark ? oneiricEdgeMat : mats.bronzeDark;
    for (const ex of [-1, 1]) {
      for (const ez of [-1, 1]) {
        addBox(0.04, pw.height, 0.04, pw.x + ex * (pw.w / 2 - 0.01), pw.yBase + pw.height / 2, pw.z + ez * (pw.d / 2 - 0.01), edgeMat);
      }
    }
    addContactShadow(pw.x, pw.yBase, pw.z, pw.w + 1.3, pw.d + 1.3);
  }

  // Architectural Museum Benches (multi-slat smoked-oak on South Plaza; stitched leather/wool cushions + MERGED art catalogs inside!)
  const leatherWarmMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5a4232', roughness: 0.70, metalness: 0.02, envMapIntensity: 0.28 }));
  const woolDarkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#2d323e', roughness: 0.84, metalness: 0.0, envMapIntensity: 0.18 }));
  const catalogCoverMats = [
    trackMat(new THREE.MeshStandardMaterial({ color: '#263442', roughness: 0.56, metalness: 0.04 })),
    trackMat(new THREE.MeshStandardMaterial({ color: '#7a3c2f', roughness: 0.56, metalness: 0.04 })),
    trackMat(new THREE.MeshStandardMaterial({ color: '#cfc4af', roughness: 0.62, metalness: 0.02 })),
  ];
  const paperEdgeMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ebe4d6', roughness: 0.88, metalness: 0.0 }));
  // Helper pushes rotated static boxes into existing merged boxBuckets (+0 extra draw calls!)
  const addRotBox = (w: number, h: number, d: number, x: number, y: number, z: number, rotY: number, mat: THREE.Material) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateY(rotY);
    g.translate(x, y, z);
    const key = `${getMatId(mat)}|0|1|0`;
    let bucket = boxBuckets.get(key);
    if (!bucket) {
      bucket = { mat, geos: [], cast: false, receive: true, skipGTAO: false };
      boxBuckets.set(key, bucket);
    }
    bucket.geos.push(g);
  };
  const addCatalogStack = (cx: number, cy: number, cz: number, rotBase = 0) => {
    for (let i = 0; i < 3; i++) {
      const r = rotBase + (i - 1) * 0.18;
      const bx = cx + (i === 2 ? 0.02 : 0);
      const by = cy + i * 0.036 + 0.018;
      const bz = cz + (i === 1 ? -0.015 : 0);
      addRotBox(0.28 - i * 0.018, 0.026, 0.36 - i * 0.02, bx, by, bz, r, paperEdgeMat);
      addRotBox(0.29 - i * 0.018, 0.006, 0.37 - i * 0.02, bx, by + 0.015, bz, r, catalogCoverMats[i % catalogCoverMats.length]);
      addRotBox(0.29 - i * 0.018, 0.005, 0.37 - i * 0.02, bx, by - 0.015, bz, r, catalogCoverMats[i % catalogCoverMats.length]);
    }
  };

  for (const b of BENCHES) {
    if (b.z > 30) {
      // Multi-slat smoked-oak outdoor architectural bench with chamfered legs & backrest rail
      for (let sl = -1; sl <= 1; sl++) {
        addBox(b.w, 0.075, 0.22, b.x, b.y + 0.48, b.z + sl * 0.25, mats.oakBench, true, true);
      }
      addBox(b.w, 0.085, 0.09, b.x, b.y + 0.80, b.z + 0.34, mats.oakBench, true, true);
      for (const lx of [-b.w * 0.34, b.w * 0.34]) {
        addBox(0.11, 0.44, b.d * 0.88, b.x + lx, b.y + 0.22, b.z, mats.bronzeDark, true, true);
        addBox(0.055, 0.36, 0.06, b.x + lx, b.y + 0.64, b.z + 0.34, mats.bronzeDark, true, true);
      }
      addContactShadow(b.x, b.y, b.z, b.w + 1.0, b.d + 1.0);
    } else {
      const topMat = b.style === 'oak' ? mats.oakBench : b.style === 'basalt' ? mats.basaltWall : mats.travertineDark;
      addBox(b.w, 0.14, b.d, b.x, b.y + 0.46, b.z, topMat, true, true);
      const isInterior = b.z > -38;
      if (isInterior) {
        const cushMat = b.style === 'basalt' ? woolDarkMat : leatherWarmMat;
        const cw = b.w > b.d ? b.w - 0.14 : b.w - 0.08;
        const cd = b.d > b.w ? b.d - 0.14 : b.d - 0.08;
        addBox(cw, 0.075, cd, b.x, b.y + 0.565, b.z, cushMat, true, true);
        // Subtle brass perimeter piping trim
        addBox(cw + 0.015, 0.012, cd + 0.015, b.x, b.y + 0.532, b.z, mats.brass);
        // Subtle tufted seam bars dividing cushion into 3 stitched segments
        for (const s of [-0.28, 0.28]) {
          if (b.w > b.d) {
            addBox(0.018, 0.016, cd - 0.04, b.x + b.w * s, b.y + 0.60, b.z, mats.bronzeDark);
          } else {
            addBox(cw - 0.04, 0.016, 0.018, b.x, b.y + 0.60, b.z + b.d * s, mats.bronzeDark);
          }
        }
        // Stack of hardcover exhibition catalogs on 4 signature gallery benches
        if ((Math.abs(b.x) === 7.9 && b.z === 5.6) || (Math.abs(b.x) === 24.5 && b.z === -6.0 && b.y === 0)) {
          addCatalogStack(b.x + (b.w > b.d ? -b.w * 0.3 : 0), b.y + 0.605, b.z + (b.d > b.w ? b.d * 0.28 : 0), b.x * 0.15);
        }
      }
      const legOffset = (b.w > b.d ? b.w : b.d) * 0.34;
      if (b.w > b.d) {
        addBox(0.11, 0.40, b.d * 0.78, b.x - legOffset, b.y + 0.2, b.z, mats.bronzeDark, true, true);
        addBox(0.11, 0.40, b.d * 0.78, b.x + legOffset, b.y + 0.2, b.z, mats.bronzeDark, true, true);
      } else {
        addBox(b.w * 0.78, 0.40, 0.11, b.x, b.y + 0.2, b.z - legOffset, mats.bronzeDark, true, true);
        addBox(b.w * 0.78, 0.40, 0.11, b.x, b.y + 0.2, b.z + legOffset, mats.bronzeDark, true, true);
      }
      addContactShadow(b.x, b.y, b.z, b.w + 1.0, b.d + 1.0);
    }
  }

  // Engraved Typographic Salon Signage (transparent decal painted directly onto plaster cleanly above frames!)
  for (const cat of CATEGORIES) {
    const isDark = cat.wing === 'oneiric';
    const kicker = `${isDark ? 'Oneiric' : 'Helvetia'} · ${cat.floor === 0 ? 'Erdgeschoss' : 'Mezzanin'} · Saal ${String(cat.id + 1).padStart(2, '0')}`;
    const tex = makeEngravedSignTexture(kicker, cat.name, cat.accent, isDark);
    disposables.push(tex);
    const signMat = trackMat(new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    const sign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.8, 0.71)), signMat);
    const [nx, , nz] = cat.labelNormal;
    sign.position.set(cat.labelPos[0] + nx * 0.006, cat.labelPos[1], cat.labelPos[2] + nz * 0.006);
    sign.rotation.y = Math.atan2(nx, nz);
    sign.userData.skipGTAO = true;
    sign.userData.skipReflector = true;
    group.add(sign);

    // Subtle colored architectural accent bar for Oneiric nocturnal salons
    if (isDark) {
      const aMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: cat.accent,
          emissive: cat.accent,
          emissiveIntensity: 1.05,
          roughness: 0.35,
        }),
      );
      oneiricAccentMaterials.push(aMat);
      const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 0.022, 0.02)), aMat);
      const inset = -1.9 + 0.067 + 0.45; // flush with the lettering
      bar.position.set(cat.labelPos[0] + nx * 0.011 + nz * inset, cat.labelPos[1] - 0.36, cat.labelPos[2] + nz * 0.011 - nx * inset);
      bar.rotation.y = sign.rotation.y;
      bar.userData.skipReflector = true;
      group.add(bar);
    }
  }

  // Interactive Helvetia Courtyard Glass Door (z = 1.0, x in [-37.2, -34.8]) with 4-sided frame
  const courtyardDoorPivot = new THREE.Group();
  courtyardDoorPivot.position.set(-37.16, 0, 1.0);
  const ctDoorPane = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.32, 3.52, 0.05)), mats.glassLowIron);
  ctDoorPane.position.set(1.16, 1.76, 0);
  ctDoorPane.userData.skipGTAO = true;
  const ctDoorFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.10, 3.56, 0.12)), mats.bronzeDark);
  ctDoorFrame.position.set(2.3, 1.78, 0);
  const ctHinge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 3.56, 0.12)), mats.bronzeDark);
  ctHinge.position.set(0.04, 1.78, 0);
  const ctTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.17, 0.09, 0.12)), mats.bronzeDark);
  ctTop.position.set(1.165, 3.515, 0);
  const ctBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.17, 0.12, 0.12)), mats.bronzeDark);
  ctBot.position.set(1.165, 0.06, 0);
  const ctHandle = new THREE.Mesh(pullGeo, mats.brass);
  ctHandle.position.set(2.26, 1.25, 0);
  const ctHit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.34, 3.56, 0.28)), trackMat(new THREE.MeshBasicMaterial({ visible: false })));
  ctHit.position.set(1.17, 1.78, 0);
  ctHit.userData.skipGTAO = true;
  ctHit.userData.skipReflector = true;
  courtyardDoorPivot.add(ctDoorPane, ctDoorFrame, ctHinge, ctTop, ctBot, ctHandle, ctHit);
  group.add(courtyardDoorPivot);
  let courtyardOpen = true;
  let courtyardAngle = 1.18;
  courtyardDoorPivot.rotation.y = courtyardAngle;

  // The hall: a ring round the pool that opens into the apse, up to the lake window
  const hallShape = new THREE.Shape();
  const hallR = DIMENSIONS.ROTUNDA_OUTER_R - 0.2, apseX = 15.0;
  const from = Math.asin(apseX / hallR); // measured from north
  for (let i = 0; i <= 64; i++) {
    const a = from + (i / 64) * (2 * Math.PI - 2 * from);
    hallShape[i ? 'lineTo' : 'moveTo'](Math.sin(a) * hallR, Math.cos(a) * hallR); // shape y is world -z
  }
  hallShape.lineTo(-apseX, 36.85);
  hallShape.lineTo(apseX, 36.85);
  hallShape.closePath();
  hallShape.holes.push(new THREE.Path().absarc(0, 0, DIMENSIONS.ROTUNDA_POOL_CURB_R + 0.164, 0, Math.PI * 2, true));
  const rotFloorRefl = createPolishedFloor({
    geometry: new THREE.ShapeGeometry(hallShape, 48), height: 0.01, position: [0, 0], roughness: 0.075, strength: 1.25,
    room: { min: [-16.8, 0, -36.8], max: [16.8, 19.8, 16.8], eye: [0, 2.4, -7.5] },
  });
  group.add(rotFloorRefl.mesh);
  floorReflectors.push(rotFloorRefl);

  const oneiricShape = new THREE.Shape();
  oneiricShape.moveTo(-17.72, -20.72);
  oneiricShape.lineTo(17.72, -20.72);
  oneiricShape.lineTo(17.72, 20.72);
  oneiricShape.lineTo(-17.72, 20.72);
  oneiricShape.closePath();
  // Plane sits at (36, 0.010, -7); rotateX(-PI/2) maps shape (x, y) -> (x, 0, -y),
  // so hole centered at world (36, -6) is shape (0, -1)!
  const hole = new THREE.Path();
  hole.moveTo(-6.2, -1 - 7.2);
  hole.lineTo(6.2, -1 - 7.2);
  hole.lineTo(6.2, -1 + 7.2);
  hole.lineTo(-6.2, -1 + 7.2);
  hole.closePath();
  oneiricShape.holes.push(hole);
  const oneiricFloorRefl = createPolishedFloor({
    geometry: new THREE.ShapeGeometry(oneiricShape), height: 0.01, position: [36, -7], roughness: 0.022, strength: 2.1, slab: [2, 24 / 14],
    room: { min: [18.3, 0, -27.7], max: [53.7, 5.3, 13.7], eye: [31, 1.7, 2.6] },
  });
  group.add(oneiricFloorRefl.mesh);
  floorReflectors.push(oneiricFloorRefl);
  // Upper floors and the oiled oak of the west wing: a soft sheen, from a picture of the room
  const top = DIMENSIONS.MEZZ_Y;
  const sheen = (x: number, y: number, oak: boolean) => {
    const f = createPolishedFloor({
      geometry: new THREE.ShapeGeometry(oneiricShape), height: y + 0.01, position: [x, -7], live: false,
      roughness: oak ? 0.085 : 0.022, strength: oak ? 1.1 : 2.1, slab: oak ? undefined : [2, 24 / 14],
      room: { min: [x - 17.7, y, -27.7], max: [x + 17.7, y ? 11.5 : 5.3, 13.7], eye: [x - Math.sign(x) * 5, y + 1.7, 3.6] },
    });
    group.add(f.mesh);
    floorReflectors.push(f);
    return f;
  };
  const oakSheen = sheen(-36, 0, true), oakSheenUp = sheen(-36, top, true), basaltSheenUp = sheen(36, top, false);

  // Boards, air outlets and hatches on the otherwise blank ceilings
  const ceilings = [-36, 36].map((x) => createCeilingDetail({
    shape: new THREE.ShapeGeometry(oneiricShape), height: DIMENSIONS.WING_GF_CEILING - 0.004, position: [x, -7], half: [17.75, 20.75], hole: [0, 1, 6, 7], ink: x < 0 ? 0.3 : 0.45,
  }));
  ceilings.push(createCeilingDetail({ shape: new THREE.PlaneGeometry(17, 9), height: DIMENSIONS.ENTRY_HEIGHT - 0.004, position: [0, 20.5], half: [8.5, 4.5], board: [1.8, 0.9] }));
  for (const c of ceilings) { trackGeo(c.geometry); trackMat(c.material as THREE.ShaderMaterial); group.add(c); }

  // Glass that answers: the lake front from the terrace and, at night, from the hall; the planted court
  const flat = (w: number, h: number, x: number, y: number, z: number, turn: number) =>
    new THREE.PlaneGeometry(w, h).rotateY(turn).translate(x, y, z);
  const sheet = (parts: THREE.BufferGeometry[]) => {
    const g = trackGeo(mergeGeometries(parts)!);
    parts.forEach((q) => q.dispose());
    return g;
  };
  const terraceView = createRoomPicture({ room: new THREE.Box3(new THREE.Vector3(-400, -1.6, -500), new THREE.Vector3(400, 300, DIMENSIONS.APSE_Z_MIN - 0.4)), eye: new THREE.Vector3(0, 2.6, DIMENSIONS.APSE_Z_MIN - 7), outdoors: true });
  disposables.push(terraceView);
  const lakeFront = (z: number, turn: number) => sheet([
    flat(7, 13, -6.7, 6.6, z, turn), flat(7, 13, 6.7, 6.6, z, turn), flat(6.4, 8.6, 0, 8.7, z, turn),
  ]);
  const glassOutside = createGlassSheen({ panes: lakeFront(DIMENSIONS.APSE_Z_MIN - 0.03, Math.PI), probe: terraceView, pane: [3.4, 4.33] });
  terraceView.attach(glassOutside);
  const glassInside = createGlassSheen({ panes: lakeFront(DIMENSIONS.APSE_Z_MIN + 0.03, 0), probe: rotFloorRefl.picture, pane: [3.4, 4.33] });
  for (const leaf of [ndPaneL, ndPaneR]) {
    for (const [skin, side] of [[glassInside, 1], [glassOutside, -1]] as const) {
      const m = new THREE.Mesh(leaf.geometry, skin.material);
      m.rotation.y = side > 0 ? 0 : Math.PI;
      m.position.z = side * 0.01;
      Object.assign(m.userData, skin.userData);
      leaf.add(m);
    }
  }
  const court = (y0: number, y1: number, mesh: PolishedFloor) => {
    const h = y1 - y0, y = (y0 + y1) / 2, o = 0.035;
    return createGlassSheen({
      panes: sheet([
        flat(12, h, -36, y, -13 - o, Math.PI), flat(4.8, h, -39.6, y, 1 + o, 0), flat(4.8, h, -32.4, y, 1 + o, 0),
        ...(y0 < 1 ? [flat(2.4, h - 3.6, -36, y + 1.8, 1 + o, 0)] : [flat(2.4, h, -36, y, 1 + o, 0)]),
        flat(14, h, -42 - o, y, -6, -Math.PI / 2), flat(14, h, -30 + o, y, -6, Math.PI / 2),
      ]),
      probe: mesh.picture, pane: [3, 3.6],
    });
  };
  const courtGlass = court(0.1, 5.25, oakSheen), courtGlassUp = court(5.65, 11.2, oakSheenUp);
  for (const side of [1, -1]) {
    const m = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.26, 3.48)), courtGlass.material);
    m.position.set(1.16, 1.76, side * 0.032);
    if (side < 0) m.rotation.y = Math.PI;
    Object.assign(m.userData, courtGlass.userData);
    ctDoorPane.add(m);
  }
  for (const g of [glassOutside, glassInside, courtGlass, courtGlassUp]) { trackMat(g.material as THREE.ShaderMaterial); group.add(g); }

  // Side Sanctuaries: WC-Monument "Thronsaal" & Secret VIP Vault "Schatzkammer" (skipReflector + skipLakeReflector!)
  const sanctuary = createSanctuaryAndVault(mats);
  sanctuary.group.traverse((o) => {
    if (o !== sanctuary.group) {
      o.userData.skipReflector = true;
      o.userData.skipLakeReflector = true;
    }
  });
  group.add(sanctuary.group);

  // =========================================================================================
  // EDITION IX — Fondation Beyeler × Therme Vals Lived-In Interior (MERGED / 120+ FPS!)
  // =========================================================================================
  let onArchSfx: ((k: SoundEffectKind) => void) | null = null;
  let onToggleLights: ((zone: 'rotunda' | 'helvetia' | 'oneiric') => boolean) | null = null;
  let onOpenCatalog: ((id: string) => void) | null = null;
  const helvetiaPropsGroup = new THREE.Group();
  const oneiricPropsGroup = new THREE.Group();
  group.add(helvetiaPropsGroup, oneiricPropsGroup);

  const makePanelTex = (kicker: string, title: string, lines: string[], dark = false) => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 640;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = dark ? '#181c24' : '#f1ebe0';
    ctx.fillRect(0, 0, 512, 640);
    ctx.strokeStyle = '#c4a46a'; ctx.lineWidth = 5;
    ctx.strokeRect(18, 18, 476, 604);
    ctx.fillStyle = '#c4a46a'; ctx.font = '600 18px Inter, Arial, sans-serif';
    ctx.fillText(kicker.toUpperCase(), 44, 74);
    ctx.fillStyle = dark ? '#f4eee2' : '#1b1e20'; ctx.font = '600 44px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(title, 44, 134, 420);
    ctx.fillStyle = '#c4a46a'; ctx.fillRect(44, 158, 72, 3);
    ctx.fillStyle = dark ? '#c4cbd4' : '#3e3a34'; ctx.font = '400 22px Inter, Arial, sans-serif';
    lines.forEach((ln, i) => ctx.fillText(ln, 44, 218 + i * 38, 420));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    disposables.push(tex);
    return tex;
  };

  // 1. Monumental Reception / Concierge Desk (East Entry Alcove x=5.35, z=18.2 on flush stone plinth — clear of carpet & WC corridor!)
  const recX = 5.35;
  const recZ = 18.2;
  addBox(2.96, 0.024, 1.24, recX, 0.012, recZ, mats.travertineSmooth, false, true);
  addBox(2.5, 1.02, 0.80, recX, 0.52, recZ, mats.valserMonolith, true, true);
  for (let i = -9; i <= 9; i++) {
    addBox(0.065, 0.88, 0.04, recX + i * 0.125, 0.51, recZ + 0.415, mats.oakBench, false, true);
  }
  addBox(2.62, 0.06, 0.90, recX, 1.06, recZ, mats.travertineSmooth, true, true);
  addBox(2.42, 0.04, 0.72, recX, 0.032, recZ, warmCoveMat);
  addContactShadow(recX, 0, recZ, 3.3, 1.5);
  // Sleek welcome monitor on desk
  const monCan = document.createElement('canvas');
  monCan.width = 256; monCan.height = 160;
  const mctx = monCan.getContext('2d')!;
  mctx.fillStyle = '#141820'; mctx.fillRect(0, 0, 256, 160);
  mctx.strokeStyle = '#c4a46a'; mctx.lineWidth = 3; mctx.strokeRect(8, 8, 240, 144);
  mctx.fillStyle = '#c4a46a'; mctx.font = '600 14px Inter, sans-serif'; mctx.fillText('WILLKOMMEN', 24, 42);
  mctx.fillStyle = '#f2e8d4'; mctx.font = '600 22px Georgia, serif'; mctx.fillText('Kunsthalle', 24, 78);
  mctx.fillStyle = '#b4b8bf'; mctx.font = '13px Inter, sans-serif';
  mctx.fillText('Geöffnet 10:00 – 20:00', 24, 112);
  mctx.fillText('20 Säle · 200 Werke', 24, 132);
  const monTex = new THREE.CanvasTexture(monCan);
  monTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(monTex);
  addBox(0.05, 0.14, 0.04, recX + 0.73, 1.16, recZ - 0.13, mats.bronzeDark);
  addBox(0.2, 0.014, 0.14, recX + 0.73, 1.097, recZ - 0.13, mats.bronzeDark);
  const monScreen = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.28, 0.025)), trackMat(new THREE.MeshStandardMaterial({ map: monTex, emissive: '#e8d9be', emissiveMap: monTex, emissiveIntensity: 0.42, roughness: 0.25 })));
  monScreen.position.set(recX + 0.72, 1.33, recZ - 0.10);
  monScreen.rotation.y = -0.35;
  monScreen.userData.skipReflector = true;
  group.add(monScreen);
  addCatalogStack(recX - 0.85, 1.09, recZ + 0.04, 0.2);

  // Interactive Concierge Brass Desk Bell (skipReflector!)
  const bellBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.082, 0.022, 20)), mats.bronzeDark);
  bellBase.position.set(recX - 0.18, 1.10, recZ + 0.16);
  const bellDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55)), mats.brass);
  bellDome.position.set(recX - 0.18, 1.11, recZ + 0.16);
  const bellPlunger = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.032, 12)), mats.brass);
  bellPlunger.position.set(recX - 0.18, 1.185, recZ + 0.16);
  bellBase.userData.skipReflector = bellDome.userData.skipReflector = bellPlunger.userData.skipReflector = true;
  group.add(bellBase, bellDome, bellPlunger);
  let bellPress = 0;

  // Interactive Brass Architect Desk Lamp (soft emissive glow decal replaces heavy dynamic PointLight!)
  const deskLampBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.09, 0.10, 0.026, 20)), mats.brass);
  deskLampBase.position.set(recX + 0.22, 1.10, recZ + 0.08);
  const deskLampStem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.42, 10)), mats.brass);
  deskLampStem.position.set(recX + 0.24, 1.31, recZ + 0.06);
  deskLampStem.rotation.z = 0.16;
  const deskLampShadeMat = trackMat(new THREE.MeshStandardMaterial({ color: '#b89452', roughness: 0.3, metalness: 0.85, side: THREE.DoubleSide }));
  const deskLampShade = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.14, 0.14, 20, 1, true)), deskLampShadeMat);
  deskLampShade.position.set(recX + 0.16, 1.47, recZ + 0.08);
  const deskLampBulbMat = trackMat(new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffc970', emissiveIntensity: 1.55, roughness: 0.2 }));
  const deskLampBulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.036, 12, 10)), deskLampBulbMat);
  deskLampBulb.position.set(recX + 0.16, 1.42, recZ + 0.08);
  const lampPoolCan = document.createElement('canvas');
  lampPoolCan.width = lampPoolCan.height = 128;
  const lpCtx = lampPoolCan.getContext('2d')!;
  const lpg = lpCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  lpg.addColorStop(0.0, 'rgba(255,214,136,0.48)');
  lpg.addColorStop(0.55, 'rgba(255,196,108,0.16)');
  lpg.addColorStop(1.0, 'rgba(255,180,80,0.0)');
  lpCtx.fillStyle = lpg; lpCtx.fillRect(0, 0, 128, 128);
  const lampPoolTex = new THREE.CanvasTexture(lampPoolCan);
  disposables.push(lampPoolTex);
  const deskLampPoolMat = trackMat(new THREE.MeshBasicMaterial({ map: lampPoolTex, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  const deskLampPool = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.76, 0.64).rotateX(-Math.PI / 2)), deskLampPoolMat);
  deskLampPool.position.set(recX + 0.16, 1.093, recZ + 0.08);
  deskLampPool.userData.skipGTAO = true;
  deskLampBase.userData.skipReflector = deskLampStem.userData.skipReflector = deskLampShade.userData.skipReflector = deskLampBulb.userData.skipReflector = deskLampPool.userData.skipReflector = true;
  let deskLampOn = true;
  group.add(deskLampBase, deskLampStem, deskLampShade, deskLampBulb, deskLampPool);

  // West Entry Alcove: Exhibition Overview Stele with Deep Recessed Brochure Pockets + Museum Bookshop Shelf!
  const steleTex = makePanelTex('Kunsthalle Trapanotto', 'Ausstellung 2026', [
    'Westflügel · Sammlung Helvetia',
    '100 Werke · Lichthof · 2 Ebenen',
    '',
    'Ostflügel · Sammlung Oneiric',
    '100 Werke · Nachtgewölbe · Spiegel',
    '',
    'Nord-Belvedere · Alpensee & Steg',
    'Süd-Vorplatz · Brunnen & Park',
    '',
    'Täglich geöffnet 10:00 — 20:00',
  ], true);
  const steleSteelMat = trackMat(new THREE.MeshStandardMaterial({ color: '#242830', roughness: 0.42, metalness: 0.65, envMapIntensity: 0.72 }));
  addBox(0.96, 0.08, 0.42, -3.75, 0.04, 18.6, mats.valserMonolith, true, true);
  addBox(0.86, 1.92, 0.14, -3.75, 1.04, 18.6, steleSteelMat, true, true);
  const steleFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.76, 0.96)), trackMat(printed(new THREE.MeshStandardMaterial({ map: steleTex, roughness: 0.62, metalness: 0 }))));
  steleFace.position.set(-3.75, 1.38, 18.675);
  steleFace.userData.skipReflector = true;
  group.add(steleFace);
  // Deep recessed brochure pockets with angled 3D leaflet stacks
  for (let pi = -1; pi <= 1; pi++) {
    const px = -3.75 + pi * 0.24;
    addBox(0.21, 0.26, 0.025, px, 0.62, 18.676, mats.valserMonolith); // dark recessed backplate
    addBox(0.22, 0.022, 0.075, px, 0.50, 18.705, mats.brass); // bottom tray lip
    addBox(0.22, 0.13, 0.012, px, 0.56, 18.74, mats.brass); // front rail bar
    addRotBox(0.16, 0.22, 0.024, px, 0.63, 18.71, 0.0, catalogCoverMats[(pi + 1) % 3]);
    addRotBox(0.15, 0.20, 0.012, px, 0.64, 18.695, 0.0, paperEdgeMat);
  }
  addContactShadow(-3.75, 0, 18.6, 1.6, 1.1);

  // Refined Museum Bookshop & Monograph Display Shelf (West Entry wall x=-6.25, z=16.95 — >1.3m clear of Stele!)
  const bsX = -6.25;
  const bsZ = 17.07;
  addBox(1.86, 1.65, 0.05, bsX, 0.825, bsZ - 0.145, mats.valserMonolith, true, true);
  for (const sx of [-0.91, 0.91]) addBox(0.04, 1.65, 0.34, bsX + sx, 0.825, bsZ, mats.valserMonolith, true, true);
  addBox(1.78, 0.46, 0.32, bsX, 0.23, bsZ, mats.valserMonolith, true, true);
  addBox(1.90, 0.036, 0.38, bsX, 1.67, bsZ, mats.brass);
  for (const sy of [0.48, 0.96, 1.40]) {
    addBox(1.78, 0.028, 0.29, bsX, sy, bsZ + 0.025, mats.oakBench);
    if (sy > 0.5) addBox(1.74, 0.008, 0.012, bsX, sy - 0.018, bsZ + 0.15, warmCoveMat);
  }
  addCatalogStack(bsX + 0.52, 1.69, bsZ + 0.02, -0.15);
  const bookshopHit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 1.75, 0.55)), trackMat(new THREE.MeshBasicMaterial({ visible: false })));
  bookshopHit.position.set(bsX, 0.88, bsZ + 0.05);
  bookshopHit.userData.skipGTAO = true; bookshopHit.userData.skipReflector = true;
  group.add(bookshopHit);

  // 2. Hanging Linen Exhibition Banners in North Apse (clean single symmetrical front pair — zero overlapping rear text!)
  const makeBannerTex = (top: string, main: string, bg: string, ink: string) => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 896;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 256, 896);
    ctx.strokeStyle = '#c4a46a'; ctx.lineWidth = 6; ctx.strokeRect(14, 14, 228, 868);
    ctx.fillStyle = '#c4a46a'; ctx.font = '600 18px Inter, Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(top.toUpperCase(), 128, 76);
    ctx.save(); ctx.translate(128, 465); ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = ink; ctx.font = '600 54px "Cormorant Garamond", Georgia, serif';
    ctx.textAlign = 'center'; ctx.fillText(main, 0, 18);
    ctx.restore();
    ctx.fillStyle = '#c4a46a'; ctx.beginPath(); ctx.arc(128, 822, 10, 0, Math.PI * 2); ctx.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    disposables.push(t);
    return t;
  };
  const bannerSpecs: Array<[number, number, string, string, string, string]> = [
    [-6.8, -21.0, 'Edition IX', 'HELVETIA', '#282d33', '#f2e8d4'],
    [6.8, -21.0, 'Edition IX', 'ONEIRIC', '#1b202a', '#f0d8a8'],
  ];
  const bannerMeshes: THREE.Mesh[] = [];
  const bannerRodGeos: THREE.BufferGeometry[] = [];
  const bannerCableGeos: THREE.BufferGeometry[] = [];
  for (const [bx, bz, top, main, bg, ink] of bannerSpecs) {
    const bt = makeBannerTex(top, main, bg, ink);
    const bm = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(0.92, 3.4)),
      trackMat(new THREE.MeshStandardMaterial({ map: bt, roughness: 0.88, metalness: 0.02 })),
    );
    bm.position.set(bx, 7.9, bz);
    bm.castShadow = false;
    bm.userData.skipReflector = true;
    bannerMeshes.push(bm);
    group.add(bm);
    const back = new THREE.Mesh(bm.geometry, bm.material); // printed on both sides
    back.rotation.y = Math.PI;
    back.position.z = -0.004;
    back.userData.skipReflector = true;
    bm.add(back);
    const rTop = new THREE.CylinderGeometry(0.022, 0.022, 1.06, 10).rotateZ(Math.PI / 2); rTop.translate(bx, 9.6, bz); bannerRodGeos.push(rTop);
    const rBot = new THREE.CylinderGeometry(0.022, 0.022, 1.06, 10).rotateZ(Math.PI / 2); rBot.translate(bx, 6.2, bz); bannerRodGeos.push(rBot);
    const cL = new THREE.CylinderGeometry(0.006, 0.006, 4.1, 6); cL.translate(bx - 0.42, 11.65, bz); bannerCableGeos.push(cL);
    const cR = new THREE.CylinderGeometry(0.006, 0.006, 4.1, 6); cR.translate(bx + 0.42, 11.65, bz); bannerCableGeos.push(cR);
  }
  const mBannerRods = mergeGeometries(bannerRodGeos, false); bannerRodGeos.forEach((g) => g.dispose());
  if (mBannerRods) { trackGeo(mBannerRods); const m = new THREE.Mesh(mBannerRods, mats.brass); m.userData.skipReflector = true; group.add(m); }
  const mBannerCables = mergeGeometries(bannerCableGeos, false); bannerCableGeos.forEach((g) => g.dispose());
  if (mBannerCables) { trackGeo(mBannerCables); const m = new THREE.Mesh(mBannerCables, mats.bronzeDark); m.userData.skipReflector = true; group.add(m); }

  // 3. Weighted Brass Museum Stanchions & Braided Catenary Barrier Ropes (MERGED into just 2 draw calls!)
  const stBrassGeos: THREE.BufferGeometry[] = [];
  const stRopeGeos: THREE.BufferGeometry[] = [];
  const addStanchionPair = (x1: number, z1: number, x2: number, z2: number) => {
    for (const [sx, sz] of [[x1, z1], [x2, z2]]) {
      const b = new THREE.CylinderGeometry(0.14, 0.16, 0.04, 14); b.translate(sx, 0.02, sz); stBrassGeos.push(b);
      const p = new THREE.CylinderGeometry(0.018, 0.020, 0.82, 8); p.translate(sx, 0.44, sz); stBrassGeos.push(p);
      const k = new THREE.SphereGeometry(0.032, 10, 8); k.translate(sx, 0.86, sz); stBrassGeos.push(k);
    }
    const ropeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x1, 0.78, z1),
      new THREE.Vector3((x1 + x2) * 0.5, 0.62, (z1 + z2) * 0.5),
      new THREE.Vector3(x2, 0.78, z2),
    ]);
    stRopeGeos.push(new THREE.TubeGeometry(ropeCurve, 12, 0.018, 6, false));
  };
  addStanchionPair(-1.45, -27.4, 1.45, -27.4);
  for (const [bx, bz, dx, dz] of [
    [-8.6, -24.0, 0.65, 0.65], [8.6, -24.0, -0.65, 0.65],
    [-10.4, 9.5, 0.65, -0.65], [10.4, 9.5, -0.65, -0.65],
  ]) {
    addStanchionPair(bx + dx - 0.35, bz + dz, bx + dx + 0.35, bz + dz);
  }
  const mStBrass = mergeGeometries(stBrassGeos, false); stBrassGeos.forEach((g) => g.dispose());
  let stanchionBrassMesh: THREE.Mesh | null = null;
  let stanchionRopeMesh: THREE.Mesh | null = null;
  if (mStBrass) { trackGeo(mStBrass); const m = new THREE.Mesh(mStBrass, mats.brass); m.userData.skipReflector = true; stanchionBrassMesh = m; group.add(m); }
  const mStRopes = mergeGeometries(stRopeGeos, false); stRopeGeos.forEach((g) => g.dispose());
  if (mStRopes) { trackGeo(mStRopes); const m = new THREE.Mesh(mStRopes, woolDarkMat); m.userData.skipReflector = true; stanchionRopeMesh = m; group.add(m); }

  // 4. Museum Viewing Lounges (grouped by wing for clean visibility culling!)
  const loungeTableTopMat = trackMat(new THREE.MeshPhysicalMaterial({ color: '#1b2028', roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.78, envMapIntensity: 1.0 }));
  for (const [tx, tz, targetGrp] of [[-27.2, -6.0, helvetiaPropsGroup], [27.2, -6.0, oneiricPropsGroup]] as Array<[number, number, THREE.Group]>) {
    const tBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.48, 0.03, 24)), mats.brass);
    tBase.position.set(tx, 0.015, tz);
    const tLeg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 0.36, 16)), mats.bronzeDark);
    tLeg.position.set(tx, 0.20, tz);
    const tTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.62, 0.62, 0.024, 32)), loungeTableTopMat);
    tTop.position.set(tx, 0.39, tz);
    const tRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.62, 0.014, 8, 36).rotateX(Math.PI / 2)), mats.brass);
    tRim.position.set(tx, 0.39, tz);
    tBase.userData.skipReflector = tLeg.userData.skipReflector = tTop.userData.skipReflector = tRim.userData.skipReflector = true;
    targetGrp.add(tBase, tLeg, tTop, tRim);
    addCatalogStack(tx + 0.14, 0.405, tz - 0.06, 0.4);
    addContactShadow(tx, 0, tz, 2.3, 2.3, 1);
    addContactShadow(tx, 0.001, tz, 1.2, 1.2, 1);
  }

  // 5. Recessed Ceiling Track Downlights, Brass Sprinkler Rosettes & Flush Brass Floor Data Boxes (instanced + skipReflector!)
  const dlPositions: Array<[number, number, number]> = [];
  for (const ex of [-5.2, -1.8, 1.8, 5.2]) {
    for (const ez of [18.2, 22.8]) dlPositions.push([ex, DIMENSIONS.ENTRY_HEIGHT - 0.02, ez]);
  }
  for (const side of [-1, 1]) {
    for (const gx of [23.5, 36.0, 48.5]) {
      for (const gz of [-22.5, 7.5]) dlPositions.push([side * gx, DIMENSIONS.WING_GF_CEILING - 0.02, gz]);
    }
  }
  const dlBaffleInst = new THREE.InstancedMesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 14)), mats.bronzeDark, dlPositions.length);
  const sprInst = new THREE.InstancedMesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.02, 10)), mats.brass, dlPositions.length);
  dlPositions.forEach(([x, y, z], i) => {
    cDummy.position.set(x, y, z); cDummy.rotation.set(0, 0, 0); cDummy.scale.setScalar(1); cDummy.updateMatrix();
    dlBaffleInst.setMatrixAt(i, cDummy.matrix);
    cDummy.position.set(x + 0.85, y, z + 0.35); cDummy.updateMatrix();
    sprInst.setMatrixAt(i, cDummy.matrix);
  });
  dlBaffleInst.instanceMatrix.needsUpdate = true;
  sprInst.instanceMatrix.needsUpdate = true;
  dlBaffleInst.userData.skipReflector = true;
  sprInst.userData.skipReflector = true;
  group.add(dlBaffleInst, sprInst);

  const floorBoxPts: Array<[number, number]> = [
    [-8.4, 10.6], [8.4, 10.6], [-8.4, -10.6], [8.4, -10.6],
    [-6.2, -29.8], [6.2, -29.8],
  ];
  const fBoxInst = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(0.22, 0.008, 0.22)), mats.brass, floorBoxPts.length);
  fBoxInst.userData.skipReflector = true;
  floorBoxPts.forEach(([fx, fz], i) => {
    cDummy.position.set(fx, 0.011, fz); cDummy.rotation.set(0, 0, 0); cDummy.scale.setScalar(1); cDummy.updateMatrix();
    fBoxInst.setMatrixAt(i, cDummy.matrix);
  });
  fBoxInst.instanceMatrix.needsUpdate = true;
  group.add(fBoxInst);

  // 6. Wall-Mounted Curator Intro Panels flanking West (Helvetia) & East (Oneiric) Portals
  for (const [px, rotY, dark, title, sub] of [
    [-16.3, Math.PI * 0.5, false, 'Sammlung Helvetia', ['100 Werke in 10 Sälen', 'Tageslicht · Jura-Kalkstein', 'Botanischer Lichthof', 'EG & Mezzanin']],
    [16.3, -Math.PI * 0.5, true, 'Sammlung Oneiric', ['100 Werke in 10 Sälen', 'Nachtgewölbe · Valser Quarzit', 'Spiegelbecken & Pendeluhr', 'EG & Mezzanin']],
  ] as Array<[number, number, boolean, string, string[]]>) {
    const pTex = makePanelTex('Flügel-Einführung', title, sub, dark);
    const pm = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.86, 1.08)), trackMat(printed(new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.6, metalness: 0 }))));
    pm.position.set(px, 1.65, 5.2);
    pm.rotation.y = rotY;
    pm.userData.skipReflector = true;
    group.add(pm);
  }

  // 7. Three Interactive Swiss Brushed-Brass Wall Light Switch Plates (skipReflector!)
  const makeSwitchPlate = (id: string, title: string, zone: 'rotunda' | 'helvetia' | 'oneiric', x: number, y: number, z: number, rotY: number) => {
    const sg = new THREE.Group();
    sg.position.set(x, y, z);
    sg.rotation.y = rotY;
    const plate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.22, 0.02)), mats.brass);
    const lever = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.068, 0.036)), mats.bronzeDark);
    lever.position.z = 0.016;
    lever.rotation.x = -0.25;
    plate.userData.skipReflector = lever.userData.skipReflector = true;
    sg.add(plate, lever);
    group.add(sg);
    let onState = true;
    const hit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.42, 0.20)), trackMat(new THREE.MeshBasicMaterial({ visible: false })));
    hit.userData.skipReflector = true;
    sg.add(hit);
    return {
      id,
      mesh: hit,
      title,
      getLabel: () => (onState ? 'Saallicht dimmen' : 'Saallicht einschalten'),
      maxDist: 4.5,
      onInteract: () => {
        onState = onToggleLights ? onToggleLights(zone) : !onState;
        lever.rotation.x = onState ? -0.25 : 0.25;
        onArchSfx?.('switch');
      },
    };
  };
  const lightSwitches = [
    makeSwitchPlate('light-switch-rotunda', 'Lichtschalter Rotunda', 'rotunda', 6.3, 1.38, 17.55, 0),
    makeSwitchPlate('light-switch-helvetia', 'Lichtschalter Helvetia', 'helvetia', -17.6, 1.38, 4.9, Math.PI * 0.5),
    makeSwitchPlate('light-switch-oneiric', 'Lichtschalter Oneiric', 'oneiric', 17.6, 1.38, 4.9, -Math.PI * 0.5),
  ];

  // REAL Studio-Scanned Poly Haven CC0 Architectural Accent Assets (Chandelier, MERGED Bust Plinths, Potted Plants, Wing-Culled Lounge Chairs!)
  loadPHModel('Chandelier_02', { targetHeight: 1.45, castShadow: false })
    .then((ch) => {
      ch.position.set(0, 4.35, 20.6);
      group.add(ch);
    })
    .catch(() => {});

  const bustCoords: Array<[number, number, number]> = [[-8.6, -24.0, 0.4], [8.6, -24.0, -0.4], [-10.4, 9.5, 2.55], [10.4, 9.5, -2.55]];
  const bpGeos: THREE.BufferGeometry[] = [];
  const brGeos: THREE.BufferGeometry[] = [];
  for (const [bx, bz] of bustCoords) {
    const pg = new THREE.CylinderGeometry(0.32, 0.36, 1.12, 24); pg.translate(bx, 0.56, bz); bpGeos.push(pg);
    const rg = new THREE.TorusGeometry(0.33, 0.018, 8, 24).rotateX(Math.PI / 2); rg.translate(bx, 1.12, bz); brGeos.push(rg);
    addContactShadow(bx, 0, bz, 1.1, 1.1);
  }
  const mBustP = mergeGeometries(bpGeos, false); bpGeos.forEach((g) => g.dispose());
  if (mBustP) { trackGeo(mBustP); const m = new THREE.Mesh(mBustP, mats.travertineSmooth); m.castShadow = true; m.receiveShadow = true; m.userData.skipReflector = true; group.add(m); }
  const mBustR = mergeGeometries(brGeos, false); brGeos.forEach((g) => g.dispose());
  if (mBustR) { trackGeo(mBustR); const m = new THREE.Mesh(mBustR, mats.brass); m.userData.skipReflector = true; group.add(m); }
  loadPHModel('marble_bust_01', { targetHeight: 1.15, castShadow: true })
    .then((proto) => {
      for (const [bx, bz, rot] of bustCoords) {
        const bust = proto.clone(true);
        bust.position.set(bx, 1.12, bz);
        bust.rotation.y = rot;
        group.add(bust);
      }
    })
    .catch(() => {});

  loadPHModel('potted_plant_04', { targetHeight: 1.35, castShadow: true, doubleSideFoliage: true })
    .then((proto) => {
      for (const f of FURNITURE.filter((p) => p.kind === 'plant')) {
        const pl = proto.clone(true);
        pl.position.set(f.x, f.y, f.z);
        pl.rotation.y = f.rot;
        pl.traverse((o) => { o.userData.skipGTAO = true; });
        (f.wing === 'helvetia' ? helvetiaPropsGroup : f.wing === 'oneiric' ? oneiricPropsGroup : group).add(pl);
      }
    })
    .catch(() => {});

  const groundChair = (x: number, z: number) => {
    addContactShadow(x, 0, z, 1.9, 1.9, 1);
    addContactShadow(x, 0.001, z, 1.15, 1.15, 1);
  };
  loadPHModel('mid_century_lounge_chair', { targetHeight: 0.84, castShadow: true })
    .then((proto) => {
      for (const [cx, cz, ry] of [[-7.6, 13.0, Math.PI * 0.78], [7.6, 13.0, -Math.PI * 0.78]]) {
        const ch = proto.clone(true); ch.position.set(cx, 0.02, cz); ch.rotation.y = ry; group.add(ch); groundChair(cx, cz);
      }
      for (const [cx, cz, ry] of [[-27.3, -8.0, 0.35], [-27.0, -4.1, Math.PI - 0.35]]) {
        const ch = proto.clone(true); ch.position.set(cx, 0.02, cz); ch.rotation.y = ry; helvetiaPropsGroup.add(ch); groundChair(cx, cz);
      }
      for (const [cx, cz, ry] of [[27.3, -8.0, -0.35], [27.0, -4.1, Math.PI + 0.35]]) {
        const ch = proto.clone(true); ch.position.set(cx, 0.02, cz); ch.rotation.y = ry; oneiricPropsGroup.add(ch); groundChair(cx, cz);
      }
    })
    .catch(() => {});

  const interactables: InteractiveTarget[] = [
    ...sanctuary.interactables,
    ...lightSwitches,
    {
      id: 'reception-bell',
      mesh: bellDome,
      title: 'Empfangsglocke',
      getLabel: () => 'Klingeln',
      maxDist: 4.5,
      onInteract: () => {
        bellPress = 1.0;
        onArchSfx?.('bell');
      },
    },
    {
      id: 'reception-lamp',
      mesh: deskLampShade,
      title: 'Schreibtischlampe',
      getLabel: () => (deskLampOn ? 'Lampe ausschalten' : 'Lampe einschalten'),
      maxDist: 4.5,
      onInteract: () => {
        deskLampOn = !deskLampOn;
        deskLampPool.visible = deskLampOn;
        deskLampBulbMat.emissiveIntensity = deskLampOn ? 1.55 : 0.05;
        onArchSfx?.('switch');
      },
    },
    {
      id: 'catalog-bookshop',
      mesh: bookshopHit,
      title: 'Monografien & Kataloge',
      getLabel: () => 'Sonderausgabe aufschlagen',
      maxDist: 4.5,
      onInteract: () => onOpenCatalog?.('architecture'),
    },
    {
      id: 'door-south',
      mesh: sdMeshL,
      title: 'Haupteingang · Vorplatz',
      getLabel: () => (southOpen ? 'Portal schließen' : 'Portal öffnen'),
      maxDist: 6.0,
      onInteract: () => { southOpen = !southOpen; },
    },
    {
      id: 'door-south-r',
      mesh: sdMeshR,
      title: 'Haupteingang · Vorplatz',
      getLabel: () => (southOpen ? 'Portal schließen' : 'Portal öffnen'),
      maxDist: 6.0,
      onInteract: () => { southOpen = !southOpen; },
    },
    {
      id: 'door-north',
      mesh: ndHitL,
      title: 'See-Terrasse',
      getLabel: () => (northOpen ? 'Terrassentür schließen' : 'Nach draußen öffnen'),
      maxDist: 6.0,
      onInteract: () => { northOpen = !northOpen; },
    },
    {
      id: 'door-north-r',
      mesh: ndHitR,
      title: 'See-Terrasse',
      getLabel: () => (northOpen ? 'Terrassentür schließen' : 'Nach draußen öffnen'),
      maxDist: 6.0,
      onInteract: () => { northOpen = !northOpen; },
    },
    {
      id: 'door-courtyard',
      mesh: ctHit,
      title: 'Botanischer Lichthof',
      getLabel: () => (courtyardOpen ? 'Lichthoftür schließen' : 'Lichthof betreten'),
      maxDist: 5.5,
      onInteract: () => { courtyardOpen = !courtyardOpen; },
    },
  ];

  // Flush all merged static box buckets (including Edition VIII Reception Desk, Stele, Lounges, Cushions & Switch Trim!)
  for (const b of boxBuckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    trackGeo(merged);
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    if (b.skipGTAO) mesh.userData.skipGTAO = true;
    group.add(mesh);
  }

  // Curated museum display vitrines & illuminated catalog reading lecterns (skipReflector + skipLakeReflector!)
  const furnishings = createMuseumFurnishings(mats);
  furnishings.group.traverse((o) => {
    if (o !== furnishings.group) {
      o.userData.skipReflector = true;
      o.userData.skipLakeReflector = true;
    }
  });
  group.add(furnishings.group);

  // Courtyard botanical Olive & Silver Birch trees + mossy boulders + ferns + stepping stones
  const foliage = createCourtyardFoliage(mats.barkOlive, mats.barkBirch, mats.boulderStone);
  foliage.group.traverse((o) => {
    if (o !== foliage.group) o.userData.skipLakeReflector = true;
  });
  group.add(foliage.group);

  // Rugs, sofas, tables and belongings, each with the room it stands in
  const livedIn = createLivedIn(mats);
  livedIn.outdoor.name = 'outdoor-furniture';
  helvetiaPropsGroup.add(livedIn.helvetia);
  oneiricPropsGroup.add(livedIn.oneiric);
  group.add(livedIn.shared);
  sanctuary.group.add(livedIn.sanctuary);

  // Olive trees in tubs: one tree, turned differently each time
  const tubTree = buildSculpturalTree({ species: 'olive', height: 5.2, seed: 317, barkMaterial: mats.barkOlive, sprigTexture: createBotanicalSprigTexture('olive') });
  const tubProfile = [[0, 0], [0.36, 0], [0.4, 0.03], [0.5, 0.56], [0.52, 0.6], [0.47, 0.6], [0.45, 0.53], [0, 0.53]].map(([r, h]) => new THREE.Vector2(r, h));
  const tubGeo = trackGeo(new THREE.LatheGeometry(tubProfile, 48));
  const tubMat = trackMat(new THREE.MeshStandardMaterial({ color: '#54504a', roughness: 0.86, side: THREE.DoubleSide }));
  const soilGeo = trackGeo(new THREE.CircleGeometry(0.46, 32).rotateX(-Math.PI / 2));
  const soilMat = trackMat(new THREE.MeshStandardMaterial({ color: '#2c231a', roughness: 1 }));
  for (const f of FURNITURE.filter((p) => p.kind === 'tree')) {
    const tub = new THREE.Mesh(tubGeo, tubMat);
    tub.position.set(f.x, f.y, f.z);
    tub.castShadow = tub.receiveShadow = true;
    const soil = new THREE.Mesh(soilGeo, soilMat);
    soil.position.set(f.x, f.y + 0.545, f.z);
    const tree = tubTree.group.clone(true);
    tree.scale.setScalar(0.62);
    tree.position.set(f.x, f.y + 0.54, f.z);
    tree.rotation.y = f.rot * 1.9;
    for (const root of [tub, soil, tree]) root.traverse((o) => { o.userData.skipReflector = o.userData.skipLakeReflector = true; });
    group.add(tub, soil, tree);
    addContactShadow(f.x, f.y, f.z, 2.0, 2.0, 0.9);
  }

  const microDecorMeshes: THREE.Object3D[] = [
    wellCollarInst, wellLensInst, grilleInst, inlayValserInst, inlayBrassInst,
    dlBaffleInst, sprInst, fBoxInst,
  ];
  if (stanchionBrassMesh) microDecorMeshes.push(stanchionBrassMesh);
  if (stanchionRopeMesh) microDecorMeshes.push(stanchionRopeMesh);

  let floorReflEnabled = true;

  // Handrail ends, sconces, frames and the like: one draw per material instead of one per piece.
  // Rooms that are switched off as a whole, and everything that moves or is clicked, stay apart.
  const doors = [southDoorL, southDoorR, northDoorL, northDoorR, courtyardDoorPivot];
  const rooms = [helvetiaPropsGroup, oneiricPropsGroup];
  const single = [
    ...bannerMeshes, ...microDecorMeshes, bellPlunger, ndPaneL, ndPaneR, ndHitL, ndHitR, sdMeshL, sdMeshR, ctHit, ctDoorPane, deskLampPool, island, islandTrim, godRay, dustPoints,
    ...pools.map((p) => p.mesh), ...floorReflectors.map((f) => f.mesh), ...interactables.map((i) => i.mesh),
  ];
  for (const root of [...doors, ...rooms]) mergeStatic(root, { keep: single }).forEach(trackGeo);
  mergeStatic(group, { keep: [...single, ...doors, ...rooms, furnishings.group, foliage.group, sanctuary.group] }).forEach(trackGeo);

  return {
    group,
    outdoorFurniture: livedIn.outdoor,
    paintCopies: livedIn.paintCopies,
    pools,
    floorReflectors,
    foliage,
    sanctuary,
    interactables,
    furnishingsInteractables: furnishings.interactables,
    setCallbacks: (cbs) => {
      if (cbs.onSfx) onArchSfx = cbs.onSfx;
      if (cbs.onToggleLights) onToggleLights = cbs.onToggleLights;
      if (cbs.onOpenCatalog) {
        onOpenCatalog = cbs.onOpenCatalog;
        furnishings.setCatalogCallback(cbs.onOpenCatalog);
      }
    },
    getDoorStates: () => ({ southOpen, northOpen, courtyardOpen }),
    godRayMat,
    dustPoints,
    coveMaterials,
    helvetiaCoveMaterials,
    oneiricCoveMaterials,
    oneiricAccentMaterials,
    skylightGlowMat,
    setFloorReflectionsVisible: (visible: boolean) => {
      floorReflEnabled = visible;
      for (const fr of floorReflectors) fr.mesh.visible = visible;
    },
    setQualityTier: (preset: QualityPreset) => {
      const profile = TIER_PROFILES[preset];
      const floorFace = preset === 'mobile' ? 128 : 256;
      floorReflEnabled = true;
      for (const fr of floorReflectors) {
        fr.mesh.visible = true;
        fr.setSource(profile.floorReflections, profile.floorMirrorSize, profile.floorUpdateInterval, floorFace);
      }
      terraceView.setSize(floorFace);
      const poolScale = preset === 'mobile' ? 0.5 : profile.floorReflections ? 2 : 1;
      for (const p of pools) {
        const size = Math.round((p === pools[1] ? 256 : 512) * poolScale);
        p.setMirrorConfig?.(profile.poolMirrorEnabled, profile.poolUpdateInterval, p === pools[0] && preset === 'mobile' ? Math.max(384, size) : size);
      }
      sanctuary.setMirrorConfig(preset === 'mobile' ? 256 : preset === 'standard' ? 384 : 512, preset === 'mobile' ? 4 : preset === 'standard' ? 2 : 1);
      for (const md of microDecorMeshes) md.visible = profile.showMicroDecor;
      dustGeo.setDrawRange(0, Math.max(1, Math.floor(dustCount * profile.dustRatio)));
    },
    updateVisibility: (camX: number, camZ: number, camY = 0) => {
      const isAerial = camY > 11.8;
      const inWC = !isAerial && camY < 6.0 && camX > 8.4 && camX < 17.8 && camZ > 16.4 && camZ < 25.2;
      const inVault = !isAerial && camY < 6.0 && camX < -8.4 && camX > -17.8 && camZ > 16.4 && camZ < 25.2;
      const inSanctuary = inWC || inVault;
      const outside = !isAerial && isOutsideBuilding(camX, camZ, camY);
      const inInterior = !outside && !isAerial;
      const southAxisView = outside && Math.abs(camX) < 15 && camZ >= 24.5 && camZ < 50;
      const northAxisView = outside && Math.abs(camX) < 22 && camZ <= -37.0 && camZ > -68;
      const onUpper = camY > 4.2 && camY <= 11.8;
      if (pools[0]) pools[0].mesh.visible = ((inInterior || southAxisView || northAxisView) && !inSanctuary && Math.abs(camX) < 28) || isAerial;
      if (pools[1]) pools[1].mesh.visible = (inInterior && !inSanctuary && camX < -8) || isAerial;
      if (pools[2]) pools[2].mesh.visible = (inInterior && !inSanctuary && camX > 8) || isAerial;
      rotFloorRefl.mesh.visible = floorReflEnabled && inInterior && !inSanctuary && !onUpper && !isAerial && Math.abs(camX) < 24;
      oneiricFloorRefl.mesh.visible = floorReflEnabled && inInterior && !inSanctuary && !onUpper && !isAerial && camX > 10;
      const inside = inInterior && !inSanctuary;
      ceilings[0].visible = inside && camX < 0;
      ceilings[1].visible = inside && camX > 0;
      courtGlass.visible = inside && camX < -10;
      courtGlassUp.visible = inside && camX < -10;
      oakSheen.mesh.visible = inside && !onUpper && !isAerial && camX < -10;
      oakSheenUp.mesh.visible = inside && onUpper && camX < -10;
      glassOutside.visible = camZ < DIMENSIONS.APSE_Z_MIN || (outside && camZ < -26) || isAerial;
      glassInside.visible = inside && Math.abs(camX) < 17;
      basaltSheenUp.mesh.visible = inside && onUpper && camX > 10;
      // The courtyard shows through the west portal from most of the rotunda
      foliage.group.visible = (inInterior && !inSanctuary && camX < 15.5 && camZ < 15.0) || isAerial;
      furnishings.group.visible = (inInterior || southAxisView || northAxisView) && !inSanctuary && !isAerial;
      helvetiaPropsGroup.visible = inInterior && !inSanctuary && camX < 15.5 && !isAerial;
      oneiricPropsGroup.visible = inInterior && !inSanctuary && camX > -15.5 && !isAerial;
      // Cull hidden interior WC/Vault rooms unless approaching Entry Portico doors or inside!
      sanctuary.group.visible = (inInterior || southAxisView) && (inSanctuary || (camZ > 15.0 && Math.abs(camX) < 18.5));
    },
    setSun,
    splashPool: (x: number, z: number, strength = 1.0) => {
      if (x > 18) pools[2]?.addRipple?.(x, z, strength);
      else if (x < -18) pools[1]?.addRipple?.(x, z, strength);
      else pools[0]?.addRipple?.(x, z, strength);
    },
    forceReflectorsRefresh: () => {
      for (const p of pools) p.forceNextRender?.();
      for (const fr of floorReflectors) fr.forceNextRender?.();
    },
    update: (dt, time, sunDir, sunColor, playerPos) => {
      southAngle = THREE.MathUtils.damp(southAngle, southOpen ? 1.36 : 0, 5.5, dt);
      southDoorL.rotation.y = southAngle;
      southDoorR.rotation.y = -southAngle;
      northAngle = THREE.MathUtils.damp(northAngle, northOpen ? 1.48 : 0, 5.5, dt);
      northDoorL.rotation.y = northAngle;
      northDoorR.rotation.y = -northAngle;
      courtyardAngle = THREE.MathUtils.damp(courtyardAngle, courtyardOpen ? 1.18 : 0, 5.5, dt);
      courtyardDoorPivot.rotation.y = courtyardAngle;

      for (const p of pools) p.update(time, sunDir, sunColor);
      for (const f of floorReflectors) f.update(time);
      godRayMat.uniforms.uTime.value = time;
      if (bellPress > 0) {
        bellPress = Math.max(0, bellPress - dt * 4.5);
        bellPlunger.position.y = 1.175 - Math.sin(bellPress * Math.PI) * 0.016;
      }
      for (let bi = 0; bi < bannerMeshes.length; bi++) {
        bannerMeshes[bi].rotation.x = Math.sin(time * 0.55 + bi * 1.3) * 0.018;
      }
      foliage.update(time);
      tubTree.uTimeUniform.value = 0; // no wind indoors
      furnishings.update(time);
      sanctuary.update(dt, time, playerPos);
      dustPoints.rotation.y = time * 0.008;
      dustPoints.position.y = Math.sin(time * 0.35) * 0.14;
    },
    dispose: () => {
      pools.forEach((p) => p.dispose());
      floorReflectors.forEach((fr) => fr.dispose());
      sanctuary.dispose();
      furnishings.dispose();
      foliage.dispose();
      tubTree.dispose();
      livedIn.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}
