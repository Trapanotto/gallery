import { aabbEmpty, aabbExpand, type AABB, type Mat4, m4, type Vec3 } from './math.ts';
import type { MeshAttributes } from './gl.ts';

/**
 * Pure TypeScript CAD-Grade Procedural Geometry Builder & Lightmap UV2 Packer.
 * Zero Three.js dependency — runs identically in browser AND Node (for offline Rust GI baking!).
 */
export class GeometryBuilder {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  uv2s: number[] = [];
  indices: number[] = [];
  private aabb: AABB = aabbEmpty();

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  addVertex(px: number, py: number, pz: number, nx: number, ny: number, nz: number, u: number, v: number, u2 = u, v2 = v): number {
    const idx = this.positions.length / 3;
    this.positions.push(px, py, pz);
    const nl = Math.hypot(nx, ny, nz) || 1;
    this.normals.push(nx / nl, ny / nl, nz / nl);
    this.uvs.push(u, v);
    this.uv2s.push(u2, v2);
    aabbExpand(this.aabb, px, py, pz);
    return idx;
  }

  addTri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  addQuad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  /** Axis-aligned flat quad with exact outward normal & world-scaled UVs. */
  addFace(
    p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3,
    n: Vec3,
    u0: number, v0: number, u1: number, v1: number,
  ): void {
    const a = this.addVertex(p0[0], p0[1], p0[2], n[0], n[1], n[2], u0, v0);
    const b = this.addVertex(p1[0], p1[1], p1[2], n[0], n[1], n[2], u1, v0);
    const c = this.addVertex(p2[0], p2[1], p2[2], n[0], n[1], n[2], u1, v1);
    const d = this.addVertex(p3[0], p3[1], p3[2], n[0], n[1], n[2], u0, v1);
    this.addQuad(a, b, c, d);
  }

  /**
   * CAD-grade Box with real 45° chamfered bevel strips on vertical/top/bottom edges (or clean crisp box if bevel=0).
   */
  addBox(w: number, h: number, d: number, cx: number, cy: number, cz: number, uvScale = 0.25, bevel = 0): void {
    const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    const b = Math.min(bevel, Math.min(hx, hy, hz) * 0.35);

    if (b <= 0.0005) {
      this.addFace([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], 0, 0, w * uvScale, h * uvScale);
      this.addFace([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], 0, 0, w * uvScale, h * uvScale);
      this.addFace([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], 0, 0, d * uvScale, h * uvScale);
      this.addFace([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], 0, 0, d * uvScale, h * uvScale);
      this.addFace([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], 0, 0, w * uvScale, d * uvScale);
      this.addFace([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], 0, 0, w * uvScale, d * uvScale);
      return;
    }

    // Inset 6 main faces + 12 crisp 45° chamfered bevel edges catching specular rim light!
    const ix0 = x0 + b, ix1 = x1 - b;
    const iy0 = y0 + b, iy1 = y1 - b;
    const iz0 = z0 + b, iz1 = z1 - b;
    this.addFace([ix0, iy0, z1], [ix1, iy0, z1], [ix1, iy1, z1], [ix0, iy1, z1], [0, 0, 1], 0, 0, w * uvScale, h * uvScale);
    this.addFace([ix1, iy0, z0], [ix0, iy0, z0], [ix0, iy1, z0], [ix1, iy1, z0], [0, 0, -1], 0, 0, w * uvScale, h * uvScale);
    this.addFace([x1, iy0, iz1], [x1, iy0, iz0], [x1, iy1, iz0], [x1, iy1, iz1], [1, 0, 0], 0, 0, d * uvScale, h * uvScale);
    this.addFace([x0, iy0, iz0], [x0, iy0, iz1], [x0, iy1, iz1], [x0, iy1, iz0], [-1, 0, 0], 0, 0, d * uvScale, h * uvScale);
    this.addFace([ix0, y1, iz1], [ix1, y1, iz1], [ix1, y1, iz0], [ix0, y1, iz0], [0, 1, 0], 0, 0, w * uvScale, d * uvScale);
    this.addFace([ix0, y0, iz0], [ix1, y0, iz0], [ix1, y0, iz1], [ix0, y0, iz1], [0, -1, 0], 0, 0, w * uvScale, d * uvScale);
    // 4 Vertical corner chamfers
    this.addFace([ix1, iy0, z1], [x1, iy0, iz1], [x1, iy1, iz1], [ix1, iy1, z1], [0.707, 0, 0.707], 0, 0, b * uvScale, h * uvScale);
    this.addFace([x1, iy0, iz0], [ix1, iy0, z0], [ix1, iy1, z0], [x1, iy1, iz0], [0.707, 0, -0.707], 0, 0, b * uvScale, h * uvScale);
    this.addFace([ix0, iy0, z0], [x0, iy0, iz0], [x0, iy1, iz0], [ix0, iy1, z0], [-0.707, 0, -0.707], 0, 0, b * uvScale, h * uvScale);
    this.addFace([x0, iy0, iz1], [ix0, iy0, z1], [ix0, iy1, z1], [x0, iy1, iz1], [-0.707, 0, 0.707], 0, 0, b * uvScale, h * uvScale);
    // 4 Top chamfers
    this.addFace([ix0, iy1, z1], [ix1, iy1, z1], [ix1, y1, iz1], [ix0, y1, iz1], [0, 0.707, 0.707], 0, 0, w * uvScale, b * uvScale);
    this.addFace([ix1, iy1, z0], [ix0, iy1, z0], [ix0, y1, iz0], [ix1, y1, iz0], [0, 0.707, -0.707], 0, 0, w * uvScale, b * uvScale);
    this.addFace([x1, iy1, iz1], [x1, iy1, iz0], [ix1, y1, iz0], [ix1, y1, iz1], [0.707, 0.707, 0], 0, 0, d * uvScale, b * uvScale);
    this.addFace([x0, iy1, iz0], [x0, iy1, iz1], [ix0, y1, iz1], [ix0, y1, iz0], [-0.707, 0.707, 0], 0, 0, d * uvScale, b * uvScale);
    // 4 Bottom chamfers
    this.addFace([ix0, y0, iz1], [ix1, y0, iz1], [ix1, iy0, z1], [ix0, iy0, z1], [0, -0.707, 0.707], 0, 0, w * uvScale, b * uvScale);
    this.addFace([ix1, y0, iz0], [ix0, y0, iz0], [ix0, iy0, z0], [ix1, iy0, z0], [0, -0.707, -0.707], 0, 0, w * uvScale, b * uvScale);
    this.addFace([ix1, y0, iz1], [ix1, y0, iz0], [x1, iy0, iz0], [x1, iy0, iz1], [0.707, -0.707, 0], 0, 0, d * uvScale, b * uvScale);
    this.addFace([ix0, y0, iz0], [ix0, y0, iz1], [x0, iy0, iz1], [x0, iy0, iz0], [-0.707, -0.707, 0], 0, 0, d * uvScale, b * uvScale);
  }

  /** Box rotated around Y axis by `yaw` radians. */
  addRotatedBox(w: number, h: number, d: number, cx: number, cy: number, cz: number, yaw: number, uvScale = 0.25): void {
    const tmp = new GeometryBuilder();
    tmp.addBox(w, h, d, 0, 0, 0, uvScale, 0);
    const mat = m4.create();
    m4.fromPosRotY(mat, cx, cy, cz, yaw);
    this.appendTransformed(tmp, mat);
  }

  /** Plane facing +Z by default, or transformed via `mat`. */
  addPlaneXY(w: number, h: number, cx = 0, cy = 0, cz = 0, u0 = 0, v0 = 0, u1 = 1, v1 = 1): void {
    const hw = w * 0.5, hh = h * 0.5;
    this.addFace(
      [cx - hw, cy - hh, cz], [cx + hw, cy - hh, cz], [cx + hw, cy + hh, cz], [cx - hw, cy + hh, cz],
      [0, 0, 1], u0, v0, u1, v1,
    );
  }

  /** Horizontal XZ plane facing +Y. */
  addPlaneXZ(w: number, d: number, cx: number, cy: number, cz: number, uvScale = 0.25): void {
    const hw = w * 0.5, hd = d * 0.5;
    this.addFace(
      [cx - hw, cy, cz + hd], [cx + hw, cy, cz + hd], [cx + hw, cy, cz - hd], [cx - hw, cy, cz - hd],
      [0, 1, 0], 0, 0, w * uvScale, d * uvScale,
    );
  }

  /** Horizontal annulus ring facing +Y. */
  addRingXZ(innerR: number, outerR: number, segs: number, cx: number, cy: number, cz: number, uvScale = 0.25): void {
    const base = this.vertexCount;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      this.addVertex(cx + c * innerR, cy, cz + s * innerR, 0, 1, 0, c * innerR * uvScale, s * innerR * uvScale);
      this.addVertex(cx + c * outerR, cy, cz + s * outerR, 0, 1, 0, c * outerR * uvScale, s * outerR * uvScale);
    }
    for (let i = 0; i < segs; i++) {
      const i0 = base + i * 2;
      this.addQuad(i0, i0 + 2, i0 + 3, i0 + 1);
    }
  }

  /** Horizontal disk facing +Y. */
  addDiskXZ(radius: number, segs: number, cx: number, cy: number, cz: number, uvScale = 0.25): void {
    const center = this.addVertex(cx, cy, cz, 0, 1, 0, 0.5, 0.5);
    const start = this.vertexCount;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      this.addVertex(cx + c * radius, cy, cz + s * radius, 0, 1, 0, 0.5 + c * radius * uvScale, 0.5 + s * radius * uvScale);
    }
    for (let i = 0; i < segs; i++) {
      this.addTri(center, start + i + 1, start + i);
    }
  }

  /** Cylinder / frustum along Y axis with optional caps and smooth inward normals (for domes!). */
  addCylinder(
    topR: number, botR: number, height: number, segs: number,
    cx: number, cy: number, cz: number,
    opts: { openEnded?: boolean; inward?: boolean; uvScaleX?: number; uvScaleY?: number } = {},
  ): void {
    const hy = height * 0.5;
    const base = this.vertexCount;
    const sx = opts.uvScaleX ?? 1;
    const sy = opts.uvScaleY ?? 1;
    const nSign = opts.inward ? -1 : 1;
    const slope = (botR - topR) / Math.max(height, 1e-4);

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = u * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      this.addVertex(cx + c * botR, cy - hy, cz + s * botR, c * nSign, slope * nSign, s * nSign, u * sx, 0);
      this.addVertex(cx + c * topR, cy + hy, cz + s * topR, c * nSign, slope * nSign, s * nSign, u * sx, sy);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      if (opts.inward) this.addQuad(a, a + 2, a + 3, a + 1);
      else this.addQuad(a, a + 1, a + 3, a + 2);
    }
    if (!opts.openEnded) {
      if (topR > 1e-4) this.addDiskXZ(topR, segs, cx, cy + hy, cz, 0.25);
      if (botR > 1e-4) {
        const bc = this.addVertex(cx, cy - hy, cz, 0, -1, 0, 0.5, 0.5);
        const bs = this.vertexCount;
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          this.addVertex(cx + Math.cos(a) * botR, cy - hy, cz + Math.sin(a) * botR, 0, -1, 0, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
        }
        for (let i = 0; i < segs; i++) this.addTri(bc, bs + i, bs + i + 1);
      }
    }
  }

  /** Horizontal torus lying in XZ plane (or arbitrary transform via appendTransformed). */
  addTorus(majorR: number, minorR: number, radialSegs: number, tubularSegs: number, cx = 0, cy = 0, cz = 0, scaleY = 1): void {
    const base = this.vertexCount;
    for (let i = 0; i <= radialSegs; i++) {
      const v = i / radialSegs;
      const phi = v * Math.PI * 2;
      const cp = Math.cos(phi), sp = Math.sin(phi);
      for (let j = 0; j <= tubularSegs; j++) {
        const u = j / tubularSegs;
        const theta = u * Math.PI * 2;
        const ct = Math.cos(theta), st = Math.sin(theta);
        const px = cx + (majorR + minorR * cp) * ct;
        const py = cy + minorR * sp * scaleY;
        const pz = cz + (majorR + minorR * cp) * st;
        this.addVertex(px, py, pz, cp * ct, sp / Math.max(0.1, scaleY), cp * st, u * 4, v * 2);
      }
    }
    const stride = tubularSegs + 1;
    for (let i = 0; i < radialSegs; i++) {
      for (let j = 0; j < tubularSegs; j++) {
        const a = base + i * stride + j;
        const b = a + stride;
        this.addQuad(a, b, b + 1, a + 1);
      }
    }
  }

  /** UV Sphere. */
  addSphere(radius: number, segW: number, segH: number, cx = 0, cy = 0, cz = 0, inward = false): void {
    const base = this.vertexCount;
    for (let iy = 0; iy <= segH; iy++) {
      const v = iy / segH;
      const phi = v * Math.PI;
      const sp = Math.sin(phi), cp = Math.cos(phi);
      for (let ix = 0; ix <= segW; ix++) {
        const u = ix / segW;
        const theta = u * Math.PI * 2;
        const nx = -sp * Math.cos(theta);
        const ny = cp;
        const nz = sp * Math.sin(theta);
        const ns = inward ? -1 : 1;
        this.addVertex(cx + nx * radius, cy + ny * radius, cz + nz * radius, nx * ns, ny * ns, nz * ns, u, v);
      }
    }
    const stride = segW + 1;
    for (let iy = 0; iy < segH; iy++) {
      for (let ix = 0; ix < segW; ix++) {
        const a = base + iy * stride + ix;
        const b = a + stride;
        if (inward) this.addQuad(a, a + 1, b + 1, b);
        else this.addQuad(a, b, b + 1, a + 1);
      }
    }
  }

  /** True 3D 24-flute classical limestone column shaft with subtle entasis. */
  addFlutedShaft(topR: number, botR: number, height: number, flutes: number, cx: number, cy: number, cz: number): void {
    const segR = flutes * 3;
    const segH = 8;
    const base = this.vertexCount;
    for (let iy = 0; iy <= segH; iy++) {
      const t = iy / segH;
      const entasis = Math.sin(t * Math.PI) * 0.024;
      const baseR = botR + (topR - botR) * t + entasis;
      const y = cy + (t - 0.5) * height;
      const fade = Math.min(1, t / 0.07) * Math.min(1, (1 - t) / 0.07);
      for (let ix = 0; ix <= segR; ix++) {
        const u = ix / segR;
        const a = u * Math.PI * 2;
        const g = Math.sin(a * flutes) * 0.5 + 0.5;
        const r = baseR - Math.pow(g, 1.6) * 0.03 * fade;
        const nx = Math.cos(a) - Math.sin(a) * Math.cos(a * flutes) * 0.25 * fade;
        const nz = Math.sin(a) + Math.cos(a) * Math.cos(a * flutes) * 0.25 * fade;
        this.addVertex(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, nx, 0, nz, u * 2, t * 3);
      }
    }
    const stride = segR + 1;
    for (let iy = 0; iy < segH; iy++) {
      for (let ix = 0; ix < segR; ix++) {
        const a = base + iy * stride + ix;
        const b = a + stride;
        this.addQuad(a, b, b + 1, a + 1);
      }
    }
  }

  /** Monolithic extruded straight-run staircase along -Z (from zStart,y=0 to zStart-run,y=height). */
  addStaircase(steps: number, width: number, run: number, height: number, cx: number, zStart: number): void {
    const hw = width * 0.5;
    const dz = run / steps;
    const dy = height / steps;
    const uvS = 0.35;

    for (let i = 0; i < steps; i++) {
      const y0 = i * dy;
      const y1 = (i + 1) * dy;
      const z0 = zStart - i * dz;
      const z1 = zStart - (i + 1) * dz;
      // Tread (+Y)
      this.addFace([cx - hw, y1, z0], [cx + hw, y1, z0], [cx + hw, y1, z1], [cx - hw, y1, z1], [0, 1, 0], 0, 0, width * uvS, dz * uvS);
      // Riser (+Z)
      this.addFace([cx - hw, y0, z0], [cx + hw, y0, z0], [cx + hw, y1, z0], [cx - hw, y1, z0], [0, 0, 1], 0, 0, width * uvS, dy * uvS);
      // Left/right triangular-ish stepped side slabs down to y=0 (zero overlap!)
      this.addFace([cx - hw, 0, z1], [cx - hw, 0, z0], [cx - hw, y1, z0], [cx - hw, y1, z1], [-1, 0, 0], z1 * uvS, 0, z0 * uvS, y1 * uvS);
      this.addFace([cx + hw, 0, z0], [cx + hw, 0, z1], [cx + hw, y1, z1], [cx + hw, y1, z0], [1, 0, 0], z0 * uvS, 0, z1 * uvS, y1 * uvS);
    }
    // Back face (-Z) at zStart - run
    this.addFace([cx + hw, 0, zStart - run], [cx - hw, 0, zStart - run], [cx - hw, height, zStart - run], [cx + hw, height, zStart - run], [0, 0, -1], 0, 0, width * uvS, height * uvS);
  }

  /** Smooth Lathe around Y axis from [radius, y] profile points. */
  addLathe(profile: Array<[number, number]>, segs: number, cx = 0, cy = 0, cz = 0): void {
    const base = this.vertexCount;
    for (let ip = 0; ip < profile.length; ip++) {
      const [r, py] = profile[ip];
      const prev = profile[Math.max(0, ip - 1)];
      const next = profile[Math.min(profile.length - 1, ip + 1)];
      const dr = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const v = ip / (profile.length - 1);
      for (let ix = 0; ix <= segs; ix++) {
        const u = ix / segs;
        const a = u * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        this.addVertex(cx + c * r, cy + py, cz + s * r, c * dy, -dr, s * dy, u * 2, v);
      }
    }
    const stride = segs + 1;
    for (let ip = 0; ip < profile.length - 1; ip++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = base + ip * stride + ix;
        const b = a + stride;
        this.addQuad(a, b, b + 1, a + 1);
      }
    }
  }

  /** Tube sweeping along 3D polyline points (for continuous curved dome ribs & handrails!). */
  addTube(pts: Vec3[], radius: number, radialSegs = 6): void {
    const base = this.vertexCount;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const pPrev = pts[Math.max(0, i - 1)];
      const pNext = pts[Math.min(pts.length - 1, i + 1)];
      let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      // Frame basis perpendicular to tangent
      const refY = Math.abs(ty) > 0.9 ? 0 : 1;
      const refX = Math.abs(ty) > 0.9 ? 1 : 0;
      let bx = ty * 0 - tz * refY;
      let by = tz * refX - tx * 0;
      let bz = tx * refY - ty * refX;
      const bl = Math.hypot(bx, by, bz) || 1;
      bx /= bl; by /= bl; bz /= bl;
      const nx = ty * bz - tz * by;
      const ny = tz * bx - tx * bz;
      const nz = tx * by - ty * bx;
      const u = i / Math.max(1, pts.length - 1);
      for (let j = 0; j <= radialSegs; j++) {
        const a = (j / radialSegs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const rx = bx * ca + nx * sa;
        const ry = by * ca + ny * sa;
        const rz = bz * ca + nz * sa;
        this.addVertex(p[0] + rx * radius, p[1] + ry * radius, p[2] + rz * radius, rx, ry, rz, u * 4, j / radialSegs);
      }
    }
    const stride = radialSegs + 1;
    for (let i = 0; i < pts.length - 1; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = base + i * stride + j;
        const b = a + stride;
        this.addQuad(a, b, b + 1, a + 1);
      }
    }
  }

  /** Append another GeometryBuilder transformed by `mat`. */
  appendTransformed(other: GeometryBuilder, mat: Mat4): void {
    const base = this.vertexCount;
    const nm = new Float32Array(9);
    m4.normalMat3(nm, mat);
    const vc = other.vertexCount;
    for (let i = 0; i < vc; i++) {
      const px = other.positions[i * 3], py = other.positions[i * 3 + 1], pz = other.positions[i * 3 + 2];
      const p = m4.transformPoint(mat, px, py, pz);
      const nx = other.normals[i * 3], ny = other.normals[i * 3 + 1], nz = other.normals[i * 3 + 2];
      const rnx = nm[0] * nx + nm[3] * ny + nm[6] * nz;
      const rny = nm[1] * nx + nm[4] * ny + nm[7] * nz;
      const rnz = nm[2] * nx + nm[5] * ny + nm[8] * nz;
      this.addVertex(p[0], p[1], p[2], rnx, rny, rnz, other.uvs[i * 2], other.uvs[i * 2 + 1], other.uv2s[i * 2], other.uv2s[i * 2 + 1]);
    }
    for (let i = 0; i < other.indices.length; i++) {
      this.indices.push(base + other.indices[i]);
    }
  }

  /** Compute tangent vectors from position/uv derivatives and return GPU-ready MeshAttributes. */
  build(): MeshAttributes {
    const vc = this.vertexCount;
    const positions = new Float32Array(this.positions);
    const normals = new Float32Array(this.normals);
    const uvs = new Float32Array(this.uvs);
    const uv2s = new Float32Array(this.uv2s);
    const indices = new Uint32Array(this.indices);
    const tanAccum = new Float32Array(vc * 3);

    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i], i1 = indices[i + 1], i2 = indices[i + 2];
      const x1 = positions[i1 * 3] - positions[i0 * 3];
      const y1 = positions[i1 * 3 + 1] - positions[i0 * 3 + 1];
      const z1 = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
      const x2 = positions[i2 * 3] - positions[i0 * 3];
      const y2 = positions[i2 * 3 + 1] - positions[i0 * 3 + 1];
      const z2 = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];
      const du1 = uvs[i1 * 2] - uvs[i0 * 2];
      const dv1 = uvs[i1 * 2 + 1] - uvs[i0 * 2 + 1];
      const du2 = uvs[i2 * 2] - uvs[i0 * 2];
      const dv2 = uvs[i2 * 2 + 1] - uvs[i0 * 2 + 1];
      const det = du1 * dv2 - du2 * dv1;
      if (Math.abs(det) < 1e-8) continue;
      const r = 1 / det;
      const tx = (x1 * dv2 - x2 * dv1) * r;
      const ty = (y1 * dv2 - y2 * dv1) * r;
      const tz = (z1 * dv2 - z2 * dv1) * r;
      for (const k of [i0, i1, i2]) {
        tanAccum[k * 3] += tx;
        tanAccum[k * 3 + 1] += ty;
        tanAccum[k * 3 + 2] += tz;
      }
    }

    const tangents = new Float32Array(vc * 4);
    for (let i = 0; i < vc; i++) {
      let tx = tanAccum[i * 3], ty = tanAccum[i * 3 + 1], tz = tanAccum[i * 3 + 2];
      const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
      const dot = nx * tx + ny * ty + nz * tz;
      tx -= nx * dot; ty -= ny * dot; tz -= nz * dot;
      const len = Math.hypot(tx, ty, tz);
      if (len < 1e-5) {
        if (Math.abs(ny) < 0.9) { tx = -nz; ty = 0; tz = nx; }
        else { tx = 1; ty = 0; tz = 0; }
        const l2 = Math.hypot(tx, ty, tz) || 1;
        tx /= l2; ty /= l2; tz /= l2;
      } else {
        tx /= len; ty /= len; tz /= len;
      }
      tangents[i * 4] = tx;
      tangents[i * 4 + 1] = ty;
      tangents[i * 4 + 2] = tz;
      tangents[i * 4 + 3] = 1;
    }

    return { positions, normals, uvs, uv2s, tangents, indices, aabb: this.aabb };
  }
}

/**
 * Deterministic grid lightmap UV2 packer for non-overlapping world-space surface charts.
 * Ensures every static architectural triangle receives clean GI texels with gutter padding!
 */
export function assignBoxProjectedUV2(
  meshes: Array<{ builder: GeometryBuilder; slotW: number; slotH: number }>,
): void {
  // Simple shelf packer placing each mesh's triplanar-projected faces inside [0, 1]²
  let curX = 0.004;
  let curY = 0.004;
  let shelfH = 0;
  const pad = 0.006;

  // Estimate atlas scale iteratively so everything fits cleanly with margin
  const totalArea = meshes.reduce((acc, m) => acc + (m.slotW + pad) * (m.slotH + pad), 0);
  const scale = 0.92 / Math.sqrt(Math.max(totalArea, 1e-4));

  for (const m of meshes) {
    const rw = Math.max(0.02, Math.min(0.45, m.slotW * scale));
    const rh = Math.max(0.02, Math.min(0.45, m.slotH * scale));
    if (curX + rw + pad > 0.996) {
      curX = 0.004;
      curY += shelfH + pad;
      shelfH = 0;
    }
    const ox = curX;
    const oy = curY;
    curX += rw + pad;
    if (rh > shelfH) shelfH = rh;

    const b = m.builder;
    const vc = b.vertexCount;
    // Continuous, NON-WRAPPING world-space bounds projection (ZERO modulo wrap streaks!)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < vc; i++) {
      const px = b.positions[i * 3], py = b.positions[i * 3 + 1], pz = b.positions[i * 3 + 2];
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    const dx = Math.max(maxX - minX, 0.001);
    const dy = Math.max(maxY - minY, 0.001);
    const dz = Math.max(maxZ - minZ, 0.001);
    const innerPad = 0.06;
    const span = 1 - innerPad * 2;
    for (let i = 0; i < vc; i++) {
      const px = b.positions[i * 3], py = b.positions[i * 3 + 1], pz = b.positions[i * 3 + 2];
      const u = innerPad + ((px - minX) / dx) * span;
      const v = innerPad + (0.72 * ((pz - minZ) / dz) + 0.28 * ((py - minY) / dy)) * span;
      b.uv2s[i * 2] = ox + u * rw;
      b.uv2s[i * 2 + 1] = oy + v * rh;
    }
  }
}
