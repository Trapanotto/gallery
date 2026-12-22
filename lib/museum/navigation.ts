import {
  DIMENSIONS,
  PARTITION_WALLS,
  SCULPTURES,
  BENCHES,
  VITRINES,
  LECTERNS,
  CATEGORIES,
} from './architecture-spec.ts';

export interface ZoneInfo {
  id: string;
  wing: 'entry' | 'rotunda' | 'apse' | 'helvetia' | 'oneiric' | 'skybridge';
  title: string;
  subtitle: string;
  floor: 0 | 1;
  category?: number;
}

const EPS = 0.02;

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
 * Single source of truth for walkable surfaces across both levels and twin stairs.
 * Returns floor Y height in meters, or null if blocked / non-walkable.
 */
export function getFloorHeight(x: number, z: number, currentY = 0, radius = 0.0): number | null {
  const pad = Math.max(0, radius);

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

      // South Entry Archway connecting Portico to Rotunda
      if (
        !onGround &&
        Math.abs(x) <= DIMENSIONS.ENTRY_ARCH_HALF_W - pad &&
        z >= 14.8 &&
        z <= 17.5
      ) {
        onGround = true;
      }

      // 2. Rotunda Ground Floor (outside reflecting pool curb)
      const rDist = Math.hypot(x, z);
      if (
        !onGround &&
        rDist <= DIMENSIONS.ROTUNDA_OUTER_R - 0.35 - pad &&
        rDist >= DIMENSIONS.ROTUNDA_POOL_CURB_R + pad * 0.85
      ) {
        onGround = true;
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

      // 5. West (Helvetia) & East (Oneiric) Ground Floor Rings (excluding glass courtyard / mirror pool)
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
        if (!inAtrium) onGround = true;
      }

      if (onGround && !blockedByObstacles(x, z, 0, pad)) {
        return DIMENSIONS.GROUND_Y;
      }
    } else {
      // LEVEL 1: Upper Mezzanine (y = 5.6)
      if (currentY < DIMENSIONS.MEZZ_Y - 2.1 && stairY === null) continue;

      let onMezz = false;
      const ax = Math.abs(x);

      // 1. North Skybridge (connecting top of both stairs, West Upper, East Upper)
      if (
        insideRect(
          x,
          z,
          -DIMENSIONS.SKYBRIDGE_X_HALF - 0.5,
          DIMENSIONS.SKYBRIDGE_X_HALF + 0.5,
          DIMENSIONS.SKYBRIDGE_Z_MIN,
          DIMENSIONS.SKYBRIDGE_Z_MAX,
          pad,
        )
      ) {
        onMezz = true;
      }

      // 2. Rotunda South Mezzanine Balcony (ring wrapping around south half of Rotunda)
      const rDist = Math.hypot(x, z);
      if (
        !onMezz &&
        z >= DIMENSIONS.ROTUNDA_MEZZ_Z_CUT + pad * 0.5 &&
        rDist >= DIMENSIONS.ROTUNDA_MEZZ_INNER_R + pad &&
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

      // 4. Helvetia & Oneiric Upper Mezzanine Rings (excluding inner glass courtyard / mirror atrium)
      if (
        !onMezz &&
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
        if (!inAtrium) onMezz = true;
      }

      if (onMezz && !blockedByObstacles(x, z, DIMENSIONS.MEZZ_Y, pad)) {
        return DIMENSIONS.MEZZ_Y;
      }
    }
  }

  return null;
}

/**
 * Smooth collision-sliding movement across both levels and staircases.
 */
export function resolveMovement(
  curX: number,
  curY: number,
  curZ: number,
  nextX: number,
  nextZ: number,
  radius = DIMENSIONS.PLAYER_RADIUS,
): { x: number; y: number; z: number } {
  const full = getFloorHeight(nextX, nextZ, curY, radius);
  if (full !== null && Math.abs(full - curY) <= 0.75 + EPS) {
    return { x: nextX, y: full, z: nextZ };
  }

  const slideX = getFloorHeight(nextX, curZ, curY, radius);
  if (slideX !== null && Math.abs(slideX - curY) <= 0.75 + EPS) {
    return { x: nextX, y: slideX, z: curZ };
  }

  const slideZ = getFloorHeight(curX, nextZ, curY, radius);
  if (slideZ !== null && Math.abs(slideZ - curY) <= 0.75 + EPS) {
    return { x: curX, y: slideZ, z: nextZ };
  }

  return { x: curX, y: curY, z: curZ };
}

export function getCurrentZone(x: number, y: number, z: number): ZoneInfo {
  const floor: 0 | 1 = y >= DIMENSIONS.MEZZ_Y * 0.55 ? 1 : 0;

  if (floor === 1 && z >= DIMENSIONS.SKYBRIDGE_Z_MIN - 0.5 && z <= DIMENSIONS.SKYBRIDGE_Z_MAX + 0.5 && Math.abs(x) <= 18.2) {
    return { id: 'skybridge', wing: 'skybridge', title: 'Alpen-Skybridge', subtitle: 'Mezzanin · Panoramabrücke', floor: 1 };
  }

  if (z >= 15.8 && Math.abs(x) <= 9.0) {
    return { id: 'entry', wing: 'entry', title: 'Eingangshalle', subtitle: 'Kunsthalle Trapanotto', floor: 0 };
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
