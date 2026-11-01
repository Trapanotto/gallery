import * as THREE from 'three';

export function inspectionPoint(
  locked: boolean,
  x: number,
  y: number,
  bounds: { left: number; top: number; width: number; height: number },
) {
  return locked
    ? new THREE.Vector2(0, 0)
    : new THREE.Vector2(
        ((x - bounds.left) / bounds.width) * 2 - 1,
        1 - ((y - bounds.top) / bounds.height) * 2,
      );
}

export function pickArtwork(
  ray: THREE.Raycaster,
  paintings: THREE.Object3D[],
  blockers: THREE.Object3D[],
  maxDistance = 12,
) {
  const hit = ray.intersectObjects(paintings, false)[0];
  if (!hit || hit.distance > maxDistance) return null;
  const obstruction = ray.intersectObjects(blockers, false)[0];
  return obstruction && obstruction.distance < hit.distance - 0.01
    ? null
    : hit.object.userData.art;
}

export function adjacentArtwork<T extends { id: string }>(
  ordered: T[],
  currentId: string,
  direction: number,
): T | null {
  const index = ordered.findIndex((a) => a.id === currentId);
  if (index < 0 || !ordered.length) return null;
  return ordered[
    (((index + direction) % ordered.length) + ordered.length) % ordered.length
  ];
}
