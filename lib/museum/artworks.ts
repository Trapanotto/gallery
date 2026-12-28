import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINTING_SLOTS, SCULPTURES, DIMENSIONS, type PaintingSlot, type QualityPreset } from './architecture-spec.ts';
import { TIER_PROFILES } from './device-profile.ts';
import type { MaterialLibrary } from './materials.ts';
import { swissSculpture } from '../swiss-sculptures.ts';
import { assetUrl } from '../assets.ts';
import type { InteractiveTarget } from './sanctuary.ts';
import type { SoundEffectKind } from './audio.ts';
import { textures } from './texture-stream.ts';
import { prepareModel, queueModel } from './ph-models.ts';
import { mergeStatic } from './merge-static.ts';
import { isOutsideBuilding } from './navigation.ts';

/** Counters the tint that the colour grading lays over the whole picture at that hour. */
export const artWhite = { value: new THREE.Vector3(1, 1, 1) };

export interface ArtItem {
  id: string;
  category: number;
  title: string;
  src: string;
  thumb?: string;
  description?: string;
}

export interface MountedPainting {
  slot: PaintingSlot;
  art: ArtItem;
  mesh: THREE.Mesh; // raycastable canvas surface
  material: THREE.MeshStandardMaterial;
  loadedLevel: 'none' | 'thumb' | 'full';
  swatch: THREE.Texture;
}

export interface ArtworksSystem {
  group: THREE.Group;
  paintings: MountedPainting[];
  pickables: THREE.Object3D[];
  rotatingSculptures: THREE.Object3D[];
  interactables: InteractiveTarget[];
  setSfxCallback: (cb: (k: SoundEffectKind) => void) => void;
  setQualityTier: (preset: QualityPreset) => void;
  updateProgressiveTextures: (playerPos: THREE.Vector3, yaw?: number, force?: boolean) => void;
  updateVisibility: (camX: number, camZ: number, camY?: number) => void;
  updateAnimations: (time: number) => void;
  getLoadedStats: () => { thumbs: number; full: number; total: number; waiting: number; failed: number; lastError: string };
  dispose: () => void;
}

function drawPlacardCell(
  ctx: CanvasRenderingContext2D,
  cellIndex: number,
  title: string,
  catalogCode: string,
  dark: boolean,
): { u0: number; v0: number; u1: number; v1: number } {
  const cols = 5;
  const rows = 20;
  const atlasSize = 2048;
  const cellW = atlasSize / cols;
  const cellH = atlasSize / rows;
  const col = cellIndex % cols;
  const row = Math.floor(cellIndex / cols);
  const x = col * cellW;
  const y = row * cellH;

  ctx.fillStyle = dark ? '#1a1e25' : '#eae4d8';
  ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
  ctx.strokeStyle = dark ? '#a68d5f' : '#b4ac9e';
  ctx.lineWidth = 4;
  ctx.strokeRect(x + 4, y + 4, cellW - 8, cellH - 8);

  ctx.fillStyle = dark ? '#dcc89f' : '#2e2820';
  ctx.font = '600 20px Inter, Arial, sans-serif';
  ctx.fillText(catalogCode, x + 16, y + 32, cellW - 32);

  ctx.fillStyle = dark ? '#f6f1e8' : '#060706';
  ctx.font = '600 26px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, x + 16, y + 72, cellW - 32);

  // Canvas2D is Y-down; Three.js UV is V-up!
  const u0 = (x + 2) / atlasSize;
  const u1 = (x + cellW - 2) / atlasSize;
  const vTop = 1 - (y + 2) / atlasSize;
  const vBot = 1 - (y + cellH - 2) / atlasSize;
  return { u0, v0: vBot, u1, v1: vTop };
}

function bakeGeo(base: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = base.index ? base.toNonIndexed() : base.clone();
  g.applyMatrix4(matrix);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

let manifestPromise: Promise<ArtItem[]> | null = null;
/** Call early so the list downloads while the building is constructed. */
export function loadArtManifest(): Promise<ArtItem[]> {
  manifestPromise ??= fetch(assetUrl('/art/manifest.json')).then((r) => r.json() as Promise<ArtItem[]>).then((list) => {
    // A few files carry names of their own; everywhere else a work is known by the place where it hangs
    const count = new Map<number, number>();
    return list.map((art) => { const i = count.get(art.category) ?? 0; count.set(art.category, i + 1); return { ...art, id: `${art.category}-${i}` }; });
  }).catch((error) => {
    // Allow the 2D collection to retry after a failed scene preload.
    manifestPromise = null;
    throw error;
  });
  return manifestPromise;
}

/** Picture frame with mitred corners: a bevelled moulding swept round the opening, grain along each bar. */
export function mitredFrame(halfW: number, halfH: number): THREE.BufferGeometry {
  // [distance from the opening, height] from the rebate over the front to the wall
  const profile = [[0, -0.045], [0, 0.030], [0.012, 0.040], [0.016, 0.052], [0.050, 0.052], [0.060, 0.044], [0.060, -0.052]];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let side = 0; side < 4; side++) {
    const a = corners[side], b = corners[(side + 1) % 4];
    const length = 2 * (side % 2 ? halfH : halfW);
    let v = 0;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [d0, z0] = profile[i], [d1, z1] = profile[i + 1];
      const next = v + Math.hypot(d1 - d0, z1 - z0);
      const base = pos.length / 3;
      pos.push(
        a[0] * (halfW + d0), a[1] * (halfH + d0), z0, b[0] * (halfW + d0), b[1] * (halfH + d0), z0,
        b[0] * (halfW + d1), b[1] * (halfH + d1), z1, a[0] * (halfW + d1), a[1] * (halfH + d1), z1,
      );
      const shift = side * 0.27;
      uv.push(shift, v + shift, length * 0.5 + shift, v + shift, length * 0.5 + shift, next + shift, shift, next + shift);
      index.push(base, base + 2, base + 1, base, base + 3, base + 2);
      v = next;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export async function buildArtworksAndSculptures(
  renderer: THREE.WebGLRenderer,
  mats: MaterialLibrary,
  onProgress?: (pct: number) => void,
  onGlbLoaded?: () => void,
): Promise<ArtworksSystem> {
  const group = new THREE.Group();
  const helvetiaGroup = new THREE.Group();
  const oneiricGroup = new THREE.Group();
  const centralGroup = new THREE.Group();
  group.userData.skipLakeReflector = true;
  group.add(helvetiaGroup, oneiricGroup, centralGroup);
  const paintings: MountedPainting[] = [];
  const pickables: THREE.Object3D[] = [];
  const rotatingSculptures: THREE.Object3D[] = [];
  const interactables: InteractiveTarget[] = [];
  let onSfx: ((k: SoundEffectKind) => void) | null = null;
  let armillaryRings: THREE.Mesh[] = [];
  let armillaryMode = 1; // 1 = Ruhig, 2 = Beschleunigt, 0 = Stillstand
  let clockPivot: THREE.Group | null = null;
  let clockMode = 1; // 1 = Sanfter Fluss, 2 = Zeitraffer, 0 = Stillstand
  const disposables: Array<{ dispose: () => void }> = [];
  const hitSphereMat = new THREE.MeshBasicMaterial({ visible: false });
  disposables.push(hitSphereMat);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const manifest = await loadArtManifest();
  /** Dissolves from the picture shown so far into the one that has just arrived. */
  interface Dissolve { tPrev: { value: THREE.Texture }; uPrevArea: { value: THREE.Vector4 }; uFade: { value: number }; start: number; next: THREE.Texture | null }
  const dissolves = new Map<THREE.MeshStandardMaterial, Dissolve>();
  const running = new Set<THREE.MeshStandardMaterial>();
  const addDissolve = (material: THREE.MeshStandardMaterial) => {
    const state: Dissolve = { tPrev: { value: material.map! }, uPrevArea: { value: new THREE.Vector4(0, 0, 1, 1) }, uFade: { value: 1 }, start: 0, next: null };
    dissolves.set(material, state);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { tPrev: state.tPrev, uPrevArea: state.uPrevArea, uFade: state.uFade, uArtWhite: artWhite });
      // Colour and glow share one texel, so the second picture costs no extra texture unit
      shader.fragmentShader = `uniform sampler2D tPrev; uniform vec4 uPrevArea; uniform float uFade; uniform vec3 uArtWhite;\n${shader.fragmentShader}`
        .replace('#include <map_fragment>', 'vec4 picture = mix( texture2D( tPrev, vMapUv * uPrevArea.zw + uPrevArea.xy ), texture2D( map, vMapUv ), uFade );\n diffuseColor *= picture;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= picture.rgb;')
        // The spotlights on the pictures are neutral, however warm the room around them is
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          vec3 onArt = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) / max( diffuseColor.rgb, vec3( 0.004 ) );
          reflectedLight.directDiffuse = diffuseColor.rgb * mix( onArt, vec3( dot( onArt, vec3( 0.33, 0.55, 0.12 ) ) ) * uArtWhite, 0.8 );
          reflectedLight.indirectDiffuse = vec3( 0.0 );`);
    };
    material.customProgramCacheKey = () => 'painting';
  };
  const show = (material: THREE.MeshStandardMaterial, tex: THREE.Texture) => {
    const state = dissolves.get(material)!;
    if (running.has(material)) { // finish the current dissolve first
      state.next?.dispose();
      state.next = tex;
      return;
    }
    const old = material.map!;
    state.tPrev.value = old;
    state.uPrevArea.value.set(old.offset.x, old.offset.y, old.repeat.x, old.repeat.y);
    state.uFade.value = 0;
    state.start = performance.now();
    material.map = material.emissiveMap = tex;
    running.add(material);
  };
  const advanceDissolves = (now: number) => {
    for (const material of running) {
      const state = dissolves.get(material)!;
      const t = Math.min(1, (now - state.start) / 700);
      state.uFade.value = t * t * (3 - 2 * t);
      if (t < 1) continue;
      running.delete(material);
      state.tPrev.value.dispose();
      state.tPrev.value = material.map!;
      state.uPrevArea.value.set(0, 0, 1, 1);
      const next = state.next;
      state.next = null;
      if (next) show(material, next);
    }
  };
  // Every canvas starts with this map, so a painting arriving never recompiles a shader.
  // It is a 16 px swatch of the painting, so an unloaded wall already has the right colours.
  const swatchRows = Math.ceil(manifest.length / 16);
  const swatches = await new THREE.TextureLoader().loadAsync(assetUrl('/art/swatches.webp')).catch(() => new THREE.Texture());
  swatches.colorSpace = THREE.SRGBColorSpace;
  swatches.generateMipmaps = false;
  swatches.minFilter = THREE.LinearFilter;
  const swatchOf = (index: number) => {
    const t = swatches.clone();
    t.version = swatches.version; // share the upload
    const inset = 0.5 / 16;
    t.repeat.set((1 - 2 * inset) / 16, (1 - 2 * inset) / swatchRows);
    t.offset.set((index % 16 + inset) / 16, 1 - (Math.floor(index / 16) + 1 - inset) / swatchRows);
    return t;
  };

  // Group manifest items by category preserving order
  const byCat = new Map<number, ArtItem[]>();
  for (const item of manifest) {
    if (!byCat.has(item.category)) byCat.set(item.category, []);
    byCat.get(item.category)!.push(item);
  }

  // Shared prototype geometries for batch-merging all 200 framed paintings (1,600+ -> 10 draw calls!)
  const fw = DIMENSIONS.ART_FRAME_W;
  const fh = DIMENSIONS.ART_FRAME_H;
  const canvasGeo = new THREE.PlaneGeometry(fw, fh);
  const backingGeo = new THREE.BoxGeometry(fw + 0.16, fh + 0.16, 0.055);
  const frameGeo = mitredFrame(fw / 2 + 0.05, fh / 2 + 0.05);
  const cableGeo = new THREE.BoxGeometry(0.011, 1.45, 0.011);
  // Partitions end below the picture rail, so their cables stop at the crown
  const partitionTop = DIMENSIONS.PARTITION_H - 0.03 - DIMENSIONS.ART_HANG_OFFSET_Y;
  const cableFoot = fh / 2 + 0.055;
  const shortCableGeo = new THREE.BoxGeometry(0.011, partitionTop - cableFoot, 0.011);
  const cableHookGeo = new THREE.BoxGeometry(0.03, 0.045, 0.02);
  const frameShadowGeo = new THREE.PlaneGeometry(fw + 0.26, fh + 0.26);
  const iesGeo = new THREE.PlaneGeometry(fw + 1.15, fh + 2.05);
  const placardProtoGeo = new THREE.PlaneGeometry(0.48, 0.14);

  const revealMat = new THREE.MeshStandardMaterial({ color: '#e9e2d4', roughness: 0.9 });
  const darkRevealMat = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.85 });
  const shadowLightMat = new THREE.MeshBasicMaterial({
    color: '#141518', transparent: true, opacity: 0.22, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const shadowDarkMat = new THREE.MeshBasicMaterial({
    color: '#0c0d10', transparent: true, opacity: 0.48, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  // Light multiplies what it falls on: result = surface * (1 + beam)
  const beam = (shape: string) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `varying vec2 vUv; void main() { float x = abs( vUv.x - 0.5 ) * 2.0, y = vUv.y, b; ${shape} gl_FragColor = vec4( vec3( 1.0, 0.975, 0.93 ) * b, 0.0 ); }`,
  });
  const washMat = beam('float w = mix( 1.0, 0.42, smoothstep( 0.25, 1.0, y ) ); b = 0.95 * exp( -pow( x / ( 0.56 * w ), 3.0 ) ) * smoothstep( 1.0, 0.80, x ) * smoothstep( 1.0, 0.72, y ) * smoothstep( 0.0, 0.42, y );');
  const poolMat = beam('float r = length( vec2( x, ( y - 0.5 ) * 2.0 ) ); b = 0.48 * exp( -r * r * 2.6 ) * smoothstep( 1.0, 0.7, r );');
  disposables.push(washMat, poolMat);
  const iesDarkMat = new THREE.MeshBasicMaterial({
    map: mats.iesLightWashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    opacity: 0.26, color: '#ffd498',
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  disposables.push(
    canvasGeo, backingGeo, frameGeo, cableGeo, frameShadowGeo, iesGeo, placardProtoGeo,
    revealMat, darkRevealMat, shadowLightMat, shadowDarkMat, iesDarkMat,
  );

  // Two sharp 2048×2048 placard texture atlases (100 placards each)
  const atlasLightCan = document.createElement('canvas');
  atlasLightCan.width = atlasLightCan.height = 2048;
  const atlasLightCtx = atlasLightCan.getContext('2d')!;
  atlasLightCtx.clearRect(0, 0, 2048, 2048);

  const atlasDarkCan = document.createElement('canvas');
  atlasDarkCan.width = atlasDarkCan.height = 2048;
  const atlasDarkCtx = atlasDarkCan.getContext('2d')!;
  atlasDarkCtx.clearRect(0, 0, 2048, 2048);

  let lightPlacardIdx = 0;
  let darkPlacardIdx = 0;

  const backingLightGeos: THREE.BufferGeometry[] = [];
  const backingDarkGeos: THREE.BufferGeometry[] = [];
  const frameOakGeos: THREE.BufferGeometry[] = [];
  const frameBronzeGeos: THREE.BufferGeometry[] = [];
  const shadowLightGeos: THREE.BufferGeometry[] = [];
  const shadowDarkGeos: THREE.BufferGeometry[] = [];
  const iesLightGeos: THREE.BufferGeometry[] = [];
  const poolGeos: THREE.BufferGeometry[] = [];
  const iesDarkGeos: THREE.BufferGeometry[] = [];
  const placardLightGeos: THREE.BufferGeometry[] = [];
  const placardDarkGeos: THREE.BufferGeometry[] = [];

  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3(1, 1, 1);
  const holderMat = new THREE.Matrix4();
  const sizedMat = new THREE.Matrix4(); // the holder with the picture's own size
  const localMat = new THREE.Matrix4();
  const worldMat = new THREE.Matrix4();
  const yAxis = new THREE.Vector3(0, 1, 0);

  for (const slot of PAINTING_SLOTS) {
    const catList = byCat.get(slot.category) ?? [];
    const art = catList[slot.indexInCategory];
    if (!art) continue;

    const isDark = slot.wing === 'oneiric';
    tmpPos.set(...slot.position);
    tmpQuat.setFromAxisAngle(yAxis, Math.atan2(slot.normal[0], slot.normal[2]));
    holderMat.compose(tmpPos, tmpQuat, tmpScale);
    sizedMat.compose(tmpPos, tmpQuat, new THREE.Vector3(slot.scale, slot.scale, 1));

    // 1. Backing panel (front face sits at z = 0.0) + twin ultra-fine vertical picture-hanging cables!
    localMat.makeTranslation(0, 0, -0.0275);
    worldMat.multiplyMatrices(sizedMat, localMat);
    (isDark ? backingDarkGeos : backingLightGeos).push(bakeGeo(backingGeo, worldMat));
    for (const cx of [-fw * 0.34 * slot.scale, fw * 0.34 * slot.scale]) {
      const onPartition = /-p(south|north|outer)-/.test(slot.wallId);
      // The cable keeps its upper end and reaches down to the frame, whatever its size
      const full = onPartition ? partitionTop - cableFoot : 1.45;
      const top = onPartition ? partitionTop : fh / 2 + 0.78 + full / 2;
      const foot = top - full + (fh / 2) * (slot.scale - 1);
      localMat.makeScale(1, (top - foot) / full, 1).setPosition(cx, (top + foot) / 2, -0.028);
      worldMat.multiplyMatrices(holderMat, localMat);
      (isDark ? backingDarkGeos : backingLightGeos).push(bakeGeo(onPartition ? shortCableGeo : cableGeo, worldMat));
      if (onPartition) {
        localMat.makeTranslation(cx, partitionTop - 0.02, -0.03);
        worldMat.multiplyMatrices(holderMat, localMat);
        frameBronzeGeos.push(bakeGeo(cableHookGeo, worldMat));
      }
    }

    // 2. Soft rabbet shadow decal on wall (zero Z-fighting via offset + polygonOffset)
    localMat.makeTranslation(0, 0, -0.044);
    worldMat.multiplyMatrices(sizedMat, localMat);
    (isDark ? shadowDarkGeos : shadowLightGeos).push(bakeGeo(frameShadowGeo, worldMat));

    // 3. Parabolic IES wall-wash scallop
    localMat.makeTranslation(0, 0.44, -0.038);
    worldMat.multiplyMatrices(sizedMat, localMat);
    if (isDark) iesDarkGeos.push(bakeGeo(iesGeo, worldMat));
    else {
      // The spot in the ceiling lights the picture, some wall around it and the floor in front
      const free = /-p(south|north|outer)-/.test(slot.wallId), w = fw * slot.scale + (free ? 0.7 : 2.0), top = free ? partitionTop : 2.05, foot = -(fh / 2) * slot.scale - (free ? 0.6 : 0.85);
      const wash = new THREE.PlaneGeometry(w, top - foot).translate(0, (top + foot) / 2, -0.0385);
      iesLightGeos.push(bakeGeo(wash, holderMat));
      wash.dispose();
      const pool = new THREE.PlaneGeometry(fw * slot.scale + 1.7, 2.3).rotateX(-Math.PI / 2).translate(0, (slot.position[1] > 5.6 ? 5.6 : 0) + 0.008 - slot.position[1], 1.35);
      poolGeos.push(bakeGeo(pool, holderMat));
      pool.dispose();
    }

    // 4. Mitred frame
    const fBucket = slot.frameStyle === 'oak' ? frameOakGeos : frameBronzeGeos;
    localMat.makeTranslation(0, 0, 0.008);
    worldMat.multiplyMatrices(sizedMat, localMat);
    fBucket.push(bakeGeo(frameGeo, worldMat));

    // 5. Atlas-packed placard cleanly centered below each frame
    const code = `KT-${String(slot.category + 1).padStart(2, '0')}.${String(slot.indexInCategory + 1).padStart(2, '0')}`;
    const uvs = isDark
      ? drawPlacardCell(atlasDarkCtx, darkPlacardIdx++, art.title, code, true)
      : drawPlacardCell(atlasLightCtx, lightPlacardIdx++, art.title, code, false);
    localMat.makeTranslation(0, (-fh / 2) * slot.scale - 0.25, -0.028);
    worldMat.multiplyMatrices(holderMat, localMat);
    const pGeo = bakeGeo(placardProtoGeo, worldMat);
    const uvAttr = pGeo.attributes.uv as THREE.BufferAttribute;
    for (let vi = 0; vi < uvAttr.count; vi++) {
      uvAttr.setXY(
        vi,
        uvAttr.getX(vi) > 0.5 ? uvs.u1 : uvs.u0,
        uvAttr.getY(vi) > 0.5 ? uvs.v1 : uvs.v0,
      );
    }
    uvAttr.needsUpdate = true;
    (isDark ? placardDarkGeos : placardLightGeos).push(pGeo);

    // 6. Individual raycastable canvas surface (12mm clear of backing!)
    const swatch = swatchOf(manifest.indexOf(art));
    const canvasMat = new THREE.MeshStandardMaterial({
      color: '#f0ede7',
      roughness: 0.78,
      metalness: 0.0,
      normalMap: mats.canvasNormal,
      normalScale: new THREE.Vector2(0.16, 0.16),
      map: swatch,
      emissiveMap: swatch,
      emissive: '#ffffff',
      emissiveIntensity: isDark ? 0.16 : 0.055,
    });
    addDissolve(canvasMat);
    disposables.push(canvasMat);

    const canvasMesh = new THREE.Mesh(canvasGeo, canvasMat);
    localMat.makeTranslation(0, 0, 0.012);
    worldMat.multiplyMatrices(sizedMat, localMat);
    canvasMesh.applyMatrix4(worldMat);
    canvasMesh.userData.art = art;
    canvasMesh.userData.slot = slot;
    if (!isDark) canvasMesh.userData.skipReflector = true;
    (isDark ? oneiricGroup : helvetiaGroup).add(canvasMesh);

    paintings.push({ slot, art, mesh: canvasMesh, material: canvasMat, loadedLevel: 'none', swatch });
    pickables.push(canvasMesh);
  }

  const mountMerged = (
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    cast = false,
    receive = false,
    skipGTAO = false,
    targetParent: THREE.Object3D = group,
  ) => {
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    disposables.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    if (skipGTAO) {
      mesh.userData.skipGTAO = true;
      mesh.userData.skipReflector = true;
    }
    targetParent.add(mesh);
  };

  const atlasLightTex = new THREE.CanvasTexture(atlasLightCan);
  atlasLightTex.colorSpace = THREE.SRGBColorSpace;
  atlasLightTex.anisotropy = 8;
  atlasLightTex.needsUpdate = true;
  const atlasDarkTex = new THREE.CanvasTexture(atlasDarkCan);
  atlasDarkTex.colorSpace = THREE.SRGBColorSpace;
  atlasDarkTex.anisotropy = 8;
  atlasDarkTex.needsUpdate = true;
  const placardLightMat = new THREE.MeshBasicMaterial({
    map: atlasLightTex, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const placardDarkMat = new THREE.MeshBasicMaterial({
    map: atlasDarkTex, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  disposables.push(atlasLightTex, atlasDarkTex, placardLightMat, placardDarkMat);

  mountMerged(backingLightGeos, revealMat, false, true, false, helvetiaGroup);
  mountMerged(backingDarkGeos, darkRevealMat, false, true, false, oneiricGroup);
  mountMerged(frameOakGeos, mats.oakFrame, false, true, false, helvetiaGroup);
  mountMerged(frameBronzeGeos, mats.bronze, false, true, false, group);
  mountMerged(shadowLightGeos, shadowLightMat, false, false, true, helvetiaGroup);
  mountMerged(shadowDarkGeos, shadowDarkMat, false, false, true, oneiricGroup);
  mountMerged(iesLightGeos, washMat, false, false, true, helvetiaGroup);
  mountMerged(poolGeos, poolMat, false, false, true, helvetiaGroup);
  mountMerged(iesDarkGeos, iesDarkMat, false, false, true, oneiricGroup);
  mountMerged(placardLightGeos, placardLightMat, false, false, true, helvetiaGroup);
  mountMerged(placardDarkGeos, placardDarkMat, false, false, true, oneiricGroup);

  onProgress?.(60);

  // Build pedestals & synchronous centerpiece/procedural sculptures; stream external GLBs in background!
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  for (const spec of SCULPTURES) {
    const scGroup = new THREE.Group();
    scGroup.position.set(spec.x, spec.y, spec.z);

    if (spec.pedestalH > 0) {
      const pMat = spec.pedestalStyle === 'basalt' ? mats.basaltWall : mats.travertineSmooth;
      const pedGeo = new THREE.CylinderGeometry(spec.pedestalR * 0.96, spec.pedestalR, spec.pedestalH, 48);
      disposables.push(pedGeo);
      const ped = new THREE.Mesh(pedGeo, pMat);
      ped.position.y = spec.pedestalH / 2;
      ped.castShadow = true;
      ped.receiveShadow = true;
      scGroup.add(ped);

      const collarGeo = new THREE.TorusGeometry(spec.pedestalR * 0.97, 0.022, 8, 32);
      collarGeo.rotateX(Math.PI / 2);
      disposables.push(collarGeo);
      const cTop = new THREE.Mesh(collarGeo, mats.brass);
      cTop.position.y = spec.pedestalH;
      const cBot = new THREE.Mesh(collarGeo, mats.brass);
      cBot.position.y = 0.02;
      scGroup.add(cTop, cBot);

      const csGeo = new THREE.PlaneGeometry(spec.pedestalR * 3.1, spec.pedestalR * 3.1);
      csGeo.rotateX(-Math.PI / 2);
      const csMat = new THREE.MeshBasicMaterial({
        map: mats.contactShadowTex, transparent: true, depthWrite: false, opacity: 0.72,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      disposables.push(csGeo, csMat);
      const cs = new THREE.Mesh(csGeo, csMat);
      cs.position.y = 0.014;
      cs.userData.skipGTAO = true;
      scGroup.add(cs);
    }

    const mountPivot = new THREE.Group();
    const hangTop = spec.id === 'oneiric-clock';
    mountPivot.position.y = hangTop ? spec.pedestalH + spec.targetHeight : spec.pedestalH;
    scGroup.add(mountPivot);

    const normalizeAndMount = (modelRoot: THREE.Object3D) => {
      const box = new THREE.Box3().setFromObject(modelRoot);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.y, 0.001);
      modelRoot.scale.setScalar(spec.targetHeight / maxDim);
      const scaledBox = new THREE.Box3().setFromObject(modelRoot);
      const center = scaledBox.getCenter(new THREE.Vector3());
      modelRoot.position.x -= center.x;
      modelRoot.position.z -= center.z;
      modelRoot.position.y -= hangTop ? scaledBox.max.y : scaledBox.min.y;

      const isMover = Boolean(scGroup.userData.mirrorMover);
      modelRoot.traverse((o) => {
        if (isMover) {
          o.layers.enable(5);
          o.layers.enable(6);
        }
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) {
            if (m instanceof THREE.MeshStandardMaterial) {
              if (spec.id === 'oneiric-clock') {
                const luma = m.color.r * 0.299 + m.color.g * 0.587 + m.color.b * 0.114;
                if (m.metalness > 0.35) {
                  m.metalness = 0.92;
                  m.roughness = 0.22;
                  m.envMapIntensity = 1.6;
                } else if (luma > 0.5) {
                  m.color.multiplyScalar(0.80);
                  m.roughness = 0.44;
                  m.envMapIntensity = 0.65;
                } else {
                  m.envMapIntensity = 1.25;
                }
              } else {
                m.envMapIntensity = 1.25;
              }
            }
          }
        }
      });

      mountPivot.add(modelRoot);
      let baseRotY = 0;
      if (spec.id === 'apse-key') baseRotY = Math.PI * 0.5;
      else if (spec.id === 'oneiric-clock') baseRotY = -Math.PI * 0.62;
      else if (spec.id === 'hero-glacial') baseRotY = Math.PI * 0.14;
      mountPivot.rotation.y = baseRotY;
      mountPivot.userData.baseRotY = baseRotY;
      if (spec.rotate) rotatingSculptures.push(mountPivot);
    };

    // Both hang or turn right above water, drawn live in it
    if (spec.id === 'hero-glacial' || spec.id === 'oneiric-clock') scGroup.userData.mirrorMover = true;
    if (spec.id === 'hero-glacial') {
      const hero = new THREE.Group();
      const baseMonoGeo = new THREE.CylinderGeometry(0.42, 0.56, 0.72, 48);
      const baseMono = new THREE.Mesh(baseMonoGeo, mats.basaltWall);
      baseMono.position.y = 0.36;
      const neckGeo = new THREE.CylinderGeometry(0.14, 0.24, 0.48, 32);
      const neck = new THREE.Mesh(neckGeo, mats.brass);
      neck.position.y = 0.88;
      const coreGeo = new THREE.SphereGeometry(0.52, 48, 32);
      const coreMat = new THREE.MeshPhysicalMaterial({
        color: '#252a33',
        roughness: 0.14,
        metalness: 0.28,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.45,
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.y = 1.88;
      const r1Geo = new THREE.TorusGeometry(0.92, 0.048, 16, 72);
      const r1 = new THREE.Mesh(r1Geo, mats.bronze);
      r1.position.y = 1.88;
      r1.rotation.set(0.52, 0.35, 0.18);
      const r2Geo = new THREE.TorusGeometry(1.16, 0.036, 16, 80);
      const r2 = new THREE.Mesh(r2Geo, mats.brass);
      r2.position.y = 1.88;
      r2.rotation.set(-0.68, 0.92, 0.42);
      const r3Geo = new THREE.TorusGeometry(1.38, 0.024, 14, 80);
      const r3 = new THREE.Mesh(r3Geo, mats.bronzeDark);
      r3.position.y = 1.88;
      r3.rotation.set(1.12, -0.45, 0.28);
      const nodeGeo = new THREE.SphereGeometry(0.068, 20, 14);
      for (const a of [0, Math.PI]) {
        const n = new THREE.Mesh(nodeGeo, mats.brass);
        n.position.set(Math.cos(a) * 1.16, 1.88 + Math.sin(a * 0.5) * 0.1, Math.sin(a) * 0.55);
        hero.add(n);
      }
      disposables.push(baseMonoGeo, neckGeo, coreGeo, coreMat, r1Geo, r2Geo, r3Geo, nodeGeo);
      hero.add(baseMono, neck, core, r1, r2, r3);
      armillaryRings = [r1, r2, r3];
      const armHitGeo = new THREE.SphereGeometry(1.45, 12, 10);
      disposables.push(armHitGeo);
      const armHit = new THREE.Mesh(armHitGeo, hitSphereMat);
      armHit.position.y = 1.88;
      armHit.userData.skipGTAO = true;
      armHit.userData.skipReflector = true;
      mountPivot.add(armHit);
      interactables.push({
        id: 'kinetic-armillary',
        mesh: armHit,
        title: 'Armillarsphäre',
        getLabel: () => (armillaryMode === 1 ? 'Tempo: Ruhig → Beschleunigen' : armillaryMode === 2 ? 'Tempo: Schnell → Anhalten' : 'Stillstand → Starten'),
        maxDist: 10.5,
        onInteract: () => {
          armillaryMode = (armillaryMode + 1) % 3;
          onSfx?.('chime');
        },
      });
      normalizeAndMount(hero);
    } else if (spec.kind === 'glb' && spec.url) {
      if (spec.id === 'oneiric-clock') {
        clockPivot = mountPivot;
        const clkHitGeo = new THREE.SphereGeometry(1.55, 12, 10);
        disposables.push(clkHitGeo);
        const clkHit = new THREE.Mesh(clkHitGeo, hitSphereMat);
        clkHit.position.y = spec.targetHeight * 0.5;
        clkHit.userData.skipGTAO = true;
        clkHit.userData.skipReflector = true;
        scGroup.add(clkHit);
        interactables.push({
          id: 'kinetic-clock',
          mesh: clkHit,
          title: 'Soft Time Pendeluhr',
          getLabel: () => (clockMode === 1 ? 'Zeitfluss: Sanft → Zeitraffer' : clockMode === 2 ? 'Zeitfluss: Schnell → Anhalten' : 'Stillstand → Starten'),
          maxDist: 11.5,
          onInteract: () => {
            clockMode = (clockMode + 1) % 3;
            onSfx?.('chime');
          },
        });
      }
      // Non-blocking background streaming: ZERO splash-screen stall!
      const { url } = spec;
      queueModel(() => loader.loadAsync(assetUrl(url)), spec.x, spec.z)
        .then(async (gltf) => {
          mergeStatic(gltf.scene).forEach((g) => disposables.push(g)); // the clock and the wheel come in a hundred parts each
          await prepareModel(gltf.scene);
          normalizeAndMount(gltf.scene);
          onGlbLoaded?.();
        })
        .catch((err) => {
          console.warn(`Could not load sculpture ${spec.id}:`, err);
          const fallback = new THREE.Mesh(new THREE.TorusKnotGeometry(0.42, 0.12, 48, 12), mats.bronze);
          fallback.position.y = spec.targetHeight * 0.5;
          normalizeAndMount(fallback);
          onGlbLoaded?.();
        });
    } else {
      normalizeAndMount(swissSculpture(spec.proceduralCategory ?? 0));
    }

    if (spec.x < -16) helvetiaGroup.add(scGroup);
    else if (spec.x > 16) oneiricGroup.add(scGroup);
    else centralGroup.add(scGroup);
  }

  onProgress?.(85);

  // Progressive texture loader with dynamic per-tier VRAM & concurrency budgets
  let inFlight = 0;
  let maxConcurrent = 12;
  let fullResDist = 20;
  let maxFullCached = 120;
  let thumbDist = 62; // one wing ahead
  let activeAniso = Math.min(8, aniso);
  const pendingSet = new Set<string>();
  const retryAt = new Map<string, number>(); // failed pictures wait before the next attempt
  let thumbsCount = 0;
  let fullCount = 0;
  let pendingFull = 0;
  let failed = 0;
  let lastError = '';
  let throttleMs = 140;
  let artDirty = true;
  const lastStreamPos = new THREE.Vector3(1e5, 0, 0);
  let lastStreamYaw = 0;
  const candidates = paintings.map((mp) => ({ mp, dist: 0, rank: 0, facing: 0, visible: false }));
  const loadedFull: Array<{ mp: MountedPainting; dist: number }> = [];

  const loadTextureForPainting = (mp: MountedPainting, target: 'thumb' | 'full') => {
    const key = `${mp.art.id}:${target}`;
    if (pendingSet.has(key)) return;
    if (target === 'thumb' && mp.loadedLevel !== 'none') return;
    if (target === 'full' && (mp.loadedLevel === 'full' || fullCount + pendingFull >= maxFullCached)) return;
    if (performance.now() < (retryAt.get(key) ?? 0)) {
      // The large picture did not work: the small one is far better than none
      if (target === 'full') loadTextureForPainting(mp, 'thumb');
      return;
    }

    const url = target === 'thumb' && mp.art.thumb ? mp.art.thumb : mp.art.src;
    pendingSet.add(key);
    if (target === 'full') pendingFull++;
    inFlight++;

    textures.load(url, { srgb: true, anisotropy: target === 'full' ? activeAniso : Math.min(4, activeAniso) }).then(
      (tex) => {
        inFlight--;
        pendingSet.delete(key);
        if (target === 'full') pendingFull--;
        artDirty = true;
        if (target === 'thumb' && mp.loadedLevel === 'full') {
          tex.dispose();
          return;
        }
        show(mp.material, tex);

        if (target === 'thumb' && mp.loadedLevel === 'none') thumbsCount++;
        if (target === 'full' && mp.loadedLevel !== 'full') {
          if (mp.loadedLevel === 'thumb') thumbsCount = Math.max(0, thumbsCount - 1);
          fullCount++;
        }
        mp.loadedLevel = target;
      },
      (error: unknown) => {
        inFlight--;
        failed++;
        lastError = String(error);
        pendingSet.delete(key);
        if (target === 'full') pendingFull--;
        artDirty = true;
        retryAt.set(key, performance.now() + (target === 'full' ? 20000 : 3000));
      },
    );
  };

  let lastUpdateMs = 0;
  const evictFarthestFull = () => {
    if (fullCount < maxFullCached) return;
    loadedFull.length = 0;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (c.mp.loadedLevel === 'full') loadedFull.push({ mp: c.mp, dist: c.dist });
    }
    loadedFull.sort((a, b) => b.dist - a.dist);
    // A full budget must not keep the paintings in front of the visitor soft
    for (const { mp, dist } of loadedFull) {
      if (fullCount < maxFullCached || dist < fullResDist) break;
      mp.loadedLevel = 'none';
      fullCount = Math.max(0, fullCount - 1);
      loadTextureForPainting(mp, 'thumb');
    }
  };

  const updateProgressiveTextures = (playerPos: THREE.Vector3, yaw = 0, force = false) => {
    const now = performance.now();
    advanceDissolves(now);
    const initialSettled = thumbsCount + fullCount >= 18 || inFlight === 0;
    if (!force && initialSettled && now - lastUpdateMs < throttleMs) return;
    if (!force && initialSettled && !artDirty && inFlight === 0 && playerPos.distanceToSquared(lastStreamPos) < 0.12 && Math.abs(yaw - lastStreamYaw) < 0.08) {
      lastUpdateMs = now;
      return;
    }
    lastUpdateMs = now;
    lastStreamPos.copy(playerPos);
    lastStreamYaw = yaw;
    artDirty = false;
    // Sort paintings by distance to visitor; prioritize full-res nearby, thumbs everywhere else
    const sinY = -Math.sin(yaw);
    const cosY = -Math.cos(yaw);
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const pos = c.mp.slot.position;
      const dx = pos[0] - playerPos.x;
      const dy = pos[1] - playerPos.y;
      const dz = pos[2] - playerPos.z;
      const dist = Math.hypot(dx, dy * 1.8, dz);
      // What the visitor is looking at comes first
      const facing = (sinY * dx + cosY * dz) / Math.max(0.5, Math.hypot(dx, dz));
      // Match portal and wing culling. Keep the nearest images warm around corners.
      c.visible = !!c.mp.mesh.parent?.visible && (c.mp.mesh.visible || dist < 14);
      c.dist = dist;
      c.facing = facing;
      c.rank = c.visible ? dist * (facing > 0.55 ? 1 : facing > 0 ? 1.7 : 3) : Infinity;
    }
    candidates.sort((a, b) => a.rank - b.rank);

    // Reserve a slot for close-up detail before fetching the rest of a large room.
    for (const { mp, dist, visible, facing } of candidates) {
      if (!visible || inFlight >= maxConcurrent) break;
      if (dist < fullResDist && facing > 0.25 && mp.loadedLevel === 'thumb') {
        loadTextureForPainting(mp, 'full');
        break;
      }
    }
    // Every picture of the room gets its small file before distant rooms.
    for (const { mp, dist, visible } of candidates) {
      if (!visible || inFlight >= maxConcurrent) break;
      if (dist < 34 && mp.loadedLevel === 'none') loadTextureForPainting(mp, 'thumb');
    }
    for (let idx = 0; idx < candidates.length; idx++) {
      const { mp, dist, facing } = candidates[idx];
      if (!candidates[idx].visible || inFlight >= maxConcurrent) break;
      if (dist > thumbDist) continue;
      if (mp.loadedLevel === 'none') {
        // The small file first, always: near paintings must not wait as smears for the large one
        loadTextureForPainting(mp, 'thumb');
        if (idx < 4 && dist < Math.min(15, fullResDist) && facing > 0.25 && fullCount < maxFullCached && inFlight < maxConcurrent) {
          loadTextureForPainting(mp, 'full');
        }
      } else if (mp.loadedLevel === 'thumb' && dist < fullResDist && (facing > 0 || dist < 4)) {
        loadTextureForPainting(mp, 'full');
      }
    }
    evictFarthestFull();
    // Give back the memory of rooms left behind
    for (const { mp, dist } of candidates) {
      if (dist < thumbDist * 1.2 || mp.loadedLevel === 'none') continue;
      if (mp.loadedLevel === 'full') fullCount--;
      else thumbsCount--;
      mp.loadedLevel = 'none';
      show(mp.material, mp.swatch);
    }
  };

  // From the rotunda only the paintings framed by the wing portals (and, upstairs,
  // by the skybridge ends) can be seen; everything else would be drawn for nothing.
  const throughOpening = (camX: number, camZ: number, x: number, z: number, z0: number, z1: number) => {
    const side = Math.sign(x);
    for (const wallX of [15.5, 18.4]) {
      const at = camZ + ((z - camZ) * (side * wallX - camX)) / (x - camX);
      if (at < z0 - 1.4 || at > z1 + 1.4) return false;
    }
    return true;
  };
  let portalX = NaN;
  let portalZ = NaN;
  const updatePortalViews = (camX: number, camZ: number, central: boolean) => {
    const keyX = central ? Math.round(camX * 4) / 4 : Infinity;
    const keyZ = central ? Math.round(camZ * 4) / 4 : Infinity;
    if (keyX === portalX && keyZ === portalZ) return;
    portalX = keyX;
    portalZ = keyZ;
    for (const { slot, mesh } of paintings) {
      const [x, y, z] = slot.position;
      mesh.visible = !central
        || ((camX - x) * slot.normal[0] + (camZ - z) * slot.normal[2] > 0
          && (throughOpening(camX, camZ, x, z, -4.4, 4.4)
            || (y > DIMENSIONS.MEZZ_Y && throughOpening(camX, camZ, x, z, -28.1, -22))));
    }
  };

  return {
    group,
    paintings,
    pickables,
    rotatingSculptures,
    interactables,
    setSfxCallback: (cb) => { onSfx = cb; },
    setQualityTier: (preset: QualityPreset) => {
      const profile = TIER_PROFILES[preset];
      maxConcurrent = profile.artConcurrency;
      fullResDist = profile.artFullDist;
      maxFullCached = profile.maxFullArtTextures;
      thumbDist = profile.artThumbDist;
      activeAniso = Math.min(profile.maxAnisotropy, aniso);
      throttleMs = preset === 'mobile' ? 220 : 140;
      artDirty = true;
      lastUpdateMs = 0;
    },
    updateProgressiveTextures,
    updateVisibility: (camX: number, camZ: number, camY = 0) => {
      const isAerial = camY > 11.8;
      const inWC = !isAerial && camY < 6.0 && camX > 8.4 && camX < 17.8 && camZ > 16.4 && camZ < 25.2;
      const inVault = !isAerial && camY < 6.0 && camX < -8.4 && camX > -17.8 && camZ > 16.4 && camZ < 25.2;
      const outside = !isAerial && isOutsideBuilding(camX, camZ, camY);
      const axisDoorView = outside && (
        (Math.abs(camX) < 15 && camZ >= 24.5 && camZ < 50)
        || (Math.abs(camX) < 22 && camZ <= -37.0 && camZ > -68)
      );
      const inEntry = !isAerial && camZ > 16.2 && Math.abs(camX) < 8.5;
      helvetiaGroup.visible = !outside && !inWC && !inVault && !inEntry && camX < 15.5;
      oneiricGroup.visible = !outside && !inWC && !inVault && !inEntry && camX > -15.5;
      updatePortalViews(camX, camZ, Math.abs(camX) < 15.5);
      centralGroup.visible = !inWC && !inVault && (!outside || axisDoorView);
    },
    updateAnimations: (time: number) => {
      const armSpeed = armillaryMode === 0 ? 0 : armillaryMode === 2 ? 3.6 : 1.0;
      const clkSpeed = clockMode === 0 ? 0 : clockMode === 2 ? 3.4 : 1.0;
      for (let i = 0; i < rotatingSculptures.length; i++) {
        const sc = rotatingSculptures[i];
        const base = (sc.userData.baseRotY as number | undefined) ?? 0;
        if (sc === clockPivot) {
          sc.rotation.y = base + time * 0.09 * clkSpeed;
          sc.rotation.z = Math.sin(time * 0.85 * Math.max(0.001, clkSpeed)) * (clockMode === 0 ? 0 : 0.065);
        } else if (armillaryRings.length === 3 && sc.parent && sc.position.x === 0 && sc.parent.position.x === 0 && sc.parent.position.z === 0) {
          sc.rotation.y = base + time * 0.09 * armSpeed;
        } else {
          sc.rotation.y = base + time * (0.09 + (i % 3) * 0.02);
        }
      }
      if (armillaryRings.length === 3) {
        armillaryRings[0].rotation.set(0.52 + time * 0.18 * armSpeed, 0.35 + time * 0.24 * armSpeed, 0.18);
        armillaryRings[1].rotation.set(-0.68 - time * 0.14 * armSpeed, 0.92 + time * 0.31 * armSpeed, 0.42);
        armillaryRings[2].rotation.set(1.12 + time * 0.11 * armSpeed, -0.45 - time * 0.21 * armSpeed, 0.28);
      }
    },
    getLoadedStats: () => ({ thumbs: thumbsCount, full: fullCount, total: paintings.length, waiting: inFlight, failed, lastError }),
    dispose: () => {
      for (const mp of paintings) {
        mp.material.map?.dispose();
        dissolves.get(mp.material)?.tPrev.value.dispose();
        dissolves.get(mp.material)?.next?.dispose();
      }
      disposables.forEach((d) => d.dispose());
    },
  };
}
