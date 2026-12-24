import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../assets.ts';

const loader = new GLTFLoader();
const cache = new Map<string, Promise<THREE.Group>>();
let pendingCount = 0;
let loadedCount = 0;
let failedCount = 0;
let openGate: () => void = () => {};
let gate = new Promise<void>((r) => { openGate = r; });
let active = 0;
const waiting: Array<() => void> = [];
let prepare: ((root: THREE.Object3D) => Promise<void>) | null = null;

/** Models are décor: none is fetched until the visitor can walk in. */
export function releaseModels(prepareModel: (root: THREE.Object3D) => Promise<void>): void {
  prepare = prepareModel;
  openGate();
}

export function resetModels(): void {
  cache.clear();
  gate = new Promise<void>((r) => { openGate = r; });
  prepare = null;
}

/** Runs a model download behind the gate, three at a time. */
export async function queueModel<T>(task: () => Promise<T>): Promise<T> {
  await gate;
  if (active >= 3) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await task();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

/** Compiles shaders and uploads textures before the model becomes visible. */
export async function prepareModel(root: THREE.Object3D): Promise<void> {
  await prepare?.(root);
}

let materialUpgrader: ((m: THREE.MeshStandardMaterial) => void) | null = null;

export function registerPHMaterialUpgrader(fn: ((m: THREE.MeshStandardMaterial) => void) | null): void {
  materialUpgrader = fn;
}

export function getPHModelStats() {
  return { pending: pendingCount, loaded: loadedCount, failed: failedCount };
}

/**
 * Cached loader for studio-scanned CC0 Poly Haven 3D GLB assets in `/models/ph/<id>.glb`.
 * Automatically enables shadows, anisotropy, proper alphaTest for foliage cutouts,
 * and normalizes the model so its bottom rests cleanly at `y = 0` with `targetHeight`!
 */
export function loadPHModel(
  id: string,
  opts: {
    targetHeight?: number;
    maxAniso?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
    materialOverride?: (m: THREE.MeshStandardMaterial) => THREE.Material | void;
    doubleSideFoliage?: boolean;
  } = {},
): Promise<THREE.Group> {
  if (!cache.has(id)) {
    pendingCount++;
    const p = queueModel(() => loader.loadAsync(assetUrl(`/models/ph/${id}.glb`))).then(
      (gltf) => {
        pendingCount--;
        loadedCount++;
        return gltf.scene;
      },
      (err) => {
        pendingCount--;
        failedCount++;
        throw err;
      },
    );
    cache.set(id, p);
  }

  return cache.get(id)!.then(async (proto) => {
    const clone = proto.clone(true);
    const aniso = opts.maxAniso ?? 8;

    clone.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = opts.castShadow ?? true;
      obj.receiveShadow = opts.receiveShadow ?? true;
      obj.userData.skipReflector = true; // Keep planar mirrors blazing fast (120+ FPS)!
      obj.userData.inFloorMirror = true;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = mats.map((raw) => {
        const m = raw.clone();
        if (m instanceof THREE.MeshStandardMaterial) {
          for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) {
            if (t) t.anisotropy = aniso;
          }
          if (opts.doubleSideFoliage && (m.alphaMap || /leaf|foliage|branch|fern|shrub|calathea|plant/i.test(m.name || id))) {
            m.side = THREE.DoubleSide;
            if (m.map && !m.transparent) m.alphaTest = 0.38;
          }
          m.envMapIntensity = Math.max(m.envMapIntensity ?? 1, 0.85);
          materialUpgrader?.(m);
          if (opts.materialOverride) {
            const ov = opts.materialOverride(m);
            if (ov) return ov;
          }
        }
        return m;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    });

    // Normalize scale & ground at y = 0
    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group();
    wrap.add(clone);

    if (opts.targetHeight && size.y > 0.0001) {
      const s = opts.targetHeight / size.y;
      clone.scale.setScalar(s);
      clone.position.set(-center.x * s, -box.min.y * s, -center.z * s);
    } else {
      clone.position.set(-center.x, -box.min.y, -center.z);
    }
    await prepareModel(wrap);
    return wrap;
  });
}
