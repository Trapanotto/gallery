import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Inboard distance from the oarlock to the middle of the hand. */
export const GRIP_Z = 0.45;
const GRIP_Y = 0.012;
const GRIP_R = 0.0225;
const UPPER = 0.36, FORE = 0.34;
const WRIST = new THREE.Vector3(-0.098, 0.04, 0);

interface Ring { p: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; w: number; h: number }

/** Skin over a row of rounded cross sections; side x up must point along the row. */
function loft(rings: Ring[], sides: number, color: (t: number, a: number) => THREE.Color, square = 0): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const v = new THREE.Vector3();
  rings.forEach((r, i) => {
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const n = 1 + square * 0.34 * (Math.sin(2 * a) ** 2);
      v.copy(r.p).addScaledVector(r.side, c * r.w * n).addScaledVector(r.up, s * r.h * n);
      pos.push(v.x, v.y, v.z);
      uv.push((k / sides) * 0.5, i * 0.04);
      const t = color(i / (rings.length - 1), a);
      col.push(t.r, t.g, t.b);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < sides; k++) {
    const a = i * (sides + 1) + k, b = a + sides + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // The seam runs along the body: share its normals
  const nor = g.attributes.normal, m = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < rings.length; i++) {
    const a = i * (sides + 1), b = a + sides;
    n.fromBufferAttribute(nor, a).add(m.fromBufferAttribute(nor, b)).normalize();
    nor.setXYZ(a, n.x, n.y, n.z); nor.setXYZ(b, n.x, n.y, n.z);
  }
  return g;
}

/** A finger or thumb along `path`; `r` gives the thickness, joints stand out a little. */
function digit(path: THREE.Vector3[], r: number, joints: number[], skin: THREE.Color, flush: THREE.Color): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  const N = 26, rings: Ring[] = [];
  const z = new THREE.Vector3(0, 0, 1), c = new THREE.Color();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const tangent = curve.getTangentAt(t);
    const up = new THREE.Vector3().crossVectors(z, tangent).normalize();
    const side = new THREE.Vector3().crossVectors(up, tangent).normalize();
    let k = 1.04 - 0.2 * t;
    for (const j of joints) k += 0.085 * Math.exp(-(((t - j) / 0.055) ** 2));
    const end = (1 - t) * curve.getLength();
    if (end < r) k *= Math.sqrt(Math.max(0.0004, 1 - (1 - end / r) ** 2));
    rings.push({ p: curve.getPointAt(t), side, up, w: r * k, h: r * k * 0.94 });
  }
  return loft(rings, 14, (t) => {
    let f = 0.12 + 0.5 * THREE.MathUtils.smoothstep(t, 0.8, 1);
    for (const j of joints) f += 0.6 * Math.exp(-(((t - j) / 0.05) ** 2));
    return c.copy(skin).lerp(flush, Math.min(1, f));
  });
}

/** Left hand closed over a bar along z: +x forward, +y up, thumb towards +z. */
function handGeometry(): THREE.BufferGeometry {
  const skin = new THREE.Color('#c08d6c'), flush = new THREE.Color('#ad6a50');
  const c = new THREE.Color();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const parts: THREE.BufferGeometry[] = [];
  // Back of the hand, from the wrist to the knuckles
  const spine: Array<[number, number, number, number, number]> = [
    [-0.125, 0.036, 0, 0.026, 0.019], [-0.098, 0.04, 0, 0.027, 0.0185], [-0.075, 0.044, 0.002, 0.033, 0.0185],
    [-0.05, 0.047, 0.003, 0.039, 0.0185], [-0.026, 0.047, 0.002, 0.041, 0.017], [-0.006, 0.043, 0.001, 0.04, 0.015], [0.01, 0.036, 0, 0.037, 0.011], [0.017, 0.031, 0, 0.03, 0.004],
  ];
  const line = new THREE.CatmullRomCurve3(spine.map(([x, y, z]) => V(x, y, z)));
  const rings: Ring[] = [];
  for (let i = 0; i <= 28; i++) {
    const u = i / 28, f = u * (spine.length - 1), k = Math.min(spine.length - 2, Math.floor(f)), m = f - k;
    const tangent = line.getTangent(u);
    rings.push({ p: line.getPoint(u), side: V(0, 0, -1), up: V(-tangent.y, tangent.x, 0).normalize(), w: THREE.MathUtils.lerp(spine[k][3], spine[k + 1][3], m), h: THREE.MathUtils.lerp(spine[k][4], spine[k + 1][4], m) });
  }
  const back = loft(rings, 40, () => c.copy(skin), 0.35);
  // Tendons fan out over the back and end in the knuckles
  const fingers: Array<[number, number, number]> = [[0.03, 0.0098, 0.98], [0.0095, 0.0102, 1.04], [-0.0105, 0.0097, 1], [-0.029, 0.0084, 0.9]];
  const p = back.attributes.position, col = back.attributes.color, nor = back.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), top = Math.max(0, nor.getY(i));
    const t = THREE.MathUtils.clamp((x + 0.1) / 0.1, 0, 1);
    let lift = 0, red = 0;
    for (const [fz] of fingers) {
      const d = (z - fz * (0.35 + 0.65 * t)) / 0.0062;
      lift += 0.0016 * Math.exp(-d * d) * THREE.MathUtils.smoothstep(t, 0.15, 0.7);
      const kn = Math.exp(-(((z - fz) / 0.0085) ** 2) - (((x + 0.004) / 0.011) ** 2));
      lift += 0.0038 * kn; red += kn;
    }
    p.setY(i, p.getY(i) + lift * top);
    c.fromBufferAttribute(col, i).lerp(flush, Math.min(0.75, red * 0.7));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  back.computeVertexNormals();
  parts.push(back);
  for (const [z, r, l] of fingers) {
    const o = GRIP_R + r * 0.9; // the finger lies on the bar
    const ring = (deg: number, extra = 0, dz = 0) => V(Math.cos((deg * Math.PI) / 180) * (o + extra) * (0.96 + 0.04 * l), Math.sin((deg * Math.PI) / 180) * (o + extra), z * 0.94 + dz);
    parts.push(digit([V(-0.018, 0.045, z * 0.96), V(-0.002, 0.045 + r * 0.12, z), ring(50, 0.0055), ring(18, 0.004), ring(-18, 0.001), ring(-52), ring(-88), ring(-88 - 42 * l)], r, [0.13, 0.46, 0.74], skin, flush));
  }
  // The thumb closes from below and lies along the fingertips
  parts.push(digit([V(-0.074, 0.034, 0.018), V(-0.056, 0.022, 0.034), V(-0.04, -0.002, 0.044), V(-0.024, -0.029, 0.042), V(0.002, -0.0405, 0.034), V(0.02, -0.035, 0.029)], 0.0132, [0.42, 0.72], skin, flush));
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/** Knitted sleeve along +z, from the wrist (z = 0) back to the joint above it. */
function sleeveGeometry(length: number, r0: number, r1: number, cuff: boolean): THREE.BufferGeometry {
  const rings: Ring[] = [];
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  const base = new THREE.Color('#2f4350'), dark = new THREE.Color('#22323d'), c = new THREE.Color();
  const N = 34, add = (z: number, r: number) => rings.push({ p: new THREE.Vector3(0, 0, z), side: X, up: Y, w: r, h: r * 0.95 });
  if (cuff) { add(0.012, r0 * 0.6); add(0.002, r0 * 0.72); }
  else add(-r0 * 0.9, r0 * 0.25);
  for (let i = 0; i <= N; i++) {
    const t = i / N, z = t * length;
    let r = THREE.MathUtils.lerp(r0, r1, t ** 0.8);
    if (cuff && z < 0.05) r = r0 * (0.98 + 0.03 * Math.sin((z / 0.05) * Math.PI)); // ribbed cuff
    else r += 0.0014 * Math.sin(t * 31 + 1.4 * Math.sin(t * 9)) * THREE.MathUtils.clamp((z - 0.05) * 30, 0, 1) + (cuff ? 0.005 * Math.exp(-(((z - 0.075) / 0.018) ** 2)) : 0);
    add(z, r);
  }
  add(length + r1 * 0.55, r1 * 0.8); add(length + r1 * 0.9, r1 * 0.25);
  return loft(rings, 28, (t, a) => c.copy(base).lerp(dark, cuff && t < 0.2 ? 0.35 + 0.35 * Math.sin(a * 28) : 0.14 + 0.14 * Math.sin(t * 40 + a)));
}

/** Sculpted knitted-sweater torso with broad rounded shoulders and ribbed crewneck collar. */
function torsoGeometry(): THREE.BufferGeometry {
  const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, -1);
  const base = new THREE.Color('#2f4350'), dark = new THREE.Color('#202f39'), c = new THREE.Color();
  const profile: Array<[number, number, number, number]> = [
    [0.24, 0.0, 0.16, 0.10],
    [0.27, 0.0, 0.20, 0.125],
    [0.34, 0.0, 0.21, 0.13],
    [0.42, 0.0, 0.245, 0.135],
    [0.49, 0.0, 0.275, 0.135],
    [0.54, 0.0, 0.255, 0.12],
    [0.575, 0.0, 0.135, 0.095],
    [0.60, 0.0, 0.085, 0.085],
    [0.605, 0.0, 0.068, 0.068],
    [0.59, 0.0, 0.062, 0.062],
  ];
  const rings: Ring[] = profile.map(([y, z, w, h]) => ({ p: new THREE.Vector3(0, y, z), side: X, up: Z, w, h }));
  return loft(rings, 32, (t, a) => {
    const collar = t > 0.78 ? 0.32 + 0.32 * Math.sin(a * 28) : 0;
    return c.copy(base).lerp(dark, Math.min(1, 0.12 + 0.12 * Math.sin(t * 28 + a) + collar));
  }, 0.2);
}

/** Seated wool trousers (thighs and lower legs resting toward the slatted duckboards). */
function legsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const col = new THREE.Color('#242830'), dark = new THREE.Color('#191c22'), c = new THREE.Color();
  const X = new THREE.Vector3(1, 0, 0);
  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.105, 0.30, 0.94),
      new THREE.Vector3(side * 0.125, 0.28, 0.64),
      new THREE.Vector3(side * 0.135, 0.24, 0.44),
      new THREE.Vector3(side * 0.13, 0.12, 0.36),
    ]);
    const N = 22, rings: Ring[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const tan = curve.getTangentAt(t);
      const up = new THREE.Vector3().crossVectors(tan, X).normalize();
      let r = THREE.MathUtils.lerp(0.088, 0.056, t);
      if (i === 0) r *= 0.7;
      if (i === N) r *= 0.45;
      rings.push({ p: curve.getPointAt(t), side: X, up, w: r, h: r * 0.92 });
    }
    parts.push(loft(rings, 18, (t, a) => c.copy(col).lerp(dark, 0.12 + 0.14 * Math.sin(t * 24 + a))));
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

function mirrorX(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const m = g.clone().scale(-1, 1, 1);
  const ix = m.index!;
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
  return m;
}

export interface Rower {
  group: THREE.Group;
  hands: THREE.Mesh[];
  setVisible: (on: boolean) => void;
  /** Bends the arms so that they follow the hands; call after the oars have been turned. */
  update: (lean: number) => void;
  dispose: () => void;
}

/** Hands on both grips and the arms behind them, seen from the rower's own eyes. */
export function createRower(oars: { left: THREE.Group; right: THREE.Group }): Rower {
  const skinMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, envMapIntensity: 0.7 });
  const knit = document.createElement('canvas');
  knit.width = knit.height = 64;
  const ctx = knit.getContext('2d')!;
  const px = ctx.createImageData(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    // Rows of small V stitches
    const u = ((x % 16) / 16) * 2 - 1, v = ((y + Math.abs(u) * 6) % 8) / 8, i = (y * 64 + x) * 4;
    px.data[i] = 128 + 62 * u * (1 - Math.abs(u)) * 2; px.data[i + 1] = 128 + 70 * Math.cos(v * Math.PI * 2); px.data[i + 2] = 225; px.data[i + 3] = 255;
  }
  ctx.putImageData(px, 0, 0);
  const knitTex = new THREE.CanvasTexture(knit);
  knitTex.wrapS = knitTex.wrapT = THREE.RepeatWrapping;
  knitTex.repeat.set(16, 14);
  knitTex.anisotropy = 4;
  const woolMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, normalMap: knitTex, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.5 });
  const pantsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, envMapIntensity: 0.4 });
  // Snow settles on the boat, not on whoever is rowing it
  for (const m of [skinMat, woolMat, pantsMat]) m.userData.skipAutoPbr = m.userData.weathered = true;

  const leftHand = handGeometry(), rightHand = mirrorX(leftHand);
  const fore = sleeveGeometry(FORE, 0.0335, 0.045, true), upper = sleeveGeometry(UPPER, 0.0455, 0.057, false);
  const torsoGeo = torsoGeometry(), legsGeo = legsGeometry();
  const group = new THREE.Group();
  const torso = new THREE.Mesh(torsoGeo, woolMat);
  const legs = new THREE.Mesh(legsGeo, pantsMat);
  group.add(torso, legs);
  const arms = ([[-1, oars.left, leftHand], [1, oars.right, rightHand]] as const).map(([side, oar, geo]) => {
    const hand = new THREE.Mesh(geo, skinMat);
    hand.position.set(0, GRIP_Y, GRIP_Z);
    oar.add(hand);
    const foreArm = new THREE.Mesh(fore, woolMat), upperArm = new THREE.Mesh(upper, woolMat);
    group.add(foreArm, upperArm);
    return { side, oar, hand, foreArm, upperArm };
  });
  const meshes = [torso, legs, ...arms.flatMap((a) => [a.hand, a.foreArm, a.upperArm])];
  for (const m of meshes) { m.castShadow = true; m.frustumCulled = false; m.userData.skipLakeReflector = true; }

  const wrist = new THREE.Vector3(), shoulder = new THREE.Vector3(), dir = new THREE.Vector3(), pole = new THREE.Vector3(), elbow = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1);
  const setVisible = (on: boolean) => { for (const m of meshes) m.visible = on; };
  setVisible(false);
  return {
    group,
    hands: arms.map((a) => a.hand),
    setVisible,
    update: (lean) => {
      if (!meshes[0].visible) return;
      const torsoZ = 0.96 - lean * 0.14;
      torso.position.set(0, 0, torsoZ);
      torso.rotation.x = -lean * 0.16;
      for (const { side, oar, foreArm, upperArm } of arms) {
        wrist.set(-side * WRIST.x, WRIST.y + GRIP_Y, GRIP_Z).applyEuler(oar.rotation).add(oar.position);
        // Rooted inside the sweater shoulders so arms never detach when looking back or sideways
        shoulder.set(side * 0.23, 0.49, torsoZ);
        dir.subVectors(shoulder, wrist);
        const max = (UPPER + FORE) * 0.985;
        if (dir.length() > max) { dir.setLength(max); shoulder.addVectors(wrist, dir); }
        const d = dir.length();
        dir.divideScalar(d);
        const along = (FORE * FORE - UPPER * UPPER + d * d) / (2 * d);
        const out = Math.sqrt(Math.max(0, FORE * FORE - along * along));
        pole.set(side * 0.55, -1, 0.1).addScaledVector(dir, -pole.dot(dir)).normalize();
        elbow.copy(wrist).addScaledVector(dir, along).addScaledVector(pole, out);
        foreArm.position.copy(wrist);
        foreArm.quaternion.setFromUnitVectors(Z, dir.subVectors(elbow, wrist).normalize());
        upperArm.position.copy(elbow);
        upperArm.quaternion.setFromUnitVectors(Z, dir.subVectors(shoulder, elbow).normalize());
      }
    },
    dispose: () => { for (const x of [leftHand, rightHand, fore, upper, torsoGeo, legsGeo, skinMat, woolMat, pantsMat, knitTex]) x.dispose(); },
  };
}
