import type { Object3D, Raycaster } from 'three';
import { DIMENSIONS } from './architecture-spec.ts';

const halfDiagonal = Math.hypot(DIMENSIONS.ART_FRAME_W, DIMENSIONS.ART_FRAME_H) / 2;

/** Reject distant wall canvases before Three transforms the ray for each mesh.
 * Movable studies, pavilion and cabinet works use the ordinary mesh test. */
export function collectPickables(objects: readonly Object3D[], caster: Raycaster, result: Object3D[]) {
  result.length = 0;
  const { origin, direction } = caster.ray;
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    if (!obj.visible) continue;
    const slot = obj.userData.slot;
    if (slot) {
      const m = obj.matrixWorld.elements;
      const x = m[12] - origin.x, y = m[13] - origin.y, z = m[14] - origin.z;
      const radius = halfDiagonal * slot.scale + 0.001;
      const reach = caster.far + radius;
      const distanceSq = x * x + y * y + z * z;
      if (distanceSq > reach * reach) continue;
      const along = x * direction.x + y * direction.y + z * direction.z;
      if (along < -radius || distanceSq - along * along > radius * radius) continue;
    }
    let parent = obj.parent;
    while (parent?.visible) parent = parent.parent;
    if (!parent) result.push(obj);
  }
}
