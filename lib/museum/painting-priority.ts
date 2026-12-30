import type { MountedPainting } from './artworks.ts';

interface Candidate {
  mp: MountedPainting;
  dist: number;
  facing: number;
  rank: number;
}

const nearestFirst = (a: Candidate, b: Candidate) => a.rank - b.rank;
const farthestFirst = (a: Candidate, b: Candidate) => b.dist - a.dist;

/** Reuse records between frames. Hidden works still need eviction if already loaded. */
export function createPaintingPriority(paintings: MountedPainting[]) {
  const records = paintings.map((mp) => ({ mp, dist: 0, facing: 0, rank: 0 }));
  const nearby: Candidate[] = [];
  const loaded: Candidate[] = [];
  const full: Candidate[] = [];

  function update(eye: { x: number; y: number; z: number }, yaw: number, range: number) {
    nearby.length = loaded.length = full.length = 0;
    const forwardX = -Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const rangeSq = range * range;
    for (let i = 0; i < records.length; i++) {
      const entry = records[i];
      const { mesh, loadedLevel, slot } = entry.mp;
      const visibleWing = mesh.parent?.visible;
      if (!visibleWing && loadedLevel === 'none') continue;
      const dx = slot.position[0] - eye.x;
      const dy = (slot.position[1] - eye.y) * 1.8;
      const dz = slot.position[2] - eye.z;
      const horizontalSq = dx * dx + dz * dz;
      const distanceSq = horizontalSq + dy * dy;
      // Keep nearby paintings around corners warm, as in portal culling.
      const eligible = visibleWing && distanceSq <= rangeSq && (mesh.visible || distanceSq < 14 * 14);
      if (!eligible && loadedLevel === 'none') continue;
      entry.dist = Math.sqrt(distanceSq);
      if (loadedLevel !== 'none') loaded.push(entry);
      if (loadedLevel === 'full') full.push(entry);
      if (!eligible) continue;
      const facing = (forwardX * dx + forwardZ * dz) / Math.max(0.5, Math.sqrt(horizontalSq));
      entry.facing = facing;
      entry.rank = entry.dist * (facing > 0.55 ? 1 : facing > 0 ? 1.7 : 3);
      nearby.push(entry);
    }
    nearby.sort(nearestFirst);
  }

  return { update, nearby, loaded, farthestFull: () => full.sort(farthestFirst) };
}
