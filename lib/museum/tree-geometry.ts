import * as THREE from 'three';

/** Shared by the runtime and tools/bake/trees.ts, which photographs these trees for the far impostors. */
export interface TreeGeometry {
  foliage: THREE.BufferGeometry;
  wood: THREE.BufferGeometry;
  height: number;
  radius: number;
}

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Builder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  /** r = ambient occlusion, g = wind weight */
  col: number[] = [];
  idx: number[] = [];

  /**
   * A foliage card following `path` (root → tip), folded along its spine.
   * `side` is the unit vector across the card; `fold` drops both edges.
   */
  card(path: THREE.Vector3[], side: THREE.Vector3, halfWidth: number, fold: number, center: THREE.Vector3, ao: (f: number) => number, wind: number): void {
    const base = this.pos.length / 3;
    const n = path.length;
    const tangent = new THREE.Vector3();
    const up = new THREE.Vector3();
    const p = new THREE.Vector3();
    const out = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      tangent.copy(path[Math.min(n - 1, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize();
      up.crossVectors(tangent, side).normalize();
      if (up.y < 0) up.negate();
      for (const s of [-1, 0, 1]) {
        p.copy(path[i]).addScaledVector(side, s * halfWidth).addScaledVector(up, -Math.abs(s) * fold * halfWidth);
        this.pos.push(p.x, p.y, p.z);
        // Bend normals away from the crown so the tree shades as a volume.
        out.copy(p).sub(center).normalize().multiplyScalar(0.75).addScaledVector(up, 0.5).addScaledVector(side, s * 0.28).normalize();
        this.nor.push(out.x, out.y, out.z);
        this.uv.push(f, s * 0.5 + 0.5);
        this.col.push(ao(f), wind * (0.3 + 0.7 * f), 0);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < 2; k++) {
        const a = base + i * 3 + k;
        this.idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
      }
    }
  }

  /** Tapered tube along `path`. */
  tube(path: THREE.Vector3[], r0: number, r1: number, sides: number, vScale: number): void {
    const base = this.pos.length / 3;
    const t = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const d = new THREE.Vector3();
    let len = 0;
    for (let i = 0; i < path.length; i++) {
      t.copy(path[Math.min(path.length - 1, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize();
      a.set(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0).cross(t).normalize();
      b.crossVectors(t, a);
      if (i) len += path[i].distanceTo(path[i - 1]);
      const f = i / (path.length - 1);
      const r = r0 + (r1 - r0) * f;
      for (let s = 0; s <= sides; s++) {
        const an = (s / sides) * Math.PI * 2;
        d.copy(a).multiplyScalar(Math.cos(an)).addScaledVector(b, Math.sin(an));
        this.pos.push(path[i].x + d.x * r, path[i].y + d.y * r, path[i].z + d.z * r);
        this.nor.push(d.x, d.y, d.z);
        this.uv.push(s / sides, len * vScale);
        this.col.push(1, 0, 0);
      }
    }
    for (let i = 0; i < path.length - 1; i++) {
      for (let s = 0; s < sides; s++) {
        const k = base + i * (sides + 1) + s;
        this.idx.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

export interface SpruceOptions { seed: number; height: number; radius: number; whorl: number; bare: number; /** 0 = plantation tree, 1 = storm-worn with gaps */ ragged?: number; /** second-order sprays on short branches too, for trees seen up close */ dense?: boolean; /** boughs of this many slim hanging sprays, for trees one stands in front of */ fine?: number }

/** Norway spruce: whorled branches that sag, then lift at the tip, on a straight leader. */
export function buildSpruce({ seed, height, radius, whorl, bare, ragged = 0, dense = false, fine = 0 }: SpruceOptions): TreeGeometry {
  const rand = seeded(seed);
  const leaves = new Builder();
  const wood = new Builder();
  const lean = (rand() - 0.5) * 0.25;
  const axis = (y: number) => new THREE.Vector3(lean * (y / height) ** 2, y, lean * 0.6 * Math.sin(y * 0.35) * 0.3);
  wood.tube(Array.from({ length: 9 }, (_, i) => axis((i / 8) * height * 0.98)), height * 0.0165, 0.012, 9, 0.6);

  let y = bare;
  let turn = rand() * 6.28;
  while (y < height * 0.985) {
    const t = (y - bare) / (height - bare);
    const count = (t > 0.93 ? 4 : t > 0.8 ? 5 : 6 + (rand() < 0.5 ? 1 : 0)) * (dense ? 2 : 1);
    // Convex flank, slightly thinner at the shaded base
    const reach = radius * Math.pow(1 - t, 0.82) * (0.80 + 0.20 * THREE.MathUtils.smoothstep(t, 0, 0.16)) + 0.10;
    for (let k = 0; k < count; k++) {
      if (ragged && rand() < ragged * 0.3) continue;
      const len = reach * (0.70 + rand() * 0.42) * (1 - ragged * 0.55 * rand() * rand());
      const ang = turn + (k / count) * Math.PI * 2 + (rand() - 0.5) * 0.5;
      const dir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
      const y0 = y + (rand() - 0.5) * whorl * 0.8;
      const rise = THREE.MathUtils.lerp(-0.16, 0.95, Math.pow(t, 1.5)) + (rand() - 0.5) * 0.12;
      const sag = (1 - t) * 0.30 * len;
      const root = axis(y0);
      const path = Array.from({ length: 5 }, (_, i) => {
        const f = i / 4;
        return root.clone().addScaledVector(dir, f * len).setY(root.y + rise * len * f - sag * Math.sin(f * 2.5) + 0.10 * len * f * f * f);
      });
      const side = new THREE.Vector3(-dir.z, (rand() - 0.5) * 0.5, dir.x).normalize();
      const center = axis(y0 - len * 0.5);
      const shade = 0.55 + 0.45 * Math.pow(t, 0.6);
      const ao = (f: number) => (0.30 + 0.70 * Math.pow(f, 0.8)) * shade;
      if (fine) {
        const at = (f: number) => { const s = Math.min(3.999, f * 4), i = Math.floor(s); return path[i].clone().lerp(path[i + 1], s - i); };
        leaves.card([at(0.25), at(0.62), at(1)], side, len * 0.15 + 0.05, 0.35 + rand() * 0.3, center, (f) => ao(0.25 + f * 0.75), 0.25 + t * 0.75);
        const n = Math.max(2, Math.round(fine * Math.min(1, 0.35 + len / 2.2)));
        for (let j = 0; j < n; j++) {
          // Alternate left and right, longest in the middle of the bough, tips hanging
          const s = j % 2 ? 1 : -1, f0 = 0.16 + 0.72 * ((j + rand() * 0.7) / n);
          const l2 = (0.10 + len * (0.52 - 0.40 * f0)) * (0.75 + rand() * 0.5), a2 = ang + s * (0.55 + rand() * 0.45);
          const d2 = new THREE.Vector3(Math.cos(a2), 0, Math.sin(a2)), start = at(f0);
          const hang = (1 - t) * (0.22 + rand() * 0.34) - rise * 0.55;
          const p2 = [0, 0.5, 1].map((f) => start.clone().addScaledVector(d2, f * l2).setY(start.y - hang * l2 * f * (0.5 + 0.5 * f)));
          leaves.card(p2, new THREE.Vector3(-d2.z, (rand() - 0.5) * 1.5, d2.x).normalize(), l2 * 0.21 + 0.02, 0.35, center, (f) => ao(f0 * 0.75 + f * 0.25) * (0.82 + rand() * 0.18), 0.25 + t * 0.75);
        }
        if (len > 0.5) wood.tube([path[0], path[1], path[3]], 0.012 + len * 0.010, 0.005, 4, 1);
        continue;
      }
      leaves.card(path, side, dense ? len * 0.17 + 0.012 : len * 0.40 + 0.05, 0.30 + rand() * 0.25, center, ao, 0.25 + t * 0.75);
      // Second-order sprays hang beside the main one and close the gaps.
      if (t < 0.9 && len > (dense ? 0.14 : 0.5)) {
        for (const s of rand() < 0.65 ? [-1, 1] : [rand() < 0.5 ? -1 : 1]) {
          const from = 0.30 + rand() * 0.22;
          const a2 = ang + s * (0.42 + rand() * 0.28);
          const d2 = new THREE.Vector3(Math.cos(a2), 0, Math.sin(a2));
          const l2 = len * (0.50 + rand() * 0.16);
          const start = path[0].clone().lerp(path[4], from).setY(path[Math.round(from * 4)].y);
          const p2 = Array.from({ length: 4 }, (_, i) => {
            const f = i / 3;
            return start.clone().addScaledVector(d2, f * l2).setY(start.y + (rise * 0.7 - 0.16) * l2 * f - 0.10 * l2 * f * f);
          });
          leaves.card(p2, new THREE.Vector3(-d2.z, s * (0.35 + rand() * 0.4), d2.x).normalize(), l2 * (dense ? 0.19 : 0.38), 0.35, center, (f) => ao(0.35 + f * 0.6), 0.25 + t * 0.75);
        }
      }
      if (len > 0.7) wood.tube([path[0], path[1], path[2]], 0.012 + len * 0.010, 0.006, 4, 1);
    }
    turn += 0.7 + rand();
    y += whorl * (0.80 + rand() * 0.4) * (1 - t * 0.45);
  }
  const top = axis(height * 0.95);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    leaves.card([top, top.clone().setY(height * 1.0), top.clone().setY(height * 1.05)], new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 0.12, 0, axis(height * 0.9), () => 1, 1);
  }
  return { foliage: leaves.build(), wood: wood.build(), height: height * 1.06, radius: radius * 1.12 };
}

export interface BroadleafOptions { seed: number; height: number; spread: number; droop: number; sprays: number; low: number; open: number; lift: number; leaf: number }

/** Open-grown birch or maple: forking limbs, foliage only on the outer twigs. */
export function buildBroadleaf({ seed, height, spread, droop, sprays, low, open: fork, lift, leaf }: BroadleafOptions): TreeGeometry {
  const rand = seeded(seed);
  const leaves = new Builder();
  const wood = new Builder();
  const crown = new THREE.Vector3(0, height * 0.60, 0);
  const tips: Array<{ p: THREE.Vector3; d: THREE.Vector3 }> = [];
  let reach = 0;

  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number): void => {
    const path = [from];
    const d = dir.clone();
    const steps = depth === 0 ? 7 : 4;
    for (let i = 1; i <= steps; i++) {
      d.x += (rand() - 0.5) * 0.26;
      d.z += (rand() - 0.5) * 0.26;
      d.y += depth === 0 ? 0.10 : lift - droop * depth * 0.09;
      d.normalize();
      path.push(path[i - 1].clone().addScaledVector(d, len / steps));
    }
    const end = path[steps];
    wood.tube(path, r, r * (depth === 0 ? 0.35 : 0.42), depth === 0 ? 9 : depth === 1 ? 6 : 4, 0.6);
    if (depth >= 2) {
      for (let i = 1; i <= steps; i++) tips.push({ p: path[i], d: d.clone() });
      if (depth === 3) return;
    }
    const kids = depth === 0 ? 13 : depth === 1 ? 6 : 3;
    for (let k = 0; k < kids; k++) {
      const f = depth === 0 ? low + (0.98 - low) * (k / (kids - 1)) : 0.28 + 0.70 * (k / Math.max(1, kids - 1));
      const at = Math.min(steps - 0.001, f * steps);
      const i = Math.floor(at);
      const start = path[i].clone().lerp(path[i + 1], at - i);
      const a = k * 2.4 + rand() * 0.9;
      const open = depth === 0 ? THREE.MathUtils.lerp(fork, 0.45, f) : 0.75;
      const nd = d.clone().multiplyScalar(Math.cos(open)).add(new THREE.Vector3(Math.cos(a) * Math.sin(open), 0.12, Math.sin(a) * Math.sin(open))).normalize();
      const l = depth === 0 ? spread * (1.15 - Math.abs(f - 0.45) * 1.05) * (0.8 + rand() * 0.35) : len * (0.46 + rand() * 0.16);
      grow(start, nd, l, Math.max(0.008, r * (depth === 0 ? 0.42 * (1.1 - f * 0.6) : 0.5)), depth + 1);
    }
    if (depth < 2) tips.push({ p: end, d: d.clone() });
  };
  grow(new THREE.Vector3(0, 0, 0), new THREE.Vector3((rand() - 0.5) * 0.12, 1, (rand() - 0.5) * 0.12), height * 0.86, height * 0.017, 0);

  let top = 0;
  for (const { p } of tips) { reach = Math.max(reach, Math.hypot(p.x, p.z)); top = Math.max(top, p.y); }
  const stride = tips.length / sprays;
  for (let q = 0; q < tips.length; q += stride) {
    const { d } = tips[Math.floor(q)];
    const loose = height * 0.034;
    const p = tips[Math.floor(q)].p.clone().add(new THREE.Vector3((rand() - 0.5) * loose, (rand() - 0.5) * loose, (rand() - 0.5) * loose));
    const a = rand() * Math.PI * 2;
    // Small twigs pointing every way: no card is large enough to read as a feather
    const dir = d.clone().multiplyScalar(0.35).add(new THREE.Vector3(Math.cos(a), (rand() - 0.62) * 1.3 - droop * 0.35, Math.sin(a))).normalize();
    const len = height * leaf * (0.050 + rand() * 0.026);
    const path = [0, 0.5, 1].map((f) => p.clone().addScaledVector(dir, (f - 0.12) * len).add(new THREE.Vector3(0, -droop * len * 0.2 * f * f, 0)));
    const side = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(dir).normalize();
    const depthIn = THREE.MathUtils.clamp(p.distanceTo(crown) / (reach * 1.05), 0, 1);
    const ao = 0.34 + 0.66 * Math.pow(depthIn, 1.1) * (0.72 + 0.28 * THREE.MathUtils.clamp((p.y - height * 0.3) / (height * 0.5), 0, 1));
    leaves.card(path, side, len * 0.55, 0.08, crown, () => ao, 0.7);
  }
  const foliage = leaves.build(), trunk = wood.build();
  const s = height / (top + height * 0.05); // growth is open-ended, the height is not
  foliage.scale(s, s, s);
  trunk.scale(s, s, s);
  foliage.computeBoundingBox();
  const box = foliage.boundingBox!;
  return { foliage, wood: trunk, height: Math.max(height, box.max.y) * 1.01, radius: Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z) * 1.02 };
}

/** Order matches the rows of trees_far_*.webp. */
export const TREE_KINDS = [
  { name: 'spruceTall', card: 'spruce', bark: 'bark', build: (fine = 0) => buildSpruce({ seed: 7, height: 13, radius: 2.35, whorl: 0.40, bare: 0.7, fine }) },
  { name: 'spruceWide', card: 'spruce', bark: 'bark', build: (fine = 0) => buildSpruce({ seed: 23, height: 10, radius: 2.65, whorl: 0.38, bare: 0.35, fine }) },
  { name: 'spruceOld', card: 'spruce', bark: 'bark', build: (fine = 0) => buildSpruce({ seed: 88, height: 15, radius: 2.1, whorl: 0.50, bare: 1.8, ragged: 1, fine }) },
  { name: 'spruceSlim', card: 'spruce', bark: 'bark', build: (fine = 0) => buildSpruce({ seed: 131, height: 12, radius: 1.55, whorl: 0.42, bare: 0.9, ragged: 0.6, fine }) },
  { name: 'birch', card: 'birch', bark: 'birch', build: (_fine = 0) => buildBroadleaf({ seed: 5, height: 9.5, spread: 3.0, droop: 0.8, sprays: 3000, low: 0.26, open: 1.1, lift: 0.1, leaf: 1 }) },
  { name: 'maple', card: 'maple', bark: 'bark', build: (_fine = 0) => buildBroadleaf({ seed: 61, height: 9, spread: 4.9, droop: 0.3, sprays: 4200, low: 0.22, open: 1.45, lift: 0.05, leaf: 1.32 }) },
] as const;

export const FAR_VIEWS = 8;
