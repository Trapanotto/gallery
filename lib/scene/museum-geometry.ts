import { GeometryBuilder, assignBoxProjectedUV2 } from '../engine/geometry.ts';
import { m4 } from '../engine/math.ts';
import { DIMENSIONS, PARTITION_WALLS, BENCHES, VITRINES, LECTERNS } from '../museum/architecture-spec.ts';

export type ArchBucketKey =
  | 'travertine'
  | 'travertineDark'
  | 'travertineFloor'
  | 'concrete'
  | 'parquet'
  | 'basaltFloor'
  | 'slate'
  | 'plasterWarm'
  | 'plasterDark'
  | 'brass'
  | 'bronze'
  | 'bronzeDark'
  | 'warmCove'
  | 'coolCove'
  | 'skylightGlow'
  | 'louverOak'
  | 'gravel'
  | 'pierWood'
  | 'glass'
  | 'ceramic';

export interface ArchBucket {
  key: ArchBucketKey;
  builder: GeometryBuilder;
  albedoRGB: [number, number, number];
  emissiveRGB: [number, number, number];
  isOpaqueGI: boolean;
}

const BUCKET_META: Record<ArchBucketKey, { albedo: [number, number, number]; emissive: [number, number, number]; gi: boolean }> = {
  travertine: { albedo: [0.80, 0.76, 0.69], emissive: [0, 0, 0], gi: true },
  travertineDark: { albedo: [0.58, 0.54, 0.49], emissive: [0, 0, 0], gi: true },
  travertineFloor: { albedo: [0.76, 0.73, 0.67], emissive: [0, 0, 0], gi: true },
  concrete: { albedo: [0.68, 0.65, 0.60], emissive: [0, 0, 0], gi: true },
  parquet: { albedo: [0.62, 0.47, 0.32], emissive: [0, 0, 0], gi: true },
  basaltFloor: { albedo: [0.16, 0.17, 0.20], emissive: [0, 0, 0], gi: true },
  slate: { albedo: [0.22, 0.24, 0.28], emissive: [0, 0, 0], gi: true },
  plasterWarm: { albedo: [0.88, 0.85, 0.80], emissive: [0, 0, 0], gi: true },
  plasterDark: { albedo: [0.14, 0.16, 0.20], emissive: [0, 0, 0], gi: true },
  brass: { albedo: [0.78, 0.62, 0.34], emissive: [0, 0, 0], gi: true },
  bronze: { albedo: [0.56, 0.42, 0.24], emissive: [0, 0, 0], gi: true },
  bronzeDark: { albedo: [0.14, 0.12, 0.11], emissive: [0, 0, 0], gi: true },
  warmCove: { albedo: [1, 0.88, 0.68], emissive: [1.4, 1.05, 0.58], gi: true },
  coolCove: { albedo: [0.88, 0.94, 1.0], emissive: [0.85, 0.95, 1.15], gi: true },
  skylightGlow: { albedo: [0.95, 0.97, 1.0], emissive: [1.1, 1.2, 1.35], gi: true },
  louverOak: { albedo: [0.64, 0.50, 0.34], emissive: [0, 0, 0], gi: true },
  gravel: { albedo: [0.58, 0.57, 0.54], emissive: [0, 0, 0], gi: true },
  pierWood: { albedo: [0.42, 0.32, 0.22], emissive: [0, 0, 0], gi: false },
  glass: { albedo: [0.85, 0.92, 0.95], emissive: [0, 0, 0], gi: false },
  ceramic: { albedo: [0.95, 0.93, 0.89], emissive: [0, 0, 0], gi: true },
};

/**
 * Pure TypeScript CAD-grade Kunsthalle Trapanotto Edition IV Architecture Builder.
 * Zero Three.js / Zero WebGL dependencies — runs in both browser AND Node (for Rust GI baking!).
 */
export function buildMuseumGeometry(): Map<ArchBucketKey, ArchBucket> {
  const buckets = new Map<ArchBucketKey, ArchBucket>();
  const B = (k: ArchBucketKey): GeometryBuilder => {
    let entry = buckets.get(k);
    if (!entry) {
      const m = BUCKET_META[k];
      entry = { key: k, builder: new GeometryBuilder(), albedoRGB: m.albedo, emissiveRGB: m.emissive, isOpaqueGI: m.gi };
      buckets.set(k, entry);
    }
    return entry.builder;
  };

  const H = DIMENSIONS.WING_UPPER_HEIGHT;
  const EH = DIMENSIONS.ENTRY_HEIGHT;

  // 1. GRAND ENTRY PORTICO (beveled stone piers, inlaid brass carpet, coffered warm ceiling)
  B('basaltFloor').addBox(17.4, 0.3, 9.0, 0, -0.158, 21.0, 0.35);
  B('travertineFloor').addBox(6.6, 0.012, 9.2, 0, -0.002, 20.8, 0.28);
  for (const sx of [-3.35, 3.35]) B('brass').addBox(0.08, 0.014, 9.0, sx, 0.0, 20.8, 0.5);
  B('travertineDark').addBox(17.8, 0.4, 10.0, 0, EH + 0.2, 20.6, 0.25);
  for (const cz of [18.5, 21.8]) B('warmCove').addBox(11.0, 0.06, 0.14, 0, EH - 0.02, cz, 0.5);
  for (const s of [-1, 1]) {
    B('travertine').addBox(0.55, EH, 3.4, s * 8.6, EH / 2, 17.7, 0.22, 0.025);
    B('travertine').addBox(0.55, EH, 3.4, s * 8.6, EH / 2, 23.5, 0.22, 0.025);
    B('travertine').addBox(0.55, 2.0, 2.4, s * 8.6, 4.6, 20.6, 0.22, 0.02);
  }
  // South entrance wall split around openable double doors
  B('travertineDark').addBox(6.4, EH, 0.6, -5.6, EH / 2, 25.3, 0.22, 0.025);
  B('travertineDark').addBox(6.4, EH, 0.6, 5.6, EH / 2, 25.3, 0.22, 0.025);
  B('travertineDark').addBox(4.8, 1.4, 0.6, 0, 4.9, 25.3, 0.22, 0.02);
  for (const sx of [-6.5, -5.0, 5.0, 6.5]) B('travertineDark').addBox(0.75, EH, 0.85, sx, EH / 2, 16.5, 0.25, 0.03);
  B('travertine').addBox(17.6, 1.15, 0.72, 0, 5.02, 16.38, 0.22, 0.025);

  // 2. PANTHEON OCULUS ROTUNDA
  B('travertineFloor').addRingXZ(DIMENSIONS.ROTUNDA_POOL_R, DIMENSIONS.ROTUNDA_OUTER_R + 0.5, 64, 0, 0, 0, 0.16);
  B('brass').addRingXZ(8.6, 8.69, 64, 0, 0.008, 0, 0.5);
  B('brass').addRingXZ(12.22, 12.30, 64, 0, 0.008, 0, 0.5);

  // Faceted curved drum wall (zero coplanar overlap!)
  const segCount = 48;
  const segArc = (2 * Math.PI * DIMENSIONS.ROTUNDA_OUTER_R) / segCount;
  for (let i = 0; i < segCount; i++) {
    const angle = (i + 0.5) * ((2 * Math.PI) / segCount);
    const rSeg = DIMENSIONS.ROTUNDA_OUTER_R + (i % 2) * 0.004;
    const cx = Math.cos(angle) * rSeg;
    const cz = Math.sin(angle) * rSeg;
    const rotY = -angle + Math.PI / 2;
    const isSouth = cz > 10 && Math.abs(cx) < DIMENSIONS.ENTRY_ARCH_HALF_W + 0.25;
    const isWing = Math.abs(cx) > 12 && Math.abs(cz) < DIMENSIONS.WING_PORTAL_HALF_Z + 0.25;
    const isNorth = cz < -6 && Math.abs(cx) < 14.0;
    if (!isSouth && !isWing && !isNorth) {
      B('travertine').addRotatedBox(segArc + 0.06, DIMENSIONS.MEZZ_Y, 0.65, cx, DIMENSIONS.MEZZ_Y / 2, cz, rotY, 0.22);
    }
    if (!isWing && !isNorth) {
      B('travertine').addRotatedBox(segArc + 0.06, DIMENSIONS.ROTUNDA_SPRING_Y - DIMENSIONS.MEZZ_Y, 0.65, cx, (DIMENSIONS.MEZZ_Y + DIMENSIONS.ROTUNDA_SPRING_Y) / 2, cz, rotY, 0.22);
    }
    if (isSouth) B('travertineDark').addRotatedBox(segArc + 0.06, 1.0, 0.65, cx, 5.1, cz, rotY, 0.22);
    if (isWing) {
      B('travertineDark').addRotatedBox(segArc + 0.06, 0.55, 0.72, cx, 5.55, cz, rotY, 0.22);
      B('travertineDark').addRotatedBox(segArc + 0.06, 0.85, 0.72, cx, 10.98, cz, rotY, 0.22);
    }
  }

  // Cornice & warm dome cove ring
  B('travertineDark').addTorus(DIMENSIONS.ROTUNDA_OUTER_R - 0.32, 0.28, 12, 64, 0, DIMENSIONS.ROTUNDA_SPRING_Y, 0);
  B('warmCove').addTorus(DIMENSIONS.ROTUNDA_OUTER_R - 0.55, 0.08, 8, 64, 0, DIMENSIONS.ROTUNDA_SPRING_Y - 0.16, 0);

  // 16 Monumental 3D 24-Flute Limestone Columns with chamfered plinth, Attic torus & brass necking!
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
    const cx = Math.cos(a) * DIMENSIONS.ROTUNDA_COLUMN_R;
    const cz = Math.sin(a) * DIMENSIONS.ROTUNDA_COLUMN_R;
    if (cz > 11.5 && Math.abs(cx) < 5.0) continue;
    if (Math.abs(cz) < 4.6 && Math.abs(cx) > 10.5) continue;
    if (cz < -9.2 && Math.abs(cx) < 13.8) continue;

    B('travertine').addBox(1.36, 0.34, 1.36, cx, 0.17, cz, 0.35, 0.03);
    B('travertine').addTorus(0.60, 0.075, 10, 28, cx, 0.40, cz);
    B('travertineDark').addCylinder(0.55, 0.59, 0.14, 28, cx, 0.51, cz);
    B('brass').addTorus(0.54, 0.042, 8, 28, cx, 0.62, cz);
    B('travertine').addFlutedShaft(0.45, 0.52, DIMENSIONS.ROTUNDA_SPRING_Y - 1.35, 24, cx, 0.66 + (DIMENSIONS.ROTUNDA_SPRING_Y - 1.35) / 2, cz);
    B('brass').addTorus(0.48, 0.04, 8, 28, cx, DIMENSIONS.ROTUNDA_SPRING_Y - 0.64, cz);
    B('travertine').addCylinder(0.64, 0.46, 0.20, 28, cx, DIMENSIONS.ROTUNDA_SPRING_Y - 0.44, cz);
    B('travertineDark').addBox(1.42, 0.28, 1.42, cx, DIMENSIONS.ROTUNDA_SPRING_Y - 0.22, cz, 0.35, 0.03);
  }

  // Coffered Pantheon Dome + curved radial ribs + Oculus compression ring & spokes
  const domeRings = 6;
  const domeMeridians = 48;
  for (let r = 0; r < domeRings; r++) {
    const t0 = r / domeRings, t1 = (r + 1) / domeRings;
    const rad0 = DIMENSIONS.ROTUNDA_OUTER_R + 0.15 + (DIMENSIONS.ROTUNDA_OCULUS_R - (DIMENSIONS.ROTUNDA_OUTER_R + 0.15)) * (t0 * 0.9 + t0 * t0 * 0.1);
    const rad1 = DIMENSIONS.ROTUNDA_OUTER_R + 0.15 + (DIMENSIONS.ROTUNDA_OCULUS_R - (DIMENSIONS.ROTUNDA_OUTER_R + 0.15)) * (t1 * 0.9 + t1 * t1 * 0.1);
    const y0 = DIMENSIONS.ROTUNDA_SPRING_Y + Math.sin(t0 * Math.PI * 0.5) * DIMENSIONS.ROTUNDA_DOME_HEIGHT;
    const y1 = DIMENSIONS.ROTUNDA_SPRING_Y + Math.sin(t1 * Math.PI * 0.5) * DIMENSIONS.ROTUNDA_DOME_HEIGHT;
    B('concrete').addCylinder(rad1, rad0, y1 - y0, domeMeridians, 0, (y0 + y1) / 2, 0, { openEnded: true, inward: true, uvScaleX: 6, uvScaleY: 1.5 });
    B('travertineDark').addCylinder(rad1 + 0.42, rad0 + 0.42, y1 - y0, domeMeridians, 0, (y0 + y1) / 2, 0, { openEnded: true, inward: false, uvScaleX: 6, uvScaleY: 1.5 });
    B('travertineDark').addTorus((rad0 + rad1) * 0.5 - 0.08, 0.24 - r * 0.03, 6, domeMeridians, 0, y0 + 0.05, 0);
  }
  for (let m = 0; m < domeMeridians; m++) {
    const a = (m / domeMeridians) * Math.PI * 2;
    const pts: Array<[number, number, number]> = [];
    for (let s = 0; s <= 10; s++) {
      const t = s / 10;
      const rad = DIMENSIONS.ROTUNDA_OUTER_R - 0.14 + (DIMENSIONS.ROTUNDA_OCULUS_R - (DIMENSIONS.ROTUNDA_OUTER_R - 0.14)) * (t * 0.9 + t * t * 0.1);
      pts.push([Math.cos(a) * rad, DIMENSIONS.ROTUNDA_SPRING_Y + Math.sin(t * Math.PI * 0.5) * DIMENSIONS.ROTUNDA_DOME_HEIGHT, Math.sin(a) * rad]);
    }
    B('travertineDark').addTube(pts, 0.16, 6);
  }
  const oculusY = DIMENSIONS.ROTUNDA_SPRING_Y + DIMENSIONS.ROTUNDA_DOME_HEIGHT;
  B('bronzeDark').addTorus(DIMENSIONS.ROTUNDA_OCULUS_R, 0.34, 12, 48, 0, oculusY, 0);
  B('brass').addTorus(DIMENSIONS.ROTUNDA_OCULUS_R - 0.18, 0.06, 8, 48, 0, oculusY - 0.24, 0);
  for (let i = 0; i < 6; i++) B('bronzeDark').addRotatedBox(DIMENSIONS.ROTUNDA_OCULUS_R * 2, 0.16, 0.07, 0, oculusY + 0.1, 0, (i / 6) * Math.PI);

  // Rotunda Pool coping, pebble basin & central Armillary island
  B('gravel').addCylinder(DIMENSIONS.ROTUNDA_POOL_R + 0.05, DIMENSIONS.ROTUNDA_POOL_R + 0.05, 0.38, 48, 0, -0.25, 0);
  B('travertine').addTorus((DIMENSIONS.ROTUNDA_POOL_R + DIMENSIONS.ROTUNDA_POOL_CURB_R) / 2, 0.34, 18, 64, 0, 0.14, 0, 0.56);
  B('basaltFloor').addTorus(DIMENSIONS.ROTUNDA_POOL_R - 0.02, 0.06, 8, 64, 0, -0.02, 0);
  B('travertine').addCylinder(DIMENSIONS.ROTUNDA_ISLAND_R, DIMENSIONS.ROTUNDA_ISLAND_R + 0.24, 0.48, 56, 0, -0.02, 0);
  B('brass').addTorus(DIMENSIONS.ROTUNDA_ISLAND_R - 0.04, 0.032, 8, 56, 0, 0.22, 0);

  // South Mezzanine Balcony Arc (slab + brass handrail + glass spider clamps)
  const mezzHalf = Math.acos(Math.max(-1, Math.min(1, DIMENSIONS.ROTUNDA_MEZZ_Z_CUT / DIMENSIONS.ROTUNDA_MEZZ_INNER_R)));
  const bSegs = 32;
  const railPts: Array<[number, number, number]> = [];
  for (let i = 0; i < bSegs; i++) {
    const a0 = -mezzHalf + (i / bSegs) * mezzHalf * 2;
    const a1 = -mezzHalf + ((i + 1) / bSegs) * mezzHalf * 2;
    const r0 = DIMENSIONS.ROTUNDA_MEZZ_INNER_R, r1 = DIMENSIONS.ROTUNDA_OUTER_R + 0.12;
    const yTop = DIMENSIONS.MEZZ_Y, yBot = DIMENSIONS.MEZZ_Y - 0.36;
    const p0: [number, number, number] = [Math.sin(a0) * r0, yTop, Math.cos(a0) * r0];
    const p1: [number, number, number] = [Math.sin(a1) * r0, yTop, Math.cos(a1) * r0];
    const p2: [number, number, number] = [Math.sin(a1) * r1, yTop, Math.cos(a1) * r1];
    const p3: [number, number, number] = [Math.sin(a0) * r1, yTop, Math.cos(a0) * r1];
    B('travertineDark').addFace(p0, p1, p2, p3, [0, 1, 0], 0, 0, 1, 1);
    B('travertineDark').addFace([p3[0], yBot, p3[2]], [p2[0], yBot, p2[2]], [p1[0], yBot, p1[2]], [p0[0], yBot, p0[2]], [0, -1, 0], 0, 0, 1, 1);
    B('travertineDark').addFace([p0[0], yBot, p0[2]], [p1[0], yBot, p1[2]], p1, p0, [-Math.sin((a0 + a1) / 2), 0, -Math.cos((a0 + a1) / 2)], 0, 0, 1, 0.25);
    railPts.push([Math.sin(a0) * (r0 + 0.08), DIMENSIONS.MEZZ_Y + 1.06, Math.cos(a0) * (r0 + 0.08)]);
    if (i % 4 === 0) B('bronzeDark').addBox(0.055, 1.06, 0.055, p0[0] + Math.sin(a0) * 0.08, DIMENSIONS.MEZZ_Y + 0.53, p0[2] + Math.cos(a0) * 0.08);
    if (i === bSegs - 1) railPts.push([Math.sin(a1) * (r0 + 0.08), DIMENSIONS.MEZZ_Y + 1.06, Math.cos(a1) * (r0 + 0.08)]);
  }
  B('brass').addTube(railPts, 0.042, 8);

  // 3. NORTH APSE, TWIN MONOLITHIC STAIRCASES, SKYBRIDGE & ALPINE WINDOW
  B('travertineFloor').addBox(30.4, 0.3, 27.6, 0, -0.158, -24.2, 0.22);
  for (const sx of [-2.4, 2.4]) B('brass').addBox(0.06, 0.012, 26.8, sx, 0.0, -24.0, 0.5);
  for (const s of [-1, 1]) {
    B('travertine').addBox(0.55, DIMENSIONS.APSE_HEIGHT, 12.4, s * 14.3, DIMENSIONS.APSE_HEIGHT / 2, -31.8, 0.22, 0.02);
    B('travertine').addBox(0.75, DIMENSIONS.APSE_HEIGHT + 0.5, 17.5, s * 14.3, (DIMENSIONS.APSE_HEIGHT + 0.5) / 2, -16.8, 0.22, 0.02);
  }
  B('concrete').addBox(30.0, 0.6, 21.8, 0, DIMENSIONS.APSE_HEIGHT + 0.3, -26.8, 0.18);
  for (const bz of [-17.5, -22.0, -26.5, -31.0, -35.5]) B('travertineDark').addBox(29.0, 0.55, 0.55, 0, DIMENSIONS.APSE_HEIGHT - 0.28, bz, 0.25, 0.02);

  // North Alpine Curtain Wall (split cleanly around openable terrace door x in [-3.2, +3.2], y < 4.4)
  B('glass').addBox(7.0, 13.0, 0.04, -6.7, 6.6, DIMENSIONS.APSE_Z_MIN);
  B('glass').addBox(7.0, 13.0, 0.04, 6.7, 6.6, DIMENSIONS.APSE_Z_MIN);
  B('glass').addBox(6.4, 8.6, 0.04, 0, 8.7, DIMENSIONS.APSE_Z_MIN);
  for (const sx of [-11.8, 11.8]) B('travertineDark').addBox(4.8, DIMENSIONS.APSE_HEIGHT, 1.2, sx, DIMENSIONS.APSE_HEIGHT / 2, DIMENSIONS.APSE_Z_MIN, 0.22, 0.03);
  for (const mx of [-9.6, -6.4, -3.2, 3.2, 6.4, 9.6]) B('bronzeDark').addBox(0.14, 13.2, 0.26, mx, 6.6, DIMENSIONS.APSE_Z_MIN);
  for (const my of [4.4, 8.8, 13.1]) B('bronzeDark').addBox(20.4, 0.16, 0.21, 0, my, DIMENSIONS.APSE_Z_MIN);

  // Twin Extruded Staircases (zero Z-fighting!)
  for (const s of [-1, 1]) {
    const cx = s * ((DIMENSIONS.STAIR_X_INNER + DIMENSIONS.STAIR_X_OUTER) / 2);
    const stairW = DIMENSIONS.STAIR_X_OUTER - DIMENSIONS.STAIR_X_INNER;
    const run = DIMENSIONS.STAIR_Z_START - DIMENSIONS.STAIR_Z_END;
    B('travertineDark').addStaircase(DIMENSIONS.STAIR_STEPS, stairW, run, DIMENSIONS.MEZZ_Y, cx, DIMENSIONS.STAIR_Z_START);
    for (let i = 0; i < DIMENSIONS.STAIR_STEPS; i++) {
      const sy = ((i + 1) * DIMENSIONS.MEZZ_Y) / DIMENSIONS.STAIR_STEPS;
      const sz = DIMENSIONS.STAIR_Z_START - (i + 0.5) * (run / DIMENSIONS.STAIR_STEPS);
      B('brass').addBox(stairW - 0.12, 0.022, 0.045, cx, sy + 0.008, sz + (run / DIMENSIONS.STAIR_STEPS) * 0.44);
    }
    const innerX = s * (DIMENSIONS.STAIR_X_INNER + 0.08);
    B('brass').addTube([[innerX, 1.06, DIMENSIONS.STAIR_Z_START - 0.15], [innerX, DIMENSIONS.MEZZ_Y + 1.06, DIMENSIONS.STAIR_Z_END + 0.1]], 0.042, 8);
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      B('bronzeDark').addBox(0.055, 1.04, 0.055, innerX, 0.5 + t * DIMENSIONS.MEZZ_Y, DIMENSIONS.STAIR_Z_START - 0.15 - t * run);
    }
  }

  // Skybridge
  B('travertineDark').addBox(DIMENSIONS.SKYBRIDGE_X_HALF * 2, 0.42, 4.2, 0, DIMENSIONS.MEZZ_Y - 0.21, -24.1, 0.25, 0.02);
  B('parquet').addBox(DIMENSIONS.SKYBRIDGE_X_HALF * 2 - 0.5, 0.026, 3.8, 0, DIMENSIONS.MEZZ_Y + 0.015, -24.1, 0.35);
  B('brass').addBox(20.6, 0.06, 0.09, 0, DIMENSIONS.MEZZ_Y + 1.08, -22.05);
  B('glass').addBox(20.6, 1.0, 0.03, 0, DIMENSIONS.MEZZ_Y + 0.54, -22.05);
  B('brass').addBox(DIMENSIONS.SKYBRIDGE_X_HALF * 2 - 0.6, 0.06, 0.09, 0, DIMENSIONS.MEZZ_Y + 1.08, -26.15);
  B('glass').addBox(DIMENSIONS.SKYBRIDGE_X_HALF * 2 - 0.6, 1.0, 0.03, 0, DIMENSIONS.MEZZ_Y + 0.54, -26.15);

  // 4. EAST & WEST WINGS (exact non-overlapping slabs, real herringbone parquet / Valser slate!)
  for (const wing of ['helvetia', 'oneiric'] as const) {
    const s = wing === 'helvetia' ? -1 : 1;
    const isDark = wing === 'oneiric';
    const fKey: ArchBucketKey = isDark ? 'basaltFloor' : 'parquet';
    const wKey: ArchBucketKey = isDark ? 'plasterDark' : 'plasterWarm';
    const cKey: ArchBucketKey = isDark ? 'warmCove' : 'coolCove';
    const tKey: ArchBucketKey = isDark ? 'brass' : 'bronzeDark';
    const cx = s * 36.0;

    // Ground floor (non-overlapping bands around 12×14m Atrium!)
    B(fKey).addBox(36.0, 0.3, 15.0, cx, -0.15, -20.5, 0.25);
    B(fKey).addBox(36.0, 0.3, 13.0, cx, -0.15, 7.5, 0.25);
    B(fKey).addBox(12.0, 0.3, 14.0, s * 48.0, -0.15, -6.0, 0.25);
    B(fKey).addBox(12.0, 0.3, 14.0, s * 24.0, -0.15, -6.0, 0.25);

    // Mezzanine floor & clean plaster soffit
    B(fKey).addBox(36.0, 0.16, 15.0, cx, DIMENSIONS.MEZZ_Y - 0.08, -20.5, 0.25);
    B(fKey).addBox(36.0, 0.16, 13.0, cx, DIMENSIONS.MEZZ_Y - 0.08, 7.5, 0.25);
    B(fKey).addBox(12.0, 0.16, 14.0, s * 48.0, DIMENSIONS.MEZZ_Y - 0.08, -6.0, 0.25);
    B(fKey).addBox(12.0, 0.16, 14.0, s * 24.0, DIMENSIONS.MEZZ_Y - 0.08, -6.0, 0.25);
    B(wKey).addBox(36.0, 0.24, 15.0, cx, DIMENSIONS.MEZZ_Y - 0.28, -20.5, 0.25);
    B(wKey).addBox(36.0, 0.24, 13.0, cx, DIMENSIONS.MEZZ_Y - 0.28, 7.5, 0.25);
    B(wKey).addBox(12.0, 0.24, 14.0, s * 48.0, DIMENSIONS.MEZZ_Y - 0.28, -6.0, 0.25);
    B(wKey).addBox(12.0, 0.24, 14.0, s * 24.0, DIMENSIONS.MEZZ_Y - 0.28, -6.0, 0.25);

    // Outer & inner walls
    B(wKey).addBox(36.8, H, 0.48, cx, H / 2, DIMENSIONS.WING_Z_MIN, 0.2);
    B(wKey).addBox(36.8, H, 0.48, cx, H / 2, DIMENSIONS.WING_Z_MAX, 0.2);
    B(wKey).addBox(0.48, H, 42.8, s * DIMENSIONS.WING_X_OUTER, H / 2, -7.0, 0.2);
    B(wKey).addBox(0.48, H, 9.4, s * DIMENSIONS.WING_X_INNER, H / 2, 9.3, 0.2);
    B(wKey).addBox(0.48, H, 17.4, s * DIMENSIONS.WING_X_INNER, H / 2, -13.3, 0.2);
    B(wKey).addBox(0.48, DIMENSIONS.MEZZ_Y, 6.2, s * DIMENSIONS.WING_X_INNER, DIMENSIONS.MEZZ_Y / 2, -25.0, 0.2);

    // Portal jambs & exterior return cladding
    const jKey: ArchBucketKey = isDark ? 'travertineDark' : 'travertine';
    for (const pz of [-4.72, 4.72]) {
      B(jKey).addBox(3.8, H + 0.8, 0.78, s * 16.9, (H + 0.8) / 2, pz, 0.22, 0.025);
      B('brass').addBox(0.14, H, 0.08, s * 15.55, H / 2, pz + (pz > 0 ? -0.38 : 0.38));
    }
    for (const bz of [-9.35, 9.35]) B(jKey).addBox(4.8, H + 1.4, 8.4, s * 16.6, (H + 1.4) / 2, bz, 0.22);
    B(isDark ? 'basaltFloor' : 'travertineDark').addBox(5.2, 0.8, 12.0, s * 16.8, H + 0.4, 0);
    B(isDark ? 'basaltFloor' : 'travertineFloor').addBox(3.2, 0.3, 9.8, s * 17.0, -0.158, 0, 0.3);
    B(isDark ? 'basaltFloor' : 'travertineFloor').addBox(3.2, 0.4, 9.8, s * 17.0, DIMENSIONS.MEZZ_Y - 0.208, 0, 0.3);

    // Cove light strips & recessed baseboards
    for (const yB of [0, DIMENSIONS.MEZZ_Y]) {
      B(tKey).addBox(35.8, 0.14, 0.06, cx, yB + 0.07, DIMENSIONS.WING_Z_MIN + 0.26);
      B(tKey).addBox(35.8, 0.14, 0.06, cx, yB + 0.07, DIMENSIONS.WING_Z_MAX - 0.26);
      B(tKey).addBox(0.06, 0.14, 41.8, s * (DIMENSIONS.WING_X_OUTER - 0.26), yB + 0.07, -7.0);
    }
    for (const yC of [DIMENSIONS.WING_GF_CEILING - 0.02, H - 0.04]) {
      B(cKey).addBox(34.0, 0.05, 0.08, cx, yC, DIMENSIONS.WING_Z_MIN + 1.0);
      B(cKey).addBox(34.0, 0.05, 0.08, cx, yC, DIMENSIONS.WING_Z_MAX - 1.0);
      B(cKey).addBox(0.08, 0.05, 39.0, s * (DIMENSIONS.WING_X_OUTER - 1.0), yC, -7.0);
    }

    if (!isDark) {
      // Helvetia roof + skylights + oak louvers + botanical courtyard mullions
      B('plasterWarm').addBox(36.0, 0.25, 15.0, cx, H + 0.12, -20.5);
      B('plasterWarm').addBox(36.0, 0.25, 13.0, cx, H + 0.12, 7.5);
      B('plasterWarm').addBox(12.0, 0.25, 14.0, s * 48.0, H + 0.12, -6.0);
      B('plasterWarm').addBox(12.0, 0.25, 14.0, s * 24.0, H + 0.12, -6.0);
      for (const lx of [-48, -36, -24]) for (const lz of [-21, 7.5]) {
        B('skylightGlow').addBox(7.2, 0.04, 6.4, lx, H - 0.02, lz);
        for (let b = -3; b <= 3; b++) B('louverOak').addBox(7.2, 0.24, 0.06, lx, H - 0.18, lz + b * 0.9);
      }
      // Courtyard glass walls & mullions (South split for doorway x in [-37.2, -34.8])
      B('glass').addBox(11.96, H - 0.4, 0.05, -36.0, (H - 0.4) / 2, -13.0);
      B('glass').addBox(0.05, H - 0.4, 13.96, -42.0, (H - 0.4) / 2, -6.0);
      B('glass').addBox(0.05, H - 0.4, 13.96, -30.0, (H - 0.4) / 2, -6.0);
      B('glass').addBox(4.8, H - 0.4, 0.05, -39.6, (H - 0.4) / 2, 1.0);
      B('glass').addBox(4.8, H - 0.4, 0.05, -32.4, (H - 0.4) / 2, 1.0);
      B('glass').addBox(2.4, H - 4.0, 0.05, -36.0, 3.6 + (H - 4.0) / 2, 1.0);
      for (const ty of [0.08, 3.6, 5.44, 8.8, H - 0.14]) {
        const th = ty === 5.44 ? 0.34 : 0.14;
        B('bronzeDark').addBox(12.0, th, 0.14, -36.0, ty, -13.0);
        if (ty !== 0.08) B('bronzeDark').addBox(12.0, th, 0.14, -36.0, ty, 1.0);
        B('bronzeDark').addBox(0.14, th, 14.0, -42.0, ty, -6.0);
        B('bronzeDark').addBox(0.14, th, 14.0, -30.0, ty, -6.0);
      }
      for (let mx = -42; mx <= -30; mx += 3) {
        B('bronzeDark').addBox(0.11, H, 0.18, mx, H / 2, -13.0);
        if (Math.abs(mx + 36) > 0.5) B('bronzeDark').addBox(0.11, H, 0.18, mx, H / 2, 1.0);
      }
      for (let mz = -13; mz <= 1; mz += 3.5) {
        B('bronzeDark').addBox(0.18, H, 0.11, -42.0, H / 2, mz);
        B('bronzeDark').addBox(0.18, H, 0.11, -30.0, H / 2, mz);
      }
      // Courtyard gravel bed + rill curb
      B('gravel').addBox(12.0, 0.25, 14.0, -36.0, -0.14, -6.0, 0.45);
      B('travertineDark').addBox(4.24, 0.16, 0.24, -36.3, 0.05, -11.6, 0.5, 0.02);
      B('travertineDark').addBox(4.24, 0.16, 0.24, -36.3, 0.05, -0.8, 0.5, 0.02);
      B('travertineDark').addBox(0.24, 0.16, 10.6, -38.3, 0.05, -6.2, 0.5, 0.02);
      B('travertineDark').addBox(0.24, 0.16, 10.6, -34.3, 0.05, -6.2, 0.5, 0.02);
    } else {
      // Oneiric roof, arched ribs, floating bronze chandelier halos & Valser Slate mirror pool parapet!
      B('basaltFloor').addBox(36.8, 0.5, 42.8, cx, H + 0.25, -7.0);
      for (let z = -24; z <= 10; z += 6.8) {
        B('bronzeDark').addBox(35.8, 0.45, 0.38, cx, H - 0.22, z);
        B('warmCove').addBox(35.8, 0.055, 0.12, cx, H - 0.46, z);
      }
      for (const [rr, ry] of [[3.8, 8.8], [2.7, 7.6], [1.7, 6.5]]) {
        B('brass').addTorus(rr, 0.065, 10, 48, 36.0, ry, -6.0);
        B('warmCove').addTorus(rr - 0.04, 0.025, 6, 48, 36.0, ry - 0.05, -6.0);
      }
      B('basaltFloor').addBox(12.0, 0.4, 14.0, 36.0, -0.38, -6.0);
      for (const yL of [0, DIMENSIONS.MEZZ_Y]) {
        if (yL === 0) {
          B('slate').addBox(12.36, 0.55, 0.28, 36.0, 0.275, -13.0, 0.35, 0.02);
          B('slate').addBox(12.36, 0.55, 0.28, 36.0, 0.275, 1.0, 0.35, 0.02);
          B('slate').addBox(0.28, 0.55, 14.0, 30.0, 0.275, -6.0, 0.35, 0.02);
          B('slate').addBox(0.28, 0.55, 14.0, 42.0, 0.275, -6.0, 0.35, 0.02);
          // Subtle recessed brass baseboard trim around mirror pool parapet
          B('brass').addBox(12.42, 0.04, 0.04, 36.0, 0.03, -13.15);
          B('brass').addBox(12.42, 0.04, 0.04, 36.0, 0.03, 1.15);
          B('brass').addBox(0.04, 0.04, 14.16, 29.85, 0.03, -6.0);
          B('brass').addBox(0.04, 0.04, 14.16, 42.15, 0.03, -6.0);
        }
        B('brass').addBox(12.2, 0.055, 0.08, 36.0, yL + 1.06, -13.0);
        B('brass').addBox(12.2, 0.055, 0.08, 36.0, yL + 1.06, 1.0);
        B('brass').addBox(0.08, 0.055, 14.2, 30.0, yL + 1.06, -6.0);
        B('brass').addBox(0.08, 0.055, 14.2, 42.0, yL + 1.06, -6.0);
        B('glass').addBox(12.0, 0.96, 0.03, 36.0, yL + 0.56, -13.0);
        B('glass').addBox(12.0, 0.96, 0.03, 36.0, yL + 0.56, 1.0);
        B('glass').addBox(0.03, 0.96, 14.0, 30.0, yL + 0.56, -6.0);
        B('glass').addBox(0.03, 0.96, 14.0, 42.0, yL + 0.56, -6.0);
      }
    }
  }

  // 5. FREESTANDING PARTITIONS, BENCHES, VITRINES, LECTERNS
  for (const pw of PARTITION_WALLS) {
    B(pw.wing === 'oneiric' ? 'plasterDark' : 'plasterWarm').addBox(pw.w, pw.height, pw.d, pw.x, pw.yBase + pw.height / 2, pw.z, 0.25, 0.015);
    B('bronzeDark').addBox(pw.w - 0.04, 0.12, pw.d - 0.04, pw.x, pw.yBase + 0.06, pw.z);
  }
  for (const b of BENCHES) {
    const bk: ArchBucketKey = b.style === 'oak' ? 'louverOak' : b.style === 'basalt' ? 'slate' : 'travertineDark';
    B(bk).addBox(b.w, 0.14, b.d, b.x, b.y + 0.46, b.z, 0.5, 0.02);
    const off = Math.max(b.w, b.d) * 0.34;
    if (b.w > b.d) {
      B('bronzeDark').addBox(0.11, 0.40, b.d * 0.78, b.x - off, b.y + 0.2, b.z);
      B('bronzeDark').addBox(0.11, 0.40, b.d * 0.78, b.x + off, b.y + 0.2, b.z);
    } else {
      B('bronzeDark').addBox(b.w * 0.78, 0.40, 0.11, b.x, b.y + 0.2, b.z - off);
      B('bronzeDark').addBox(b.w * 0.78, 0.40, 0.11, b.x, b.y + 0.2, b.z + off);
    }
  }
  for (const v of VITRINES) {
    const isD = v.wing === 'oneiric';
    B('bronzeDark').addBox(v.w - 0.12, 0.08, v.d - 0.12, v.x, v.y + 0.04, v.z);
    B(isD ? 'slate' : 'travertine').addBox(v.w, v.plinthH - 0.08, v.d, v.x, v.y + 0.08 + (v.plinthH - 0.08) / 2, v.z, 0.5, 0.02);
    B('brass').addBox(v.w + 0.02, 0.035, v.d + 0.02, v.x, v.y + v.plinthH + 0.015, v.z);
    B('glass').addBox(v.w - 0.04, v.glassH, v.d - 0.04, v.x, v.y + v.plinthH + 0.03 + v.glassH / 2, v.z);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      B('bronzeDark').addBox(0.028, v.glassH + 0.04, 0.028, v.x + sx * (v.w / 2 - 0.025), v.y + v.plinthH + 0.03 + v.glassH / 2, v.z + sz * (v.d / 2 - 0.025));
    }
    B('bronzeDark').addBox(v.w, 0.075, v.d, v.x, v.y + v.plinthH + 0.03 + v.glassH + 0.035, v.z);
    B('warmCove').addDiskXZ(0.11, 16, v.x, v.y + v.plinthH + v.glassH + 0.01, v.z);
    // Artifact silhouettes inside vitrines
    if (v.artifact === 'astrolabe') {
      B('brass').addTorus(0.26, 0.018, 10, 36, v.x, v.y + v.plinthH + 0.45, v.z);
      B('bronze').addTorus(0.20, 0.014, 10, 32, v.x, v.y + v.plinthH + 0.45, v.z);
      B('brass').addSphere(0.07, 16, 12, v.x, v.y + v.plinthH + 0.45, v.z);
    } else if (v.artifact === 'vessel') {
      B('slate').addLathe([[0.08, 0], [0.15, 0.12], [0.22, 0.30], [0.14, 0.48], [0.09, 0.58], [0.11, 0.64]], 40, v.x, v.y + v.plinthH + 0.04, v.z);
      B('brass').addTorus(0.11, 0.012, 8, 32, v.x, v.y + v.plinthH + 0.67, v.z);
    } else {
      B('travertine').addLathe([[0.04, 0], [0.12, 0.16], [0.09, 0.42], [0.02, 0.64]], 6, v.x, v.y + v.plinthH + 0.04, v.z);
    }
  }
  for (const l of LECTERNS) {
    const tmp = new GeometryBuilder();
    tmp.addCylinder(0.26, 0.30, 0.045, 24, 0, 0.022, 0);
    tmp.addBox(0.075, 1.04, 0.075, 0, 0.54, 0);
    tmp.addBox(0.68, 0.035, 0.50, 0, 1.06, 0.02);
    const mat = m4.create(); m4.fromPosRotY(mat, l.x, l.y, l.z, l.rotY);
    B('bronze').appendTransformed(tmp, mat);
  }

  // 6. WC-MONUMENT "THRONSAAL" (East of Entry) & SECRET VIP VAULT (West of Entry)
  // WC Temple
  B('slate').addBox(9.0, 0.3, 8.0, 13.0, -0.15, 20.9, 0.35);
  B('basaltFloor').addBox(9.2, 0.32, 8.2, 13.0, EH + 0.16, 20.9);
  B('slate').addBox(9.0, EH, 0.45, 13.0, EH / 2, 17.0, 0.32);
  B('slate').addBox(9.0, EH, 0.45, 13.0, EH / 2, 24.85, 0.32);
  B('travertine').addBox(9.2, EH + 0.1, 0.16, 13.0, EH / 2, 25.18, 0.25); // Exterior limestone!
  B('slate').addBox(0.45, EH, 8.0, 17.5, EH / 2, 20.9, 0.32);
  for (const [px, pz] of [[9.1, 17.45], [16.9, 17.45], [16.9, 24.35], [9.1, 24.35]]) {
    B('travertine').addBox(0.42, EH, 0.42, px, EH / 2, pz, 0.3, 0.02);
    B('brass').addBox(0.46, 0.08, 0.46, px, 0.42, pz);
    B('brass').addBox(0.46, 0.08, 0.46, px, EH - 0.42, pz);
  }
  B('brass').addTorus(2.35, 0.075, 10, 56, 13.6, EH - 0.14, 20.9);
  B('warmCove').addTorus(2.12, 0.045, 8, 56, 13.6, EH - 0.16, 20.9);
  // Monolithic Washbasin + Mirror Glow
  B('slate').addBox(1.55, 0.88, 0.72, 11.8, 0.44, 24.22, 0.5, 0.025);
  B('brass').addBox(1.60, 0.04, 0.76, 11.8, 0.89, 24.22);
  B('warmCove').addBox(2.15, 2.55, 0.04, 11.8, 2.55, 24.59);
  B('brass').addBox(1.95, 2.35, 0.05, 11.8, 2.55, 24.56); // Warm satin mirror plane placeholder

  // Secret VIP Vault
  B('basaltFloor').addBox(9.0, 0.3, 8.0, -13.0, -0.15, 20.9, 0.3);
  B('basaltFloor').addBox(9.2, 0.32, 8.2, -13.0, EH + 0.16, 20.9);
  B('basaltFloor').addBox(9.0, EH, 0.45, -13.0, EH / 2, 17.0);
  B('basaltFloor').addBox(9.0, EH, 0.45, -13.0, EH / 2, 24.85);
  B('travertine').addBox(9.2, EH + 0.1, 0.16, -13.0, EH / 2, 25.18, 0.25); // Exterior limestone!
  B('basaltFloor').addBox(0.45, EH, 8.0, -17.5, EH / 2, 20.9);
  B('slate').addCylinder(0.95, 1.15, 0.92, 8, -13.2, 0.46, 20.9);
  B('brass').addTorus(0.96, 0.032, 8, 8, -13.2, 0.93, 20.9);
  B('warmCove').addTorus(2.6, 0.04, 8, 48, -13.2, EH - 0.18, 20.9);

  // 7. WALKABLE OUTDOORS (North Lake Terrace + Pier + South Forecourt Plaza + Facade + Fountain!)
  // North Terrace & Smoked-Larch Wooden Pier
  B('travertineFloor').addBox(36.0, 0.8, 12.0, 0, -0.45, -43.0, 0.22);
  for (const side of [-1, 1]) {
    B('travertineFloor').addBox(15.6, 0.56, 0.62, side * 10.2, 0.24, -48.7, 0.3, 0.02);
    B('bronzeDark').addBox(15.6, 0.045, 0.055, side * 10.2, 1.04, -48.7);
  }
  for (let px = -16.5; px <= 16.51; px += 3.0) {
    if (Math.abs(px) < 2.2) continue;
    B('bronzeDark').addBox(0.045, 0.48, 0.045, px, 0.80, -48.7);
  }
  for (let st = 0; st < 4; st++) B('travertineFloor').addBox(4.8, 0.22, 0.62, 0, -0.21 * (st + 1) + 0.1, -48.6 - st * 0.58, 0.3);
  B('pierWood').addBox(5.2, 0.22, 13.4, 0, -0.96, -57.3, 0.35, 0.02);
  for (const [px, pz] of [[-2.35, -52.5], [2.35, -52.5], [-2.35, -57.5], [2.35, -57.5], [-2.35, -63.2], [2.35, -63.2]]) {
    B('bronzeDark').addCylinder(0.16, 0.18, 2.8, 10, px, -2.0, pz);
    B('bronzeDark').addCylinder(0.08, 0.09, 0.72, 10, px, -0.49, pz);
    B('warmCove').addCylinder(0.068, 0.068, 0.12, 10, px, -0.18, pz);
  }
  // Outdoor Bronze Ring Sculpture
  B('travertineDark').addCylinder(0.78, 0.86, 0.92, 28, -12.5, 0.42, -42.5);
  B('brass').addTorus(0.95, 0.085, 12, 48, -12.5, 1.85, -42.5);
  // Terrace planters
  for (const sx of [-10.8, 10.8]) B('travertineDark').addBox(2.4, 0.65, 1.4, sx, 0.28, -46.8, 0.4, 0.02);

  // Monumental South Forecourt Plaza, Facade Piers & Fountain
  B('travertineFloor').addBox(22.4, 0.4, 3.2, 0, -0.205, 26.6, 0.24);
  for (let st = 0; st < 4; st++) B('travertineFloor').addBox(22.4, 0.16, 0.68, 0, -0.15 * (st + 1) + 0.075, 28.0 + st * 0.65, 0.24);
  B('travertineFloor').addBox(44.0, 0.5, 16.0, 0, -0.85, 38.4, 0.18);
  for (const side of [-1, 1]) B('travertineDark').addBox(0.45, 0.36, 15.8, side * 21.8, -0.42, 38.4);
  B('travertineDark').addBox(44.0, 0.36, 0.45, 0, -0.42, 46.2);
  for (const sx of [-11.5, -5.2, 5.2, 11.5]) B('travertine').addBox(1.1, 6.2, 1.1, sx, 2.8, 26.2, 0.28, 0.03);
  B('travertine').addBox(24.6, 1.2, 1.6, 0, 6.1, 26.0, 0.25, 0.03);
  for (const sx of [-24.0, 36.0]) B('travertine').addBox(sx > 0 ? 36.0 : 18.0, 11.6, 0.48, sx, 5.2, 14.32, 0.22);
  // Plaza Fountain
  B('travertineDark').addTorus(3.2, 0.28, 12, 48, 0, -0.34, 38.5);
  B('bronzeDark').addCylinder(0.14, 0.36, 1.45, 20, 0, 0.15, 38.5);
  for (const sx of [-15.2, 15.2]) B('travertineDark').addBox(2.4, 0.65, 1.4, sx, -0.30, 42.5, 0.4, 0.02);

  // Pack lightmap UV2 charts cleanly across all static GI buckets!
  const packList = Array.from(buckets.values())
    .filter((b) => b.isOpaqueGI && b.builder.vertexCount > 0)
    .map((b) => ({ builder: b.builder, slotW: 1.0, slotH: 1.0 }));
  assignBoxProjectedUV2(packList);

  return buckets;
}
