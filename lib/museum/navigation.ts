import { FIR, firSeason } from './fir-spec.ts';
import {
  DIMENSIONS,
  PARTITION_WALLS,
  SCULPTURES,
  BENCHES,
  FURNITURE,
  VITRINES,
  LECTERNS,
  CATEGORIES,
  type WingId,
} from './architecture-spec.ts';
import { inCabinet } from './cabinet-spec.ts';
import { DEPOT, PARTITION, depotFloor, isBelow } from './depot-spec.ts';
import { ISLAND, islandHeight, pavilionFloor, toLocal } from './pavilion-spec.ts';

export const SWIM_FLOOR_Y = -2.96; // With PLAYER_EYE_HEIGHT = 1.74m -> eyes sit at -1.22m (0.38m above lakeY = -1.60m)
export const isSwimming = (y: number) => y < -2.2 && !isBelow(y);

function inOpenLake(x: number, z: number, pad = 0): boolean {
  const inNorth = x >= -64 + pad && x <= 64 - pad && z >= -155 + pad && z <= -48.95 - pad;
  const inFlanks = Math.abs(x) >= 18.0 + pad && Math.abs(x) <= 64 - pad && z >= -48.95 - pad && z <= -43.5 - pad;
  if (!inNorth && !inFlanks) return false;
  // Exclude wooden pier footprint
  if (Math.abs(x) < 2.65 + pad && z > -64.15 - pad) return false;
  // Exclude dry interior of the lake island pavilion
  if (Math.hypot(x - ISLAND.x, z - ISLAND.z) < 17) {
    const [lx, lz] = toLocal(x, z);
    if (Math.abs(lx) < 3.6 && lz > -4.6 && lz < 5.0) return false;
    if (islandHeight(lx, lz) + ISLAND.floorY > -1.42) return false;
  }
  return true;
}

export type SurfaceType = 'stone' | 'wood' | 'gravel' | 'pier' | 'water';

export interface DoorStateOptions {
  wcOpen?: boolean;
  vaultOpen?: boolean;
  courtyardOpen?: boolean;
  northOpen?: boolean;
  southOpen?: boolean;
  pedestalY?: number;
  /** The rack of the open storage that is pulled out, or -1. */
  rack?: number;
  /** Current jump height above floor (m); >= 0.25 lets visitors leap over waist-high pool & balcony railings. */
  jumpOffset?: number;
}

export interface ZoneInfo {
  id: string;
  wing: WingId;
  title: string;
  subtitle: string;
  floor: -1 | 0 | 1;
  category?: number;
}

const EPS = 0.02;
const FIR_STANDS = firSeason(new Date());

function insideRect(x: number, z: number, x0: number, x1: number, z0: number, z1: number, pad = 0) {
  return x >= x0 + pad && x <= x1 - pad && z >= z0 + pad && z <= z1 - pad;
}

/**
 * Stair elevation for straight-run monumental stairs flanking North Apse.
 * Returns null if (x, z) is outside stair footprint.
 */
function getStairHeight(x: number, z: number, pad = 0): number | null {
  const ax = Math.abs(x);
  if (ax < DIMENSIONS.STAIR_X_INNER + pad || ax > DIMENSIONS.STAIR_X_OUTER - pad) return null;
  if (z > DIMENSIONS.STAIR_Z_START + 0.35 || z < DIMENSIONS.STAIR_Z_END - 0.35) return null;
  const t = (DIMENSIONS.STAIR_Z_START - z) / (DIMENSIONS.STAIR_Z_START - DIMENSIONS.STAIR_Z_END);
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * DIMENSIONS.MEZZ_Y;
}

function blockedByObstacles(x: number, z: number, floorY: number, radius: number): boolean {
  const r = Math.max(0, radius);

  // Partition walls
  for (const w of PARTITION_WALLS) {
    if (floorY >= w.yBase - 0.8 && floorY <= w.yBase + w.height - 0.2) {
      if (
        x > w.x - w.w / 2 - r &&
        x < w.x + w.w / 2 + r &&
        z > w.z - w.d / 2 - r &&
        z < w.z + w.d / 2 + r
      ) {
        return true;
      }
    }
  }

  // Sculptures with pedestals (exclude central pool which is handled separately)
  for (const s of SCULPTURES) {
    if (s.blockingRadius <= 0 || s.id === 'hero-glacial') continue;
    if (Math.abs(floorY - s.y) < 2.2) {
      if (Math.hypot(x - s.x, z - s.z) < s.blockingRadius + r) return true;
    }
  }

  // Benches (soft obstacle so players walk around benches naturally)
  for (const b of BENCHES) {
    if (Math.abs(floorY - b.y) < 1.2) {
      if (
        x > b.x - b.w / 2 - r * 0.7 &&
        x < b.x + b.w / 2 + r * 0.7 &&
        z > b.z - b.d / 2 - r * 0.7 &&
        z < b.z + b.d / 2 + r * 0.7
      ) {
        return true;
      }
    }
  }

  // Furniture, turned as it stands
  for (const f of FURNITURE) {
    if (f.open || Math.abs(floorY - f.y) > 1.2) continue;
    const dx = x - f.x, dz = z - f.z;
    const c = Math.cos(f.rot), s = Math.sin(f.rot);
    if (Math.abs(dx * c - dz * s) < f.w / 2 + r * 0.6 && Math.abs(dx * s + dz * c) < f.d / 2 + r * 0.6) return true;
  }

  // Display vitrines
  for (const v of VITRINES) {
    if (Math.abs(floorY - v.y) < 1.5) {
      if (
        x > v.x - v.w / 2 - r * 0.85 &&
        x < v.x + v.w / 2 + r * 0.85 &&
        z > v.z - v.d / 2 - r * 0.85 &&
        z < v.z + v.d / 2 + r * 0.85
      ) {
        return true;
      }
    }
  }

  // Illuminated catalog lecterns
  for (const l of LECTERNS) {
    if (Math.abs(floorY - l.y) < 1.2) {
      if (Math.hypot(x - l.x, z - l.z) < 0.48 + r * 0.6) return true;
    }
  }

  // Rotunda peristyle columns (16 fluted travertine columns at r = 12.8)
  if (floorY < 11.2) {
    const dist = Math.hypot(x, z);
    if (dist > DIMENSIONS.ROTUNDA_COLUMN_R - 1.1 && dist < DIMENSIONS.ROTUNDA_COLUMN_R + 1.1) {
      for (let i = 0; i < 16; i++) {
        const angle = (i / 16) * Math.PI * 2 + Math.PI / 16;
        const cx = Math.cos(angle) * DIMENSIONS.ROTUNDA_COLUMN_R;
        const cz = Math.sin(angle) * DIMENSIONS.ROTUNDA_COLUMN_R;
        // Skip columns that would sit inside South Entry, West/East Portals, or North Apse
        if (cz > 11.5 && Math.abs(cx) < 5.0) continue;
        if (Math.abs(cz) < 4.6 && Math.abs(cx) > 10.5) continue;
        if (cz < -9.2 && Math.abs(cx) < 13.8) continue;
        if (Math.hypot(x - cx, z - cz) < 0.56 + r) return true;
      }
    }
  }

  return false;
}

/**
 * Single source of truth for walkable surfaces across both levels, twin stairs,
 * WC Temple, Secret Vault, Helvetia Courtyard, North Terrace/Pier, and South Plaza.
 * Returns floor Y height in meters, or null if blocked / non-walkable.
 */
export function getFloorHeight(
  x: number,
  z: number,
  currentY = 0,
  radius = 0.0,
  doors: DoorStateOptions = {},
): number | null {
  const pad = Math.max(0, radius);
  const wcOpen = doors.wcOpen ?? true;
  const vaultOpen = doors.vaultOpen ?? true;
  const courtyardOpen = doors.courtyardOpen ?? true;
  const northOpen = doors.northOpen ?? true;
  const southOpen = doors.southOpen ?? true;
  const pedestalY = doors.pedestalY ?? 0;
  const leaping = (doors.jumpOffset ?? 0) >= 0.25;

  if (isBelow(currentY)) return depotFloor(x, z, pad, doors.rack);

  if (isSwimming(currentY)) {
    if (z < -90) {
      const ph = pavilionFloor(x, z, pad);
      if (ph !== null && ph + ISLAND.floorY <= -0.95) return ph + ISLAND.floorY;
    }
    if (inOpenLake(x, z, pad * 0.75)) return SWIM_FLOOR_Y;
    if (!leaping) return null;
  }

  // The island in the lake stands apart from everything else
  if (z < -90) {
    const h = pavilionFloor(x, z, pad);
    return h === null ? null : h + ISLAND.floorY;
  }

  // Check if on twin monumental stairs first
  const stairY = getStairHeight(x, z, pad * 0.55);
  if (stairY !== null && Math.abs(currentY - stairY) < 1.35) {
    return stairY;
  }

  const preferUpper = currentY >= DIMENSIONS.MEZZ_Y * 0.55;
  const checkLevels = preferUpper ? [1, 0] : [0, 1];

  for (const level of checkLevels) {
    if (level === 0) {
      // Allow seamless step off bottom of stairs onto ground floor
      if (currentY > 1.8 && stairY === null) continue;

      let onGround = false;
      let groundY: number = DIMENSIONS.GROUND_Y;

      // 1. Entry Portico
      if (
        insideRect(
          x,
          z,
          DIMENSIONS.ENTRY_X_MIN,
          DIMENSIONS.ENTRY_X_MAX,
          DIMENSIONS.ENTRY_Z_MIN - 1.5,
          DIMENSIONS.ENTRY_Z_MAX,
          pad,
        )
      ) {
        onGround = true;
      }

      // 1b. WC Temple "Thronsaal" (East of Entry Hall)
      if (!onGround && wcOpen && x >= 7.8 && x <= 9.2 && z >= 19.4 + pad * 0.4 && z <= 21.8 - pad * 0.4) {
        onGround = true;
      }
      if (!onGround && insideRect(x, z, 8.6, 17.4, 17.1, 24.7, pad * 0.8)) {
        const bowlHit = Math.hypot(x - 14.5, z - 20.9) < 0.65 + pad * 0.6;
        const basinHit = x >= 10.9 - pad * 0.5 && x <= 12.7 + pad * 0.5 && z >= 23.5 - pad * 0.5;
        if (!bowlHit && !basinHit) {
          onGround = true;
          if (Math.hypot(x - 13.6, z - 20.9) <= 1.85) {
            groundY = pedestalY;
          }
        }
      }

      // 1c. Secret VIP Vault "Schatzkammer" (West of Entry Hall)
      if (!onGround && vaultOpen && x >= -9.2 && x <= -7.8 && z >= 19.4 + pad * 0.4 && z <= 21.8 - pad * 0.4) {
        onGround = true;
      }
      if (!onGround && vaultOpen && insideRect(x, z, -17.4, -8.6, 17.1, 24.7, pad * 0.8)) {
        if (Math.hypot(x + 13.2, z - 20.9) >= 1.25 + pad * 0.6) {
          onGround = true;
        }
      }

      // 1d. South Main Portal, Porch, Broad Steps & Monumental Forecourt Plaza
      if (!onGround && southOpen && Math.abs(x) <= 2.4 - pad * 0.4 && z >= 24.0 && z <= 26.2) {
        onGround = true;
      }
      if (!onGround && insideRect(x, z, -11.0, 11.0, 25.0, 28.0, pad * 0.6)) {
        onGround = true;
      }
      if (!onGround && Math.abs(x) <= 11.0 - pad * 0.5 && z >= 28.0 && z <= 30.6) {
        const t = (z - 28.0) / (30.6 - 28.0);
        groundY = -0.60 * Math.max(0, Math.min(1, t));
        onGround = true;
      }
      if (!onGround && insideRect(x, z, -21.0, 21.0, 30.3, 45.0, pad * 0.6)) {
        if (Math.hypot(x, z - 38.5) >= 3.4 + pad * 0.6 && !(FIR_STANDS && Math.hypot(x - FIR.x, z - FIR.z) < FIR.girth + pad)) {
          groundY = -0.60;
          onGround = true;
        }
      }

      // Through the gate in the south wall and down to the walk in the park
      if (!onGround && Math.abs(x) <= 2.9 - pad * 0.6 && z >= 44.8 && z <= 49.8) {
        groundY = -0.60 - 0.45 * Math.max(0, Math.min(1, (z - 48.7) / 0.9));
        onGround = true;
      }
      if (!onGround && insideRect(x, z, -1.8, 1.8, 49.4, 58, pad * 0.3)) {
        groundY = -1.05;
        onGround = true;
      }

      // 1e. North Lake Terrace, Steps & Wooden Alpine Pier
      if (!onGround && northOpen && Math.abs(x) <= 3.2 - pad * 0.4 && z >= -38.0 && z <= -36.0) {
        onGround = true;
      }
      if (
        !onGround &&
        (leaping
          ? insideRect(x, z, -18.0, 18.0, -49.1, -37.0, 0)
          : insideRect(x, z, -17.4, 17.4, -48.6, -37.0, pad * 0.6))
      ) {
        const inPlanter = Math.abs(x) >= 9.35 - pad * 0.4 && Math.abs(x) <= 12.25 + pad * 0.4 && z >= -47.9 && z <= -45.7;
        if (!inPlanter) onGround = true;
      }
      if (!onGround && Math.abs(x) <= 2.3 - pad * 0.4 && z >= -51.1 && z <= -48.1) {
        const t = (-48.3 - z) / (50.8 - 48.3);
        groundY = -0.85 * Math.max(0, Math.min(1, t));
        onGround = true;
      }
      if (
        !onGround &&
        (leaping
          ? insideRect(x, z, -2.75, 2.75, -64.15, -50.5, 0)
          : insideRect(x, z, -2.5, 2.5, -63.5, -50.5, pad * 0.5))
      ) {
        groundY = -0.85;
        onGround = true;
      }

      // South Entry Archway connecting Portico to Rotunda
      if (
        !onGround &&
        Math.abs(x) <= DIMENSIONS.ENTRY_ARCH_HALF_W - pad &&
        z >= 14.8 &&
        z <= 17.5
      ) {
        onGround = true;
      }

      // 2. Rotunda Ground Floor (outside reflecting pool curb, or wading inside reflecting pool when leaped in)
      const rDist = Math.hypot(x, z);
      if (!onGround && rDist <= DIMENSIONS.ROTUNDA_OUTER_R - 0.35 - pad) {
        if (rDist >= DIMENSIONS.ROTUNDA_POOL_CURB_R + pad * 0.85) {
          onGround = true;
        } else if (rDist >= DIMENSIONS.ROTUNDA_ISLAND_R + pad * 0.8 && rDist <= DIMENSIONS.ROTUNDA_POOL_R - pad * 0.55) {
          groundY = -0.10;
          onGround = true;
        } else if (leaping && rDist >= DIMENSIONS.ROTUNDA_ISLAND_R + pad * 0.6) {
          groundY = 0.0;
          onGround = true;
        }
      }

      // 3. West/East Ground Portals linking Rotunda to Wings
      if (
        !onGround &&
        Math.abs(x) >= 15.2 &&
        Math.abs(x) <= 19.2 &&
        Math.abs(z) <= DIMENSIONS.WING_PORTAL_HALF_Z - pad
      ) {
        onGround = true;
      }

      // 4. North Sculpture Apse (between twin stairs & extending to Alpine panorama window)
      if (
        !onGround &&
        insideRect(
          x,
          z,
          -DIMENSIONS.APSE_X_HALF,
          DIMENSIONS.APSE_X_HALF,
          DIMENSIONS.APSE_Z_MIN + 0.55,
          -8.0,
          pad,
        )
      ) {
        onGround = true;
      }

      // Transition apron around foot of twin stairs (z in [-11.5, -8.0], |x| in [9.5, 14.8])
      if (
        !onGround &&
        Math.abs(x) >= 9.4 &&
        Math.abs(x) <= 14.6 &&
        z >= -11.4 &&
        z <= -7.5
      ) {
        onGround = true;
      }

      // 5. Helvetia Botanical Courtyard (walkable via South glass door!)
      if (!onGround && courtyardOpen && x >= -37.2 + pad * 0.3 && x <= -34.8 - pad * 0.3 && z >= 0.0 && z <= 1.8) {
        onGround = true;
      }
      if (!onGround && insideRect(x, z, -41.6, -30.4, -12.6, 0.6, pad * 0.6)) {
        const hitOlive = Math.hypot(x + 33.4, z + 7.6) < 0.72 + pad * 0.4;
        const hitBirch = Math.hypot(x + 39.6, z + 3.2) < 0.65 + pad * 0.4;
        if (!hitOlive && !hitBirch) {
          onGround = true;
          const inRill = x >= -38.2 && x <= -34.4 && z >= -11.5 && z <= -0.9;
          if (inRill) groundY = -0.02;
        }
      }

      // 6. West (Helvetia) & East (Oneiric) Ground Floor Rings (Oneiric mirror pool is jump-in walkable!)
      const ax = Math.abs(x);
      if (
        !onGround &&
        ax >= DIMENSIONS.WING_X_INNER + pad &&
        ax <= DIMENSIONS.WING_X_OUTER - pad &&
        z >= DIMENSIONS.WING_Z_MIN + pad &&
        z <= DIMENSIONS.WING_Z_MAX - pad
      ) {
        const inAtrium =
          ax > DIMENSIONS.ATRIUM_X_INNER - pad &&
          ax < DIMENSIONS.ATRIUM_X_OUTER + pad &&
          z > DIMENSIONS.ATRIUM_Z_MIN - pad &&
          z < DIMENSIONS.ATRIUM_Z_MAX + pad;
        if (!inAtrium) {
          onGround = true;
        } else if (x > 0) {
          const inset = 0.16 + pad * 0.65;
          if (
            insideRect(
              x,
              z,
              DIMENSIONS.ATRIUM_X_INNER + inset,
              DIMENSIONS.ATRIUM_X_OUTER - inset,
              DIMENSIONS.ATRIUM_Z_MIN + inset,
              DIMENSIONS.ATRIUM_Z_MAX - inset,
            )
          ) {
            groundY = -0.18;
            onGround = true;
          } else if (leaping) {
            groundY = 0.0;
            onGround = true;
          }
        }
      }

      if (onGround && !blockedByObstacles(x, z, groundY, pad)) {
        return groundY;
      }
    } else {
      // LEVEL 1: Upper Mezzanine (y = 5.6)
      if (currentY < DIMENSIONS.MEZZ_Y - 2.1 && stairY === null) continue;

      let onMezz = false;
      const ax = Math.abs(x);

      // 1. North Skybridge (connecting top of both stairs, West Upper, East Upper — overlaps both wing floors cleanly!)
      const railPad = leaping ? 0 : pad;
      if (
        insideRect(
          x,
          z,
          -DIMENSIONS.SKYBRIDGE_X_HALF - 1.2,
          DIMENSIONS.SKYBRIDGE_X_HALF + 1.2,
          DIMENSIONS.SKYBRIDGE_Z_MIN - (leaping ? 0.05 : 0),
          DIMENSIONS.SKYBRIDGE_Z_MAX + (leaping ? 0.05 : 0),
          railPad,
        )
      ) {
        onMezz = true;
      }

      // 2. Rotunda South Mezzanine Balcony (ring wrapping around south half of Rotunda)
      const rDist = Math.hypot(x, z);
      if (
        !onMezz &&
        z >= DIMENSIONS.ROTUNDA_MEZZ_Z_CUT + pad * 0.5 &&
        rDist >= DIMENSIONS.ROTUNDA_MEZZ_INNER_R + (leaping ? -0.05 : pad) &&
        rDist <= DIMENSIONS.ROTUNDA_OUTER_R - 0.35 - pad
      ) {
        onMezz = true;
      }

      // 3. Upper West/East Mezzanine Portals into Rotunda Balcony
      if (
        !onMezz &&
        ax >= 15.2 &&
        ax <= 19.2 &&
        Math.abs(z) <= DIMENSIONS.WING_PORTAL_HALF_Z - pad
      ) {
        onMezz = true;
      }

      // 4. Helvetia & Oneiric Upper Mezzanine Rings (Helvetia courtyard glass stays solid; Oneiric atrium railing allows leap!)
      if (
        !onMezz &&
        ax >= DIMENSIONS.WING_X_INNER + pad &&
        ax <= DIMENSIONS.WING_X_OUTER - pad &&
        z >= DIMENSIONS.WING_Z_MIN + pad &&
        z <= DIMENSIONS.WING_Z_MAX - pad
      ) {
        const atriumEdge = x > 0 && leaping ? 0 : pad;
        const inAtrium =
          ax > DIMENSIONS.ATRIUM_X_INNER - atriumEdge &&
          ax < DIMENSIONS.ATRIUM_X_OUTER + atriumEdge &&
          z > DIMENSIONS.ATRIUM_Z_MIN - atriumEdge &&
          z < DIMENSIONS.ATRIUM_Z_MAX + atriumEdge;
        if (!inAtrium) onMezz = true;
      }

      if (onMezz && !blockedByObstacles(x, z, DIMENSIONS.MEZZ_Y, pad)) {
        return DIMENSIONS.MEZZ_Y;
      }
    }
  }

  return null;
}

function isOpenBalconyDrop(curX: number, curY: number, curZ: number, nx: number, nz: number): boolean {
  if (curY < 1.2) return false;
  const ax = Math.abs(nx);
  // Over Alpen-Belvedere / Rotunda past Skybridge south or north railing or stair inner railing
  if (
    Math.abs(curX) <= DIMENSIONS.SKYBRIDGE_X_HALF + 0.5 &&
    curZ >= DIMENSIONS.SKYBRIDGE_Z_MIN - 0.4 &&
    curZ <= DIMENSIONS.SKYBRIDGE_Z_MAX + 0.4 &&
    (nz > -21.95 || nz < -26.25) &&
    ax <= DIMENSIONS.APSE_X_HALF - 0.3 &&
    nz >= DIMENSIONS.APSE_Z_MIN + 0.9 &&
    nz <= -8.0
  ) {
    return true;
  }
  const stCur = getStairHeight(curX, curZ, 0);
  if (stCur !== null && ax < DIMENSIONS.STAIR_X_INNER - 0.05 && nz >= DIMENSIONS.APSE_Z_MIN + 0.9 && nz <= -8.0) {
    return true;
  }
  // Over Oculus Rotunda past South Mezzanine Balcony inner arc
  if (
    curZ >= DIMENSIONS.ROTUNDA_MEZZ_Z_CUT - 0.4 &&
    Math.hypot(curX, curZ) >= DIMENSIONS.ROTUNDA_MEZZ_INNER_R - 0.2 &&
    Math.hypot(nx, nz) < DIMENSIONS.ROTUNDA_MEZZ_INNER_R - 0.05
  ) {
    return true;
  }
  // Over Oneiric Mirror Pool past OG atrium railing (never Helvetia floor-to-ceiling glass!)
  if (
    curX > 18 &&
    nx >= DIMENSIONS.ATRIUM_X_INNER + 0.15 &&
    nx <= DIMENSIONS.ATRIUM_X_OUTER - 0.15 &&
    nz >= DIMENSIONS.ATRIUM_Z_MIN + 0.15 &&
    nz <= DIMENSIONS.ATRIUM_Z_MAX - 0.15
  ) {
    return true;
  }
  return false;
}

/**
 * Gently settles a visitor off a thin pool curb or balcony railing edge upon landing,
 * ensuring nobody can ever get wedged straddling a railing.
 */
export function settleJumpLanding(
  x: number,
  y: number,
  z: number,
  radius = DIMENSIONS.PLAYER_RADIUS,
  doors: DoorStateOptions = {},
): { x: number; y: number; z: number } {
  const landed = { ...doors, jumpOffset: 0 };
  const h = getFloorHeight(x, z, y, radius, landed);
  if (h !== null) return { x, y: h, z };

  // Oneiric Mirror Pool curb
  const pad = Math.max(0, radius);
  if (
    y < 1.5 &&
    x >= DIMENSIONS.ATRIUM_X_INNER - pad - 0.05 &&
    x <= DIMENSIONS.ATRIUM_X_OUTER + pad + 0.05 &&
    z >= DIMENSIONS.ATRIUM_Z_MIN - pad - 0.05 &&
    z <= DIMENSIONS.ATRIUM_Z_MAX + pad + 0.05
  ) {
    const innerInset = 0.18 + pad * 0.65;
    const outerPush = pad + 0.04;
    const opts: Array<[number, number]> = [
      [DIMENSIONS.ATRIUM_X_INNER + innerInset, z],
      [DIMENSIONS.ATRIUM_X_INNER - outerPush, z],
      [DIMENSIONS.ATRIUM_X_OUTER - innerInset, z],
      [DIMENSIONS.ATRIUM_X_OUTER + outerPush, z],
      [x, DIMENSIONS.ATRIUM_Z_MIN + innerInset],
      [x, DIMENSIONS.ATRIUM_Z_MIN - outerPush],
      [x, DIMENSIONS.ATRIUM_Z_MAX - innerInset],
      [x, DIMENSIONS.ATRIUM_Z_MAX + outerPush],
    ];
    let best: { x: number; y: number; z: number; d: number } | null = null;
    for (const [cx, cz] of opts) {
      const ch = getFloorHeight(cx, cz, y, radius, landed);
      if (ch === null) continue;
      const d = Math.hypot(cx - x, cz - z);
      if (!best || d < best.d) best = { x: cx, y: ch, z: cz, d };
    }
    if (best) return { x: best.x, y: best.y, z: best.z };
  }

  // Rotunda Reflecting Pool curb
  const r = Math.hypot(x, z);
  if (y < 1.5 && r > 0.01 && r < DIMENSIONS.ROTUNDA_POOL_CURB_R + pad + 0.15) {
    const ux = x / r, uz = z / r;
    const innerR = DIMENSIONS.ROTUNDA_POOL_R - pad * 0.58;
    const outerR = DIMENSIONS.ROTUNDA_POOL_CURB_R + pad * 0.88 + 0.02;
    const targetR = Math.abs(r - innerR) < Math.abs(r - outerR) ? innerR : outerR;
    const tx = ux * targetR, tz = uz * targetR;
    const th = getFloorHeight(tx, tz, y, radius, landed);
    if (th !== null) return { x: tx, y: th, z: tz };
  }

  // Generic nearby radial search (Skybridge / Rotunda balcony edge / Lake shore)
  if (y < 1.5 && inOpenLake(x, z, pad * 0.75)) {
    return { x, y: SWIM_FLOOR_Y, z };
  }
  for (const dist of [0.18, 0.36, 0.54, 0.72]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tx = x + Math.cos(a) * dist;
      const tz = z + Math.sin(a) * dist;
      const th = getFloorHeight(tx, tz, y, radius, landed);
      if (th !== null) return { x: tx, y: th, z: tz };
    }
  }
  return { x, y, z };
}

/**
 * Smooth collision-sliding movement across both levels, staircases, and jump-over railings.
 */
export function resolveMovement(
  curX: number,
  curY: number,
  curZ: number,
  nextX: number,
  nextZ: number,
  radius = DIMENSIONS.PLAYER_RADIUS,
  doors: DoorStateOptions = {},
): { x: number; y: number; z: number } {
  const leaping = (doors.jumpOffset ?? 0) >= 0.25;
  const swimmingNow = isSwimming(curY);
  const tryStep = (nx: number, nz: number): number | null => {
    const h = getFloorHeight(nx, nz, curY, radius, doors);
    if (h !== null && Math.abs(h - curY) <= 0.75 + EPS) return h;
    // Swimming directly onto the island pavilion beach / stone quay
    if (swimmingNow && h !== null && h <= -0.95) return h;
    // Vaulting out of the Alpensee back onto pier, steps, or terrace
    if (swimmingNow && leaping && nz <= -47.0) {
      const upY = getFloorHeight(nx, nz, 0, radius, { ...doors, jumpOffset: 0.65 });
      if (upY !== null && upY <= 0.05) return upY;
    }
    // Diving over terrace railing, wooden pier, or island shore into the Alpensee
    if (!swimmingNow && curY < 1.5 && leaping && inOpenLake(nx, nz, radius * 0.75)) {
      return SWIM_FLOOR_Y;
    }
    if (leaping && isOpenBalconyDrop(curX, curY, curZ, nx, nz)) {
      const dropY = getFloorHeight(nx, nz, 0, radius, doors);
      if (dropY !== null) return dropY;
    }
    return null;
  };

  const full = tryStep(nextX, nextZ);
  if (full !== null) return { x: nextX, y: full, z: nextZ };

  const slideX = tryStep(nextX, curZ);
  if (slideX !== null) return { x: nextX, y: slideX, z: curZ };

  const slideZ = tryStep(curX, nextZ);
  if (slideZ !== null) return { x: curX, y: slideZ, z: nextZ };

  return { x: curX, y: curY, z: curZ };
}

export function getSurfaceType(x: number, y: number, z: number): SurfaceType {
  if (isBelow(y)) return inCabinet(x, z) ? 'wood' : 'stone';
  if (isSwimming(y)) return 'water';
  if (z < -90) {
    const [lx, lz] = toLocal(x, z);
    return Math.abs(lx) < 2.9 && lz > -3.9 && lz < 3.1 ? 'wood' : lz > 10.8 || (Math.abs(lx) < 3.55 && lz < 4.9) ? 'stone' : 'gravel';
  }
  if (z < -49.5) return 'pier';
  if (x >= DIMENSIONS.ATRIUM_X_INNER && x <= DIMENSIONS.ATRIUM_X_OUTER && z >= DIMENSIONS.ATRIUM_Z_MIN && z <= DIMENSIONS.ATRIUM_Z_MAX && y < 1.5) {
    return 'water';
  }
  const rRot = Math.hypot(x, z);
  if (y < 1.5 && rRot <= DIMENSIONS.ROTUNDA_POOL_R && rRot >= DIMENSIONS.ROTUNDA_ISLAND_R) {
    return 'water';
  }
  if (x >= -41.8 && x <= -30.2 && z >= -12.8 && z <= 0.8 && y < 2.0) {
    const inRill = x >= -38.2 && x <= -34.4 && z >= -11.5 && z <= -0.9;
    return inRill ? 'water' : 'gravel';
  }
  if (x < -18 && y < 11) return 'wood';
  if (y >= DIMENSIONS.MEZZ_Y * 0.55 && z <= -22.0 && z >= -26.2 && Math.abs(x) <= 18.2) return 'wood';
  return 'stone';
}

export function getCurrentZone(x: number, y: number, z: number): ZoneInfo {
  const floor: 0 | 1 = y >= DIMENSIONS.MEZZ_Y * 0.55 ? 1 : 0;

  if (floor === 1 && z >= DIMENSIONS.SKYBRIDGE_Z_MIN - 0.5 && z <= DIMENSIONS.SKYBRIDGE_Z_MAX + 0.5 && Math.abs(x) <= 18.2) {
    return { id: 'skybridge', wing: 'skybridge', title: 'Alpen-Skybridge', subtitle: 'Mezzanin · Panoramabrücke', floor: 1 };
  }

  if (isBelow(y)) {
    if (inCabinet(x, z)) return { id: 'cabinet', wing: 'vault', title: 'Sammlerkabinett', subtitle: 'Untergeschoss · Bilder nach eigener Wahl', floor: -1 };
    return x < DEPOT.x + PARTITION
      ? { id: 'studio', wing: 'vault', title: 'Restaurierungsatelier', subtitle: 'Untergeschoss · Schaulager', floor: -1 }
      : { id: 'depot', wing: 'vault', title: 'Schaulager', subtitle: 'Untergeschoss · Studien und Kisten', floor: -1 };
  }
  if (isSwimming(y)) {
    return { id: 'lake', wing: 'terrace', title: 'Alpensee', subtitle: 'Schwimmen · Space klettert an Steg oder Ufer', floor: 0 };
  }
  if (z < -90) {
    return { id: 'pavilion', wing: 'terrace', title: 'Seepavillon', subtitle: 'Insel im Alpensee · Bild des Tages', floor: 0 };
  }
  if (z < -64.5) {
    return { id: 'lake', wing: 'terrace', title: 'Alpensee', subtitle: 'Überfahrt · Blick auf Nordkette & Insel', floor: 0 };
  }

  if (z <= -37.1) {
    return { id: 'terrace', wing: 'terrace', title: z < -49.0 ? 'Holzsteg am Alpensee' : 'See-Terrasse', subtitle: 'Außenbereich · Alpenpanorama', floor: 0 };
  }

  if (z >= 25.2) {
    return { id: 'plaza', wing: 'plaza', title: 'Süd-Vorplatz', subtitle: 'Außenbereich · Hauptfassade & Brunnen', floor: 0 };
  }

  if (z >= 16.6 && z <= 25.0) {
    if (x > 8.6) return { id: 'wc', wing: 'wc', title: 'Thronsaal', subtitle: 'WC-Monument · Valser Quarzit', floor: 0 };
    if (x < -8.6) return { id: 'vault', wing: 'vault', title: 'Schatzkammer', subtitle: 'Geheimraum · Tresor', floor: 0 };
  }

  if (z >= 15.8 && Math.abs(x) <= 9.0) {
    return { id: 'entry', wing: 'entry', title: 'Eingangshalle', subtitle: 'Kunsthalle Trapanotto', floor: 0 };
  }

  if (floor === 0 && x >= -41.8 && x <= -30.2 && z >= -12.8 && z <= 0.8) {
    return { id: 'courtyard', wing: 'courtyard', title: 'Botanischer Lichthof', subtitle: 'Helvetia · Außenhof & Wasserlauf', floor: 0 };
  }
  if (floor === 0 && x >= DIMENSIONS.ATRIUM_X_INNER && x <= DIMENSIONS.ATRIUM_X_OUTER && z >= DIMENSIONS.ATRIUM_Z_MIN && z <= DIMENSIONS.ATRIUM_Z_MAX) {
    return { id: 'oneiric-pool', wing: 'oneiric', title: 'Spiegelbecken', subtitle: 'Oneiric · Im Wasser · Space hüpft hinaus', floor: 0 };
  }

  if (Math.abs(x) <= 18.0) {
    if (z < -10.5 && floor === 0) {
      return { id: 'apse', wing: 'apse', title: 'Alpen-Belvedere', subtitle: 'Nordapse & Seepanorama', floor: 0 };
    }
    return {
      id: floor === 0 ? 'rotunda' : 'rotunda-mezz',
      wing: 'rotunda',
      title: floor === 0 ? 'Oculus Rotunda' : 'Rotunda-Empore',
      subtitle: floor === 0 ? 'Spiegelbecken & Kassettendecke' : 'Obergeschoss · Kuppelblick',
      floor,
    };
  }

  const wing: 'helvetia' | 'oneiric' = x < 0 ? 'helvetia' : 'oneiric';
  let bestCat = CATEGORIES[0];
  let bestDist = Infinity;
  for (const c of CATEGORIES) {
    if (c.wing !== wing || c.floor !== floor) continue;
    const d = Math.hypot(x - c.zoneCenter[0], z - c.zoneCenter[2]);
    if (d < bestDist) {
      bestDist = d;
      bestCat = c;
    }
  }

  return {
    id: `cat-${bestCat.id}`,
    wing,
    title: bestCat.name,
    subtitle: `${wing === 'helvetia' ? 'Helvetia' : 'Oneiric'} · ${floor === 0 ? 'EG' : 'OG'}`,
    floor,
    category: bestCat.id,
  };
}
