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

let liveHeightAt: ((x: number, z: number) => number) | null = null;

export function setNavigationHeightField(fn: ((x: number, z: number) => number) | null): void {
  liveHeightAt = fn;
}

export function getTerrainHeight(x: number, z: number): number {
  if (liveHeightAt !== null) return liveHeightAt(x, z);
  const inDefaultLake =
    (Math.abs(x) <= 64 && z >= -155 && z <= -48.95)
    || (Math.abs(x) >= 18 && Math.abs(x) <= 64 && z >= -48.95 && z <= -43.5);
  return inDefaultLake ? -2.6 : -1.14;
}

export function isOutsideBuilding(x: number, z: number, y = 0): boolean {
  if (isBelow(y)) return false;
  if (y > 11.8) return true;
  if (y < -0.45) return true;
  const inEntryOrSanctuary = Math.abs(x) <= 17.8 && z >= 14.5 && z <= 25.3;
  const inRotundaOrPortal = Math.hypot(x, z) <= 17.1 || (Math.abs(x) <= 18.2 && Math.abs(z) <= 5.15);
  const inApseOrLink =
    (Math.abs(x) <= 14.6 && z >= -37.1 && z <= -10.0)
    || (Math.abs(x) <= 18.2 && z >= -26.4 && z <= -21.8);
  const inWings = Math.abs(x) >= 18.0 && Math.abs(x) <= 54.25 && z >= -28.25 && z <= 14.25;
  return !(inEntryOrSanctuary || inRotundaOrPortal || inApseOrLink || inWings);
}

const SPECIMEN_TREES: ReadonlyArray<[number, number, number]> = [
  [-33, 31, 1.05], [-41, 44, 1.0], [-36, 56, 1.15], [-47, 27, 1.0], [-52, 38, 1.05], [-31, 66, 0.95], [-55, 55, 1.0],
  [34, 29, 1.0], [38, 41, 1.1], [33, 59, 1.05], [46, 33, 1.0], [50, 48, 0.95], [43, 63, 1.0], [56, 60, 1.2],
  [-29, -44, 0.9], [-38, -41, 0.85], [30, -43, 0.8], [40, -45, 0.95], [52, -42, 0.95], [-51, -43, 1.0],
  [-12, 74, 1.1], [14, 78, 1.05], [2, 88, 1.1],
];

const PLAZA_PLANTERS: ReadonlyArray<[number, number, number, number]> = [
  [-13.4, 29.0, 1.4, 0.68], [13.4, 29.0, 1.4, 0.68],
  [-14.8, 34.6, 1.4, 0.68], [14.8, 34.6, 1.4, 0.68],
  [-15.2, 42.5, 1.2, 0.7], [15.2, 42.5, 1.2, 0.7],
];

export function inOpenLake(x: number, z: number, pad = 0): boolean {
  // Exclude wooden pier footprint
  if (Math.abs(x) < 2.65 + pad && z > -64.15 - pad) return false;
  // Exclude north terrace masonry
  if (Math.abs(x) < 18.0 + pad && z > -48.95 - pad && z < -36.8) return false;
  // Exclude dry interior of the lake island pavilion
  if (Math.hypot(x - ISLAND.x, z - ISLAND.z) < 17) {
    const [lx, lz] = toLocal(x, z);
    if (Math.abs(lx) < 3.6 && lz > -4.6 && lz < 5.0) return false;
    if (islandHeight(lx, lz) + ISLAND.floorY > -1.42) return false;
  }
  if (liveHeightAt !== null) {
    return Math.abs(x) <= 520 - pad && z >= -720 + pad && z <= -32 && liveHeightAt(x, z) < -1.72;
  }
  const inNorth = x >= -64 + pad && x <= 64 - pad && z >= -155 + pad && z <= -48.95 - pad;
  const inFlanks = Math.abs(x) >= 18.0 + pad && Math.abs(x) <= 64 - pad && z >= -48.95 - pad && z <= -43.5 - pad;
  return inNorth || inFlanks;
}

export type SurfaceType = 'stone' | 'wood' | 'gravel' | 'grass' | 'pier' | 'water';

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

  // Entry Hall Reception Desk, Exhibition Stele, Bookshop Shelf & Marble Bust Plinths
  if (floorY > -0.25 && floorY < 0.5) {
    if (x > 3.85 - r * 0.6 && x < 6.85 + r * 0.6 && z > 17.55 - r * 0.6 && z < 18.85 + r * 0.6) return true;
    if (x > -4.25 - r * 0.5 && x < -3.25 + r * 0.5 && z > 18.35 - r * 0.5 && z < 18.88 + r * 0.5) return true;
    if (x > -7.22 - r * 0.5 && x < -5.28 + r * 0.5 && z > 16.85 - r * 0.5 && z < 17.30 + r * 0.5) return true;
    for (const [bx, bz] of [[-8.6, -24.0], [8.6, -24.0], [-10.4, 9.5], [10.4, 9.5]]) {
      if (Math.hypot(x - bx, z - bz) < 0.38 + r * 0.6) return true;
    }
    // Poly Haven Lounge Chairs & Atrium Glass Tables
    for (const [cx, cz] of [[-7.6, 13.0], [7.6, 13.0], [-27.3, -8.0], [-27.0, -4.1], [27.3, -8.0], [27.0, -4.1]]) {
      if (Math.hypot(x - cx, z - cz) < 0.42 + r * 0.5) return true;
    }
    for (const [tx, tz] of [[-27.2, -6.0], [27.2, -6.0]]) {
      if (Math.hypot(x - tx, z - tz) < 0.62 + r * 0.5) return true;
    }
    // Terrace Bronze Ring Sculpture
    if (Math.hypot(x + 12.5, z + 42.5) < 0.62 + r * 0.5) return true;
  }

  // Wing Portal Stone Piers (EG & OG)
  if (floorY < 7.0 && Math.abs(x) >= 15.05 && Math.abs(x) <= 18.80 && Math.abs(z) >= 4.55 + r * 0.4 && Math.abs(z) <= 5.25) {
    return true;
  }

  // Outdoor Pier Telescope
  if (floorY > -1.2 && floorY < -0.5 && Math.hypot(x - 1.92, z + 62.2) < 0.26 + r * 0.4) return true;

  // South Plaza Whale Plinth & Info Stele
  if (floorY > -0.9 && floorY < -0.3) {
    if (Math.hypot(x + 13.8, z - 39.2) < 1.05 + r * 0.5) return true;
    if (Math.hypot(x + 4.7, z - 32.0) < 0.38 + r * 0.4) return true;
  }

  return false;
}

function exteriorTerrainHeight(x: number, z: number, pad: number, leaping: boolean): number | null {
  if (Math.abs(x) > 520 || z < -720 || z > 380) return null;

  // Solid building & podium exclusions (never clip into walls or undercut terraces)
  if (Math.abs(x) >= 17.65 - pad * 0.6 && Math.abs(x) <= 54.68 + pad * 0.6 && z >= -28.68 - pad * 0.6 && z <= 14.80 + pad * 0.6) {
    return null;
  }
  if (Math.abs(x) <= 18.25 + pad * 0.6 && z >= 13.8 && z <= 25.68 + pad * 0.6) {
    return null;
  }
  if (
    (Math.abs(x) <= 11.62 + pad * 0.5 && z >= 25.0 && z <= 30.65)
    || (Math.abs(x) <= 22.15 && z >= 25.2 && z <= 48.0)
  ) {
    return null;
  }
  // Plaza perimeter walls & gate piers
  if (!leaping && Math.abs(Math.abs(x) - 22.4) < 0.28 + pad * 0.55 && z >= 25.2 && z <= 48.55) {
    return null;
  }
  if (!leaping && Math.abs(z - 48.2) < 0.28 + pad * 0.55 && Math.abs(x) >= 2.98 - pad * 0.5 && Math.abs(x) <= 22.68) {
    return null;
  }
  if (Math.abs(Math.abs(x) - 3.5) < 0.48 + pad * 0.5 && Math.abs(z - 48.2) < 0.48 + pad * 0.5) {
    return null;
  }
  // Rotunda drum, North Apse & Skybridge link
  if (Math.hypot(x, z) < 17.35 + pad * 0.6) return null;
  if (
    (Math.abs(x) <= 18.25 && z >= -26.45 - pad * 0.6 && z <= -9.5)
    || (Math.abs(x) <= 14.72 + pad * 0.6 && z >= -37.25 - pad * 0.5 && z <= -26.0)
  ) {
    return null;
  }
  // North See-Terrasse & Holzsteg footprints (handled by dedicated terrace/pier checks)
  if (
    (Math.abs(x) <= 18.2 + pad * 0.5 && z >= -49.2 - pad * 0.5 && z <= -36.8)
    || (Math.abs(x) <= 2.75 + pad * 0.4 && z >= -64.2 - pad * 0.4 && z <= -48.3)
  ) {
    return null;
  }

  // Low Berower Park border walls (jumpable!)
  if (!leaping && Math.abs(Math.abs(x) - 27.5) < 0.20 + pad * 0.5 && z >= 30.9 && z <= 46.1) {
    return null;
  }
  // 23 Specimen park tree trunks
  for (const [tx, tz, ts] of SPECIMEN_TREES) {
    if (Math.hypot(x - tx, z - tz) < 0.38 * ts + pad * 0.5) return null;
  }

  let ty = getTerrainHeight(x, z);
  // Staff door stone landings (x = ±25, z = 14.8..16.26)
  if (Math.abs(Math.abs(x) - 25.0) <= 1.5 && z >= 14.80 + pad * 0.6 && z <= 16.26) {
    ty = Math.max(ty, -0.96);
  }
  // East/West Berower Park gravel walks
  if (Math.abs(Math.abs(x) - 25.0) <= 1.6 && z > 16.26 && z <= 49.0) {
    ty = Math.max(ty, -1.05);
  }
  // Curving South Park Promenade
  if (z >= 49.3 && z <= 91.3) {
    const bend = Math.max(0, z - 62);
    const x0 = -0.011 * bend * bend;
    if (Math.abs(x - x0) <= 1.75) {
      ty = Math.max(ty, z < 52 ? -1.05 : Math.max(ty + 0.05, -1.05 - 1.95 * Math.min(1, (z - 52) / 8)));
    }
  }
  // Deep lake water cutoff (handled by swimming)
  if (ty < -1.78) return null;
  // Mountain cliff slope limit when live heightfield is loaded
  if (liveHeightAt !== null) {
    const gx = getTerrainHeight(x + 1.2, z) - getTerrainHeight(x - 1.2, z);
    const gz = getTerrainHeight(x, z + 1.2) - getTerrainHeight(x, z - 1.2);
    if (Math.hypot(gx, gz) / 2.4 > 0.92) return null;
  }
  return ty;
}

/**
 * Single source of truth for walkable surfaces across both levels, twin stairs,
 * WC Temple, Secret Vault, Helvetia Courtyard, North Terrace/Pier, South Plaza,
 * and full 360° exterior park/lakeshore/hamlet terrain.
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
  const nearIsland = Math.hypot(x - ISLAND.x, z - ISLAND.z) < 18.5;

  if (isBelow(currentY)) return depotFloor(x, z, pad, doors.rack);

  if (isSwimming(currentY)) {
    if (nearIsland) {
      const ph = pavilionFloor(x, z, pad);
      if (ph !== null && ph + ISLAND.floorY <= -0.95) return ph + ISLAND.floorY;
    }
    if (inOpenLake(x, z, pad * 0.75)) return SWIM_FLOOR_Y;
    if (!leaping) return null;
  }

  // The island in the lake stands apart from everything else
  if (nearIsland) {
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
        const bowlHit = Math.hypot(x - 13.38, z - 20.9) < 0.50 + pad * 0.48;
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
        const hitHalo = Math.abs(x + 14.6) < 0.24 + pad * 0.5 && Math.abs(z - 20.9) < 1.96 + pad * 0.4;
        if (Math.hypot(x + 13.2, z - 20.9) >= 1.25 + pad * 0.6 && !hitHalo) {
          onGround = true;
        }
      }

      // 1d. South Main Portal, Porch, Broad Steps, Monumental Forecourt Plaza & South Gate (zero seams!)
      if (!onGround && southOpen && Math.abs(x) <= 2.36 - pad * 0.45 && z >= 24.0 && z <= 26.5) {
        onGround = true;
      }
      if (!onGround && Math.abs(x) <= 11.0 - pad * 0.5 && z >= 25.45 && z <= 28.05) {
        const hitPier = z >= 25.56 - pad * 0.5 && z <= 26.84 + pad * 0.5
          && [-11.5, -5.2, 5.2, 11.5].some((px) => Math.abs(x - px) < 0.64 + pad * 0.5);
        if (!hitPier) onGround = true;
      }
      if (!onGround && Math.abs(x) <= 11.0 - pad * 0.5 && z >= 28.0 && z <= 30.65) {
        const t = (z - 28.0) / 2.6;
        groundY = -0.60 * Math.max(0, Math.min(1, t));
        onGround = true;
      }
      if (!onGround && Math.abs(x) <= 21.6 - pad * 0.5 && z >= 30.4 && z <= 46.4) {
        const hitCheek = z < 31.15 + pad * 0.4 && Math.abs(Math.abs(x) - 11.4) < 0.22 + pad * 0.5;
        const hitFountain = Math.hypot(x, z - 38.5) < 3.45 + pad * 0.55;
        const hitFir = FIR_STANDS && Math.hypot(x - FIR.x, z - FIR.z) < FIR.girth + pad;
        const hitPlanter = PLAZA_PLANTERS.some(([px, pz, hw, hd]) =>
          Math.abs(x - px) < hw + pad * 0.45 && Math.abs(z - pz) < hd + pad * 0.45);
        const hitBin = [[-9.4, 33.6], [11.2, 36.4]].some(([bx, bz]) => Math.hypot(x - bx, z - bz) < 0.22 + pad * 0.4);
        const hitPole = [[-15.2, 32.0], [15.2, 32.0]].some(([fx, fz]) => Math.hypot(x - fx, z - fz) < 0.09 + pad * 0.35);
        const hitLamp = [[-12.6, 32.0], [13.8, 32.5], [-17.5, 42.5], [17.5, 42.5]].some(([lx, lz]) =>
          Math.abs(x - lx) < 0.18 + pad * 0.4 && Math.abs(z - lz) < 0.18 + pad * 0.4);
        if (!hitCheek && !hitFountain && !hitFir && !hitPlanter && !hitBin && !hitPole && !hitLamp) {
          groundY = -0.60;
          onGround = true;
        }
      }
      // Plaza south border strip (between paved slab and south perimeter wall)
      if (!onGround && z >= 46.2 && z <= 47.85 - pad * 0.5 && Math.abs(x) >= 2.9 && Math.abs(x) <= 21.6 - pad * 0.5) {
        groundY = -1.14;
        onGround = true;
      }

      // Through the gate in the south wall and down to the walk in the park
      if (!onGround && Math.abs(x) <= 2.98 - pad * 0.5 && z >= 45.9 && z <= 49.8) {
        groundY = -0.60 - 0.54 * Math.max(0, Math.min(1, (z - 48.7) / 1.0));
        onGround = true;
      }
      if (!onGround && insideRect(x, z, -1.8, 1.8, 49.4, 62.5, pad * 0.3)) {
        groundY = -1.05;
        onGround = true;
      }

      // During jumps the deck must reach the padded shoreline used by inOpenLake.
      // Otherwise small frame steps get stuck between the deck and swimmable water.
      const lakePad = pad * 0.75;
      const pierEdge = Math.max(2.75, 2.65 + lakePad);
      // 1e. North Lake Terrace, Steps & Wooden Alpine Pier
      if (!onGround && northOpen && Math.abs(x) <= 3.2 - pad * 0.4 && z >= -38.0 && z <= -36.0) {
        onGround = true;
      }
      if (
        !onGround &&
        (leaping
          ? insideRect(x, z, -18.0 - lakePad, 18.0 + lakePad, Math.min(-49.1, -48.95 - lakePad), -37.0, 0)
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
          ? insideRect(x, z, -pierEdge, pierEdge, -64.15 - lakePad, -50.5, 0)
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

      // 4. North Sculpture Apse (full width north of stairs, narrower between twin staircases)
      if (
        !onGround &&
        (insideRect(x, z, -13.85, 13.85, DIMENSIONS.APSE_Z_MIN + 0.55, -22.5, pad) ||
          insideRect(x, z, -DIMENSIONS.APSE_X_HALF, DIMENSIONS.APSE_X_HALF, -22.6, -8.0, pad))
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
        const hitOlive = Math.hypot(x + 33.65, z + 7.2) < 0.72 + pad * 0.4;
        const hitBirch = Math.hypot(x + 38.85, z + 3.9) < 0.65 + pad * 0.4;
        const hitRock = [
          [-32.1, -4.6, 0.48], [-39.8, -8.8, 0.56], [-36.5, -12.4, 0.38],
          [-31.6, -1.6, 0.40], [-40.2, -1.0, 0.44], [-32.9, -3.3, 0.42], [-39.6, -11.2, 0.44],
        ].some(([rx, rz, rr]) => Math.hypot(x - rx, z - rz) < rr + pad * 0.35);
        if (!hitOlive && !hitBirch && !hitRock) {
          onGround = true;
          const inRill = x >= -38.2 && x <= -34.4 && z >= -11.6 && z <= -2.2;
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

      if (onGround && groundY > -0.15 && groundY < 0.5) {
        if (southOpen && z >= 22.9 - pad * 0.4 && z <= 25.3 + pad * 0.4) {
          const leafX = 1.87 + Math.max(0, Math.min(1, (z - 22.96) / 2.29)) * 0.49;
          if (Math.abs(Math.abs(x) - leafX) < 0.12 + pad * 0.45) onGround = false;
        }
        if (onGround && northOpen && z >= -37.05 - pad * 0.4 && z <= -33.85 + pad * 0.4) {
          if (Math.abs(Math.abs(x) - 3.16) < 0.14 + pad * 0.45) onGround = false;
        }
      }

      if (onGround && !blockedByObstacles(x, z, groundY, pad)) {
        return groundY;
      }

      if (!onGround && !nearIsland) {
        const extY = exteriorTerrainHeight(x, z, pad, leaping);
        if (extY !== null) return extY;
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
    ((nz > -21.95 && ax <= DIMENSIONS.APSE_X_HALF - 0.3) || (nz < -26.25 && ax <= 13.5)) &&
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
    nx >= DIMENSIONS.ATRIUM_X_INNER - 0.06 &&
    nx <= DIMENSIONS.ATRIUM_X_OUTER + 0.06 &&
    nz >= DIMENSIONS.ATRIUM_Z_MIN - 0.06 &&
    nz <= DIMENSIONS.ATRIUM_Z_MAX + 0.06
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
  const alreadyInVault = curX < -8.85 && curZ >= 17.1 && curZ <= 24.7;
  const tryStep = (nx: number, nz: number): number | null => {
    const stepDoors = alreadyInVault && !doors.vaultOpen && nx < -8.95 ? { ...doors, vaultOpen: true } : doors;
    const h = getFloorHeight(nx, nz, curY, radius, stepDoors);
    // Swimming directly onto the island pavilion beach / stone quay or gradual mainland beach
    if (swimmingNow) {
      const onIsland = Math.hypot(nx - ISLAND.x, nz - ISLAND.z) < 18.5;
      const onPierWall = Math.abs(nx) < 2.85 && nz > -64.4;
      const onTerraceWall = Math.abs(nx) < 18.3 && nz > -49.3 && nz < -36.8;
      if (onIsland && h !== null && h <= -0.95) return h;
      if (!onIsland && !onPierWall && !onTerraceWall && !inOpenLake(nx, nz, radius * 0.4)) {
        const beachY = getFloorHeight(nx, nz, -1.2, radius, stepDoors);
        if (beachY !== null && beachY <= -1.08 && !isSwimming(beachY)) return beachY;
      }
    }
    // Walking down a gradual beach into open lake water (before dry beach clamp!)
    if (
      !swimmingNow
      && curY <= -1.20
      && !(Math.abs(curX) <= 18.4 && curZ >= -64.5 && curZ <= -36.8)
      && inOpenLake(nx, nz, radius * 0.4)
    ) {
      return SWIM_FLOOR_Y;
    }
    if (h !== null && Math.abs(h - curY) <= 0.75 + EPS) return h;
    // Vaulting out of the Alpensee back onto pier, steps, or terrace (including east/west terrace flanks)
    if (swimmingNow && leaping && nz <= -37.2) {
      const upY = getFloorHeight(nx, nz, 0, radius, { ...doors, jumpOffset: 0.65 });
      if (upY !== null && upY <= 0.05) return upY;
    }
    // Jumping off See-Terrasse onto dry lakeside lawn
    if (
      !swimmingNow
      && curY > -0.2
      && curY < 0.5
      && leaping
      && Math.abs(curX) <= 18.1
      && curZ >= -49.1
      && curZ <= -37.0
      && h !== null
      && h >= -1.55
      && h < -0.75
    ) {
      return h;
    }
    // Jumping up from lakeside lawn onto See-Terrasse
    if (
      !swimmingNow
      && curY >= -1.5
      && curY < -0.7
      && leaping
      && nz >= -48.6
      && nz <= -37.2
      && Math.abs(nx) <= 17.6
    ) {
      const upY = getFloorHeight(nx, nz, 0, radius, { ...doors, jumpOffset: 0.65 });
      if (upY !== null && upY <= 0.05) return upY;
    }
    // Diving over terrace railing, wooden pier, or island shore into the Alpensee
    if (!swimmingNow && curY < 1.5 && leaping && inOpenLake(nx, nz, radius * 0.75)) {
      return SWIM_FLOOR_Y;
    }
    if (leaping && isOpenBalconyDrop(curX, curY, curZ, nx, nz)) {
      const dropY = getFloorHeight(nx, nz, 0, radius, { ...doors, jumpOffset: 0.65 });
      if (dropY !== null) return dropY;
      if (
        nx > DIMENSIONS.ATRIUM_X_INNER - 0.1 &&
        nx < DIMENSIONS.ATRIUM_X_OUTER + 0.1 &&
        nz > DIMENSIONS.ATRIUM_Z_MIN - 0.1 &&
        nz < DIMENSIONS.ATRIUM_Z_MAX + 0.1
      ) {
        return -0.18;
      }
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
  if (Math.hypot(x - ISLAND.x, z - ISLAND.z) < 18.5) {
    const [lx, lz] = toLocal(x, z);
    return Math.abs(lx) < 2.9 && lz > -3.9 && lz < 3.1 ? 'wood' : lz > 10.8 || (Math.abs(lx) < 3.55 && lz < 4.9) ? 'stone' : 'gravel';
  }
  if (isOutsideBuilding(x, z, y)) {
    if (z < -49.5 && Math.abs(x) < 3.0) return 'pier';
    if (
      (Math.abs(x) <= 18.2 && z >= -49.2 && z <= -37.0)
      || (Math.abs(x) <= 22.2 && z >= 25.0 && z <= 48.8)
      || (Math.abs(Math.abs(x) - 25.0) <= 1.55 && z >= 14.7 && z <= 16.3)
    ) {
      return 'stone';
    }
    if (y < -1.48) return 'water';
    const onSideWalk = Math.abs(Math.abs(x) - 25.0) <= 1.7 && z > 16.3 && z <= 49.2;
    const onSouthProm = z >= 49.0 && z <= 91.5 && Math.abs(x + 0.011 * Math.max(0, z - 62) ** 2) <= 1.85;
    const onDripStrip = Math.abs(x) >= 17.5 && Math.abs(x) <= 55.4 && z >= -29.4 && z <= 15.6;
    const onBeach = y < -1.20 && z < -28;
    if (onSideWalk || onSouthProm || onDripStrip || onBeach) return 'gravel';
    return 'grass';
  }
  if (x >= DIMENSIONS.ATRIUM_X_INNER && x <= DIMENSIONS.ATRIUM_X_OUTER && z >= DIMENSIONS.ATRIUM_Z_MIN && z <= DIMENSIONS.ATRIUM_Z_MAX && y < 1.5) {
    return 'water';
  }
  const rRot = Math.hypot(x, z);
  if (y < 1.5 && rRot <= DIMENSIONS.ROTUNDA_POOL_R && rRot >= DIMENSIONS.ROTUNDA_ISLAND_R) {
    return 'water';
  }
  if (x >= -41.8 && x <= -30.2 && z >= -12.8 && z <= 0.8 && y < 2.0) {
    const inRill = x >= -38.2 && x <= -34.4 && z >= -11.6 && z <= -2.2;
    return inRill ? 'water' : 'gravel';
  }
  if (!isOutsideBuilding(x, z, y) && x < -18 && y < 11) return 'wood';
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
  if (Math.hypot(x - ISLAND.x, z - ISLAND.z) < 18.5) {
    return { id: 'pavilion', wing: 'terrace', title: 'Seepavillon', subtitle: 'Insel im Alpensee · Bild des Tages', floor: 0 };
  }
  if (isOutsideBuilding(x, z, y)) {
    if (Math.abs(x) <= 18.2 && z <= -37.1 && z >= -49.2) {
      return { id: 'terrace', wing: 'terrace', title: 'See-Terrasse', subtitle: 'Außenbereich · Alpenpanorama', floor: 0 };
    }
    if (Math.abs(x) <= 3.0 && z < -49.2 && z >= -64.5) {
      return { id: 'terrace', wing: 'terrace', title: 'Holzsteg am Alpensee', subtitle: 'Außenbereich · Alpenpanorama', floor: 0 };
    }
    if (inOpenLake(x, z, 0) || (z < -64.5 && y < -0.82 && Math.abs(x) < 65 && getTerrainHeight(x, z) < -1.45)) {
      return { id: 'lake', wing: 'terrace', title: 'Alpensee', subtitle: 'Überfahrt · Blick auf Nordkette & Insel', floor: 0 };
    }
    if (Math.abs(x) <= 22.5 && z >= 25.2 && z <= 48.8) {
      return { id: 'plaza', wing: 'plaza', title: 'Süd-Vorplatz', subtitle: 'Außenbereich · Hauptfassade & Brunnen', floor: 0 };
    }
    if (z < -150) {
      return { id: 'hamlet', wing: 'terrace', title: 'Alpendörfchen am Nordufer', subtitle: 'Außenbereich · Kapelle, Chalets & Seeufer', floor: 0 };
    }
    if (z < -28.6) {
      return { id: 'lakeshore', wing: 'terrace', title: 'Seeufer am Alpensee', subtitle: 'Außenbereich · Kiesstrand & Uferwiese', floor: 0 };
    }
    return { id: 'park', wing: 'plaza', title: 'Museumspark', subtitle: 'Außenbereich · Wiesen, Kieswege & Alpenblick', floor: 0 };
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
  const ax = Math.abs(x);
  const salonIndex = z >= -2.0
    ? (ax < 35.8 ? 0 : 1)
    : ax < 35.8
      ? 4
      : (z < -21.4 || (ax < 41.5 && z < -16.0))
        ? 3
        : 2;
  const bestCat = CATEGORIES.find((c) => c.wing === wing && c.floor === floor && c.salonIndex === salonIndex) ?? CATEGORIES[0];

  return {
    id: `cat-${bestCat.id}`,
    wing,
    title: bestCat.name,
    subtitle: `${wing === 'helvetia' ? 'Helvetia' : 'Oneiric'} · ${floor === 0 ? 'EG' : 'OG'}`,
    floor,
    category: bestCat.id,
  };
}
