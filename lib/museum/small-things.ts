import * as THREE from 'three';

/**
 * A room's belongings are one mesh, so a cup would be drawn even from across the square.
 * Their parts are sorted by size; from a distance the draw range simply ends before the
 * ones that would be smaller than a pixel or two.
 */
interface Sorted { mesh: THREE.Mesh; radius: Float32Array; end: Uint32Array; box: THREE.Box3 }
const sorted = new Set<Sorted>();

export function sortedBySize(mesh: THREE.Mesh, parts: THREE.BufferGeometry[]): void {
  let total = 0;
  const radius = new Float32Array(parts.length), end = new Uint32Array(parts.length);
  parts.forEach((g, i) => { radius[i] = g.boundingSphere!.radius; end[i] = total += g.index!.count; });
  mesh.geometry.computeBoundingBox();
  mesh.userData.sorted = true; // keeps mergeStatic away
  const entry = { mesh, radius, end, box: mesh.geometry.boundingBox! };
  sorted.add(entry);
  mesh.geometry.addEventListener('dispose', () => sorted.delete(entry));
}

/** `angle`: smallest visible radius per metre of distance; 0 draws everything. */
export function trimSmallThings(eye: THREE.Vector3, angle: number): void {
  for (const { mesh, radius, end, box } of sorted) {
    const limit = box.distanceToPoint(eye) * angle; // the rooms are built in world space
    let lo = 0, hi = radius.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (radius[mid] >= limit) lo = mid + 1; else hi = mid; }
    mesh.geometry.setDrawRange(0, lo ? end[lo - 1] : 0);
  }
}
