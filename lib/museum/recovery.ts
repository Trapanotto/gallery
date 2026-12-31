import { getFloorHeight } from './navigation.ts';
import { DIMENSIONS } from './architecture-spec.ts';

export const recoveryKey = 'kunsthalle.walking-position';

export function resumeWalk() {
  try {
    const saved = sessionStorage.getItem(recoveryKey);
    if (!saved) return;
    sessionStorage.removeItem(recoveryKey);
    const values = JSON.parse(saved);
    if (!Array.isArray(values) || values.length !== 6 || !values.every(Number.isFinite)) return;
    const [x, y, z, yaw, pitch, time] = values;
    if (Date.now() - time > 10 * 60_000 || Math.abs(x) > 500 || Math.abs(z) > 500) return;
    const floor = getFloorHeight(x, z, y, DIMENSIONS.PLAYER_RADIUS, { vaultOpen: false, wcOpen: false });
    if (floor === null || Math.abs(floor - y) > 0.5) return;
    return { x, y: floor, z, yaw, pitch };
  } catch {
    // Storage can be unavailable in a private tab. The entrance is always safe.
    return;
  }
}
