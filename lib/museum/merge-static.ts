import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Compressed models store small integers; a transform would overflow them, so spell them out as floats. */
function plainAttribute(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const n = a.itemSize;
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
    const parts = set.map((mesh) => {
      const from = mesh.geometry as THREE.BufferGeometry;
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(from.attributes)) g.setAttribute(name, plainAttribute(a));
      const index = from.index ? Array.from(from.index.array) : Array.from({ length: from.attributes.position.count }, (_, i) => i);
      const m = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
      if (m.determinant() < 0) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 2]] = [index[i + 2], index[i]];
      g.setIndex(index);
      return g.applyMatrix4(m);
    });
    const merged = mergeGeometries(parts, false);
    parts.forEach((g) => g.dispose());
    if (!merged) continue;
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
