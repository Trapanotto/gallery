import { DIMENSIONS } from './architecture-spec.ts';
import { isBelow } from './depot-spec.ts';
import { isOutsideBuilding } from './navigation.ts';

type Pose = Readonly<{ x: number; y: number; z: number; yaw: number }>;

export function mapFloor({ x, y, z }: Pose, flying: boolean): -1 | 0 | 1 {
  if (isBelow(y)) return -1;
  if (!flying && isOutsideBuilding(x, z, y)) return 0;
  return y >= DIMENSIONS.MEZZ_Y * 0.55 ? 1 : 0;
}

// Keep the latest pose even with both maps closed. The scene subscribes only
// to floor changes, while visible arrows and trail hints follow every update.
export function createHudPosition() {
  let current: Pose = { x: 0, y: 0, z: 22.8, yaw: 0 };
  const listeners = new Set<() => void>();
  return {
    snapshot: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update(pose: Pose) {
      current = pose;
      for (const listener of listeners) listener();
    },
  };
}

export type HudPosition = ReturnType<typeof createHudPosition>;
