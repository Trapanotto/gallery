import * as THREE from 'three';
import { ModelStream, modelAreas } from './model-stream.ts';
import assets from './mobile-assets.json';
import { assetUrl } from '../assets.ts';

// Fetch the first GLB and its parser together, so splitting the code does not
// add a network round trip before the model transfer starts.
const files = new THREE.FileLoader().setResponseType('arraybuffer');
export async function loadGLB(url: string) {
  const [data, { parser }] = await Promise.all([files.loadAsync(url), import('./glb-parser.ts')]);
  return parser.parseAsync(data, THREE.LoaderUtils.extractUrlBase(url));
}

const cache = new Map<string, Promise<THREE.Group>>();
const preparedCache = new Map<string, Promise<THREE.Group>>();
let activeMaxAniso = 8;
let pendingCount = 0;
let loadedCount = 0;
let failedCount = 0;
let stream = new ModelStream(3);
let useMobileAssets = false;
let prepare: ((root: THREE.Object3D) => Promise<void>) | null = null;

/** Keeps anisotropy on studio-scanned decor textures within the active tier budget. */
export function setPHMaxAnisotropy(n: number): void {
  activeMaxAniso = Math.max(1, n);
  for (const p of preparedCache.values()) {
    void p.then((proto) => {
      proto.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue;
          for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) {
            if (!t || t.anisotropy <= activeMaxAniso) continue;
            const src = t.source as { dataReady?: boolean } | undefined;
            if (src?.dataReady === false) continue;
            const img = t.image;
            const isUploadable =
              (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) ||
              (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) ||
              (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement);
            if (!isUploadable) continue;
            t.anisotropy = activeMaxAniso;
            t.needsUpdate = true;
          }
        }
      });
    }, () => {});
  }
}

export function resetModels(mobile: boolean, onAvailable?: () => void): void {
  cache.clear();
  preparedCache.clear();
  pendingCount = loadedCount = failedCount = 0;
  stream = new ModelStream(mobile ? 2 : 3, onAvailable);
  useMobileAssets = mobile;
  prepare = null;
}

export function updateModels(camera: THREE.Camera, prepareModel: (root: THREE.Object3D) => Promise<void>): void {
  prepare = prepareModel;
  stream.update(camera.position.x, camera.position.z, camera.rotation.y);
}

export function queueModel<T>(task: () => Promise<T>, x: number, z: number): Promise<T> {
  return stream.queue(task, [[x, z, 38]]);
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
    const dir = useMobileAssets && assets.models.includes(id) ? 'mobile/' : '';
    const owner = stream;
    const p = stream.queue(() => loadGLB(assetUrl(`/models/ph/${dir}${id}.glb`)), modelAreas(id)).then(
      (gltf) => {
        if (owner !== stream) throw new DOMException('Scene disposed', 'AbortError');
        pendingCount--;
        loadedCount++;
        return gltf.scene;
      },
      (err) => {
        if (owner !== stream) throw err;
        pendingCount--;
        failedCount++;
        throw err;
      },
    );
    cache.set(id, p);
  }

  const wrapNormalized = (root: THREE.Group, targetHeight?: number): THREE.Group => {
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group();
    wrap.add(root);

    if (targetHeight && size.y > 0.0001) {
      const s = targetHeight / size.y;
      root.scale.setScalar(s);
      root.position.set(-center.x * s, -box.min.y * s, -center.z * s);
    } else {
      root.position.set(-center.x, -box.min.y, -center.z);
    }
    return wrap;
  };

  if (!opts.materialOverride) {
    const key = `${id}|${Boolean(opts.doubleSideFoliage)}`;
    if (!preparedCache.has(key)) {
      preparedCache.set(key, cache.get(id)!.then(async (proto) => {
        const prepared = proto.clone(true);
        const aniso = Math.min(opts.maxAniso ?? activeMaxAniso, activeMaxAniso);
        prepared.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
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
            }
            return m;
          });
          obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
        });
        await prepareModel(prepared);
        return prepared;
      }));
    }
    return preparedCache.get(key)!.then((prepared) => {
      const clone = prepared.clone(true);
      clone.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = opts.castShadow ?? true;
        obj.receiveShadow = opts.receiveShadow ?? true;
        obj.userData.skipReflector = true;
        obj.userData.inFloorMirror = true;
      });
      return wrapNormalized(clone, opts.targetHeight);
    });
  }

  return cache.get(id)!.then(async (proto) => {
    const clone = proto.clone(true);
    const aniso = Math.min(opts.maxAniso ?? activeMaxAniso, activeMaxAniso);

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

    const wrap = wrapNormalized(clone, opts.targetHeight);
    await prepareModel(wrap);
    return wrap;
  });
}
