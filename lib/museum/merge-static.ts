import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Compressed models store small integers; a transform would overflow them, so spell them out as floats. */
function plainAttribute(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const n = a.itemSize;
  if (a instanceof THREE.BufferAttribute && a.array instanceof Float32Array) {
    return new THREE.BufferAttribute(a.array.slice(), n);
  }
  const out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, k);
  return new THREE.BufferAttribute(out, n);
}

/**
 * Joins the opaque meshes below `root` that share a material, so that a model of a hundred
 * parts is drawn in a handful of calls. Whatever moves on its own must be listed in `keep`.
 * The old geometries are disposed unless `ownsGeometry` is false.
 */
export function mergeStatic(root: THREE.Object3D, { keep = [], ownsGeometry = true }: { keep?: THREE.Object3D[]; ownsGeometry?: boolean } = {}): THREE.BufferGeometry[] {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const sets = new Map<string, THREE.Mesh[]>();
  const visit = (o: THREE.Object3D) => {
    if (keep.includes(o) || !o.visible) return;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !(o instanceof THREE.SkinnedMesh)
      && !Array.isArray(o.material) && !o.material.transparent && !o.children.length && !o.geometry.morphAttributes.position && !o.customDepthMaterial && !o.userData.sorted
      && !(o.material instanceof THREE.ShaderMaterial) && o.onBeforeRender === THREE.Object3D.prototype.onBeforeRender) {
      const attributes = Object.keys(o.geometry.attributes).sort().join();
      const key = [o.material.uuid, attributes, o.castShadow, o.receiveShadow, o.renderOrder, o.frustumCulled, Object.keys(o.userData).filter((k) => k.startsWith('skip') && o.userData[k]).sort()].join('|');
      const set = sets.get(key);
      if (set) set.push(o);
      else sets.set(key, [o]);
    }
    o.children.forEach(visit);
  };
  visit(root);

  const made: THREE.BufferGeometry[] = [];
  const spent = new Set<THREE.BufferGeometry>();
  for (const set of sets.values()) {
    if (set.length < 2) continue;
    // Write the final index once, without expanding each source into JS number arrays.
    let vertices = 0, indexCount = 0;
    for (const { geometry } of set) {
      vertices += geometry.attributes.position.count;
      indexCount += geometry.index?.count ?? geometry.attributes.position.count;
    }
    const indices = vertices > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    let offset = 0, cursor = 0;
    const parts = set.map((mesh) => {
      const from = mesh.geometry as THREE.BufferGeometry;
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(from.attributes)) g.setAttribute(name, plainAttribute(a));
      const m = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
      const start = cursor;
      const count = from.attributes.position.count;
      if (from.index) {
        const source = from.index.array;
        for (let i = 0; i < source.length; i++) indices[cursor++] = offset + source[i];
      } else {
        for (let i = 0; i < count; i++) indices[cursor++] = offset + i;
      }
      offset += count;
      if (m.determinant() < 0) {
        for (let i = start; i + 2 < cursor; i += 3) {
          const first = indices[i];
          indices[i] = indices[i + 2];
          indices[i + 2] = first;
        }
      }
      return g.applyMatrix4(m);
    });
    const merged = mergeGeometries(parts, false);
    parts.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.setIndex(new THREE.BufferAttribute(indices, 1));
    const [first] = set;
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.name = first.name;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    mesh.frustumCulled = first.frustumCulled;
    mesh.userData = first.userData;
    for (const old of set) { spent.add(old.geometry); old.removeFromParent(); }
    root.add(mesh);
    made.push(merged);
  }
  if (ownsGeometry) {
    root.traverse((o) => { if (o instanceof THREE.Mesh) spent.delete(o.geometry); });
    spent.forEach((g) => g.dispose());
  }
  return made;
}
