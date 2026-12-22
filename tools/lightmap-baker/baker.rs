//! Pure std-Rust multi-threaded Path-Tracing Global Illumination Lightmap Baker.
//! Compiles directly with `rustc -O tools/lightmap-baker/baker.rs -o baker.exe` (zero crates needed!).
//! Input binary format (little-endian):
//!   u32 triangle_count
//!   For each triangle:
//!     9 * f32 positions (p0, p1, p2)
//!     9 * f32 normals   (n0, n1, n2)
//!     6 * f32 uv2s      (u0,v0, u1,v1, u2,v2)
//!     3 * f32 albedo    (r, g, b linear)
//!     3 * f32 emissive  (r, g, b linear)

use std::env;
use std::fs::File;
use std::io::{BufWriter, Read, Write};
use std::thread;

#[derive(Clone, Copy, Default)]
struct V3 { x: f32, y: f32, z: f32 }

impl V3 {
    #[inline] fn new(x: f32, y: f32, z: f32) -> Self { Self { x, y, z } }
    #[inline] fn add(self, b: V3) -> V3 { V3::new(self.x + b.x, self.y + b.y, self.z + b.z) }
    #[inline] fn sub(self, b: V3) -> V3 { V3::new(self.x - b.x, self.y - b.y, self.z - b.z) }
    #[inline] fn mul(self, s: f32) -> V3 { V3::new(self.x * s, self.y * s, self.z * s) }
    #[inline] fn cmul(self, b: V3) -> V3 { V3::new(self.x * b.x, self.y * b.y, self.z * b.z) }
    #[inline] fn dot(self, b: V3) -> f32 { self.x * b.x + self.y * b.y + self.z * b.z }
    #[inline] fn cross(self, b: V3) -> V3 {
        V3::new(self.y * b.z - self.z * b.y, self.z * b.x - self.x * b.z, self.x * b.y - self.y * b.x)
    }
    #[inline] fn norm(self) -> V3 {
        let l = (self.x * self.x + self.y * self.y + self.z * self.z).sqrt().max(1e-6);
        self.mul(1.0 / l)
    }
}

#[derive(Clone, Copy)]
struct Tri {
    p: [V3; 3],
    n: [V3; 3],
    uv: [[f32; 2]; 3],
    albedo: V3,
    emissive: V3,
    centroid: V3,
}

#[derive(Clone, Copy)]
struct Aabb { min: V3, max: V3 }

impl Aabb {
    fn empty() -> Self {
        Self { min: V3::new(1e30, 1e30, 1e30), max: V3::new(-1e30, -1e30, -1e30) }
    }
    fn grow_pt(&mut self, p: V3) {
        self.min.x = self.min.x.min(p.x); self.min.y = self.min.y.min(p.y); self.min.z = self.min.z.min(p.z);
        self.max.x = self.max.x.max(p.x); self.max.y = self.max.y.max(p.y); self.max.z = self.max.z.max(p.z);
    }
    fn grow_tri(&mut self, t: &Tri) {
        for p in &t.p { self.grow_pt(*p); }
    }
    #[inline]
    fn hit(&self, ro: V3, inv_d: V3, tmax: f32) -> bool {
        let (tx1, tx2) = ((self.min.x - ro.x) * inv_d.x, (self.max.x - ro.x) * inv_d.x);
        let mut tmin = tx1.min(tx2); let mut tmx = tx1.max(tx2).min(tmax);
        let (ty1, ty2) = ((self.min.y - ro.y) * inv_d.y, (self.max.y - ro.y) * inv_d.y);
        tmin = tmin.max(ty1.min(ty2)); tmx = tmx.min(ty1.max(ty2));
        let (tz1, tz2) = ((self.min.z - ro.z) * inv_d.z, (self.max.z - ro.z) * inv_d.z);
        tmin = tmin.max(tz1.min(tz2)); tmx = tmx.min(tz1.max(tz2));
        tmx >= tmin.max(0.0)
    }
}

struct BvhNode {
    aabb: Aabb,
    left: usize,
    right: usize,
    start: usize,
    count: usize,
}

fn build_bvh(nodes: &mut Vec<BvhNode>, tris: &[Tri], indices: &mut [usize], start: usize, end: usize) -> usize {
    let mut aabb = Aabb::empty();
    let mut cbox = Aabb::empty();
    for &ti in &indices[start..end] {
        aabb.grow_tri(&tris[ti]);
        cbox.grow_pt(tris[ti].centroid);
    }
    let count = end - start;
    let node_idx = nodes.len();
    nodes.push(BvhNode { aabb, left: 0, right: 0, start, count });
    if count <= 6 { return node_idx; }

    let ex = cbox.max.x - cbox.min.x;
    let ey = cbox.max.y - cbox.min.y;
    let ez = cbox.max.z - cbox.min.z;
    let axis = if ex >= ey && ex >= ez { 0 } else if ey >= ez { 1 } else { 2 };
    let mid = (start + end) / 2;
    indices[start..end].sort_unstable_by(|&a, &b| {
        let ca = match axis { 0 => tris[a].centroid.x, 1 => tris[a].centroid.y, _ => tris[a].centroid.z };
        let cb = match axis { 0 => tris[b].centroid.x, 1 => tris[b].centroid.y, _ => tris[b].centroid.z };
        ca.partial_cmp(&cb).unwrap_or(std::cmp::Ordering::Equal)
    });
    let left = build_bvh(nodes, tris, indices, start, mid);
    let right = build_bvh(nodes, tris, indices, mid, end);
    nodes[node_idx].left = left;
    nodes[node_idx].right = right;
    nodes[node_idx].count = 0;
    node_idx
}

#[inline]
fn ray_tri(ro: V3, rd: V3, t: &Tri, tmax: f32) -> Option<(f32, f32, f32)> {
    let e1 = t.p[1].sub(t.p[0]);
    let e2 = t.p[2].sub(t.p[0]);
    let h = rd.cross(e2);
    let a = e1.dot(h);
    if a.abs() < 1e-6 { return None; }
    let f = 1.0 / a;
    let s = ro.sub(t.p[0]);
    let u = f * s.dot(h);
    if u < 0.0 || u > 1.0 { return None; }
    let q = s.cross(e1);
    let v = f * rd.dot(q);
    if v < 0.0 || u + v > 1.0 { return None; }
    let dist = f * e2.dot(q);
    if dist > 0.015 && dist < tmax { Some((dist, u, v)) } else { None }
}

fn trace_bvh(nodes: &[BvhNode], tris: &[Tri], indices: &[usize], ro: V3, rd: V3, mut tmax: f32) -> Option<(usize, f32, f32, f32)> {
    let inv_d = V3::new(
        if rd.x.abs() > 1e-7 { 1.0 / rd.x } else { 1e7 },
        if rd.y.abs() > 1e-7 { 1.0 / rd.y } else { 1e7 },
        if rd.z.abs() > 1e-7 { 1.0 / rd.z } else { 1e7 },
    );
    let mut best = None;
    let mut stack = [0usize; 64];
    let mut sp = 1usize;
    stack[0] = 0;
    while sp > 0 {
        sp -= 1;
        let n = &nodes[stack[sp]];
        if !n.aabb.hit(ro, inv_d, tmax) { continue; }
        if n.count > 0 {
            for &ti in &indices[n.start..n.start + n.count] {
                if let Some((d, u, v)) = ray_tri(ro, rd, &tris[ti], tmax) {
                    tmax = d;
                    best = Some((ti, d, u, v));
                }
            }
        } else {
            if sp + 2 < 64 {
                stack[sp] = n.left; sp += 1;
                stack[sp] = n.right; sp += 1;
            }
        }
    }
    best
}

struct Rng(u32);
impl Rng {
    #[inline] fn next(&mut self) -> f32 {
        let mut x = self.0;
        x ^= x << 13; x ^= x >> 17; x ^= x << 5;
        self.0 = x;
        (x as f32) * (1.0 / 4294967296.0)
    }
}

fn cosine_hemisphere(n: V3, rng: &mut Rng) -> V3 {
    let r1 = rng.next();
    let r2 = rng.next();
    let phi = 6.2831853 * r1;
    let sin_t = r2.sqrt();
    let cos_t = (1.0 - r2).sqrt();
    let up = if n.y.abs() < 0.9 { V3::new(0.0, 1.0, 0.0) } else { V3::new(1.0, 0.0, 0.0) };
    let t = up.cross(n).norm();
    let b = n.cross(t);
    t.mul(phi.cos() * sin_t).add(b.mul(phi.sin() * sin_t)).add(n.mul(cos_t)).norm()
}

struct Mood {
    name: &'static str,
    sun_dir: V3,
    sun_col: V3,
    sky_zen: V3,
    sky_hor: V3,
    fill_base: V3,
}

fn sky_eval(d: V3, m: &Mood) -> V3 {
    let h = d.y.max(0.0).min(1.0);
    let base = V3::new(
        m.sky_hor.x + (m.sky_zen.x - m.sky_hor.x) * h.powf(0.55),
        m.sky_hor.y + (m.sky_zen.y - m.sky_hor.y) * h.powf(0.55),
        m.sky_hor.z + (m.sky_zen.z - m.sky_hor.z) * h.powf(0.55),
    );
    let sc = d.dot(m.sun_dir).max(0.0).powf(8.0) * 0.45;
    base.add(m.sun_col.mul(sc))
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("Usage: baker <lm_scene.bin> <out_dir> [size] [samples]");
        std::process::exit(1);
    }
    let size: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(512);
    let samples: usize = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(24);

    let mut raw = Vec::new();
    File::open(&args[1]).expect("open lm_scene.bin").read_to_end(&mut raw).expect("read");
    let mut off = 0usize;
    let read_u32 = |o: &mut usize| -> u32 {
        let v = u32::from_le_bytes(raw[*o..*o + 4].try_into().unwrap()); *o += 4; v
    };
    let read_f32 = |o: &mut usize| -> f32 {
        let v = f32::from_le_bytes(raw[*o..*o + 4].try_into().unwrap()); *o += 4; v
    };

    let count = read_u32(&mut off) as usize;
    let mut tris = Vec::with_capacity(count);
    for _ in 0..count {
        let mut p = [V3::default(); 3];
        let mut n = [V3::default(); 3];
        let mut uv = [[0.0f32; 2]; 3];
        for i in 0..3 { p[i] = V3::new(read_f32(&mut off), read_f32(&mut off), read_f32(&mut off)); }
        for i in 0..3 { n[i] = V3::new(read_f32(&mut off), read_f32(&mut off), read_f32(&mut off)).norm(); }
        for i in 0..3 { uv[i] = [read_f32(&mut off), read_f32(&mut off)]; }
        let albedo = V3::new(read_f32(&mut off), read_f32(&mut off), read_f32(&mut off));
        let emissive = V3::new(read_f32(&mut off), read_f32(&mut off), read_f32(&mut off));
        let centroid = p[0].add(p[1]).add(p[2]).mul(1.0 / 3.0);
        tris.push(Tri { p, n, uv, albedo, emissive, centroid });
    }
    println!("Loaded {} triangles for GI bake ({}x{}, {} spp)", tris.len(), size, size, samples);

    let n_tris = tris.len();
    let mut indices: Vec<usize> = (0..n_tris).collect();
    let mut nodes = Vec::with_capacity(n_tris * 2);
    build_bvh(&mut nodes, &tris, &mut indices, 0, n_tris);

    // Rasterize triangle texel owners (1 pass shared across all 3 moods!)
    let n_pix = size * size;
    let mut texel_tri = vec![u32::MAX; n_pix];
    let mut texel_bary = vec![[0.0f32; 2]; n_pix];
    for (ti, t) in tris.iter().enumerate() {
        let u0 = t.uv[0][0] * size as f32; let v0 = t.uv[0][1] * size as f32;
        let u1 = t.uv[1][0] * size as f32; let v1 = t.uv[1][1] * size as f32;
        let u2 = t.uv[2][0] * size as f32; let v2 = t.uv[2][1] * size as f32;
        let min_x = u0.min(u1).min(u2).floor().max(0.0) as usize;
        let max_x = u0.max(u1).max(u2).ceil().min((size - 1) as f32) as usize;
        let min_y = v0.min(v1).min(v2).floor().max(0.0) as usize;
        let max_y = v0.max(v1).max(v2).ceil().min((size - 1) as f32) as usize;
        let denom = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2);
        if denom.abs() < 1e-4 { continue; }
        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let px = x as f32 + 0.5;
                let py = y as f32 + 0.5;
                let w0 = ((v1 - v2) * (px - u2) + (u2 - u1) * (py - v2)) / denom;
                let w1 = ((v2 - v0) * (px - u2) + (u0 - u2) * (py - v2)) / denom;
                let w2 = 1.0 - w0 - w1;
                if w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02 {
                    let idx = y * size + x;
                    texel_tri[idx] = ti as u32;
                    texel_bary[idx] = [w1.clamp(0.0, 1.0), w2.clamp(0.0, 1.0)];
                }
            }
        }
    }

    let moods = [
        Mood {
            name: "morning",
            sun_dir: V3::new(0.66, 0.42, -0.62).norm(),
            sun_col: V3::new(1.15, 1.06, 0.90),
            sky_zen: V3::new(0.28, 0.48, 0.78),
            sky_hor: V3::new(0.76, 0.85, 0.94),
            fill_base: V3::new(0.22, 0.24, 0.27),
        },
        Mood {
            name: "golden",
            sun_dir: V3::new(-0.72, 0.24, -0.65).norm(),
            sun_col: V3::new(1.35, 0.78, 0.36),
            sky_zen: V3::new(0.24, 0.34, 0.58),
            sky_hor: V3::new(0.92, 0.58, 0.36),
            fill_base: V3::new(0.20, 0.18, 0.22),
        },
        Mood {
            name: "evening",
            sun_dir: V3::new(-0.35, 0.35, -0.87).norm(),
            sun_col: V3::new(0.28, 0.40, 0.65),
            sky_zen: V3::new(0.07, 0.12, 0.24),
            sky_hor: V3::new(0.16, 0.22, 0.36),
            fill_base: V3::new(0.16, 0.14, 0.16),
        },
    ];

    let n_threads = thread::available_parallelism().map(|p| p.get()).unwrap_or(4);
    let nodes_ref = &nodes;
    let tris_ref = &tris;
    let idx_ref = &indices;
    let tt_ref = &texel_tri;
    let tb_ref = &texel_bary;

    for mood in &moods {
        let mut buf = vec![[0.0f32; 3]; n_pix];
        let mut valid = vec![false; n_pix];
        let rows_per_t = (size + n_threads - 1) / n_threads;

        thread::scope(|sc| {
            let chunks: Vec<&mut [[f32; 3]]> = buf.chunks_mut(rows_per_t * size).collect();
            let vchunks: Vec<&mut [bool]> = valid.chunks_mut(rows_per_t * size).collect();
            for (tid, (chunk, vchunk)) in chunks.into_iter().zip(vchunks.into_iter()).enumerate() {
                sc.spawn(move || {
                    let row_start = tid * rows_per_t;
                    let mut rng = Rng((tid as u32 + 1) * 0x9E3779B9 ^ 0xA5A5A5A5);
                    for (local_i, pix) in chunk.iter_mut().enumerate() {
                        let gi = row_start * size + local_i;
                        let ti = tt_ref[gi];
                        if ti == u32::MAX { continue; }
                        let t = &tris_ref[ti as usize];
                        let [bu, bv] = tb_ref[gi];
                        let bw = (1.0 - bu - bv).max(0.0);
                        let pos = t.p[0].mul(bw).add(t.p[1].mul(bu)).add(t.p[2].mul(bv));
                        let norm = t.n[0].mul(bw).add(t.n[1].mul(bu)).add(t.n[2].mul(bv)).norm();
                        let ro = pos.add(norm.mul(0.045));

                        let mut acc = mood.fill_base;
                        for _ in 0..samples {
                            let d1 = cosine_hemisphere(norm, &mut rng);
                            if let Some((h1, _dist1, u1, v1)) = trace_bvh(nodes_ref, tris_ref, idx_ref, ro, d1, 85.0) {
                                let ht = &tris_ref[h1];
                                let mut bounce = ht.emissive.mul(2.4);
                                // Bounce sun light if hit point sees sun!
                                let hw = (1.0 - u1 - v1).max(0.0);
                                let hp = ht.p[0].mul(hw).add(ht.p[1].mul(u1)).add(ht.p[2].mul(v1));
                                let hn = ht.n[0].mul(hw).add(ht.n[1].mul(u1)).add(ht.n[2].mul(v1)).norm();
                                let ndl = hn.dot(mood.sun_dir);
                                if ndl > 0.02 {
                                    if trace_bvh(nodes_ref, tris_ref, idx_ref, hp.add(hn.mul(0.04)), mood.sun_dir, 90.0).is_none() {
                                        bounce = bounce.add(ht.albedo.cmul(mood.sun_col).mul(ndl * 1.1));
                                    }
                                }
                                // Soft second bounce sky approximation
                                let d2 = cosine_hemisphere(hn, &mut rng);
                                if trace_bvh(nodes_ref, tris_ref, idx_ref, hp.add(hn.mul(0.04)), d2, 48.0).is_none() {
                                    bounce = bounce.add(ht.albedo.cmul(sky_eval(d2, mood)).mul(0.55));
                                }
                                acc = acc.add(bounce.mul(1.0 / samples as f32));
                            } else {
                                acc = acc.add(sky_eval(d1, mood).mul(0.68 / samples as f32));
                            }
                        }
                        *pix = [acc.x, acc.y, acc.z];
                        vchunk[local_i] = true;
                    }
                });
            }
        });

        // 4-pass neighbor dilation eliminating UV seam bleeding
        for _ in 0..4 {
            let src = buf.clone();
            let vsrc = valid.clone();
            for y in 0..size {
                for x in 0..size {
                    let i = y * size + x;
                    if vsrc[i] { continue; }
                    let mut sum = [0.0f32; 3];
                    let mut cnt = 0.0f32;
                    for dy in -1i32..=1 {
                        for dx in -1i32..=1 {
                            let nx = x as i32 + dx;
                            let ny = y as i32 + dy;
                            if nx >= 0 && ny >= 0 && nx < size as i32 && ny < size as i32 {
                                let ni = ny as usize * size + nx as usize;
                                if vsrc[ni] {
                                    sum[0] += src[ni][0]; sum[1] += src[ni][1]; sum[2] += src[ni][2];
                                    cnt += 1.0;
                                }
                            }
                        }
                    }
                    if cnt > 0.0 {
                        buf[i] = [sum[0] / cnt, sum[1] / cnt, sum[2] / cnt];
                        valid[i] = true;
                    }
                }
            }
        }

        // Write PPM (V-flipped to match WebGL flipY=false / UV conventions cleanly)
        let out_path = format!("{}/lm_{}.ppm", args[2], mood.name);
        let mut f = BufWriter::new(File::create(&out_path).expect("create ppm"));
        write!(f, "P6\n{} {}\n255\n", size, size).unwrap();
        for y in (0..size).rev() {
            for x in 0..size {
                let c = buf[y * size + x];
                let r = (c[0].clamp(0.0, 1.0).powf(1.0 / 2.2) * 255.0) as u8;
                let g = (c[1].clamp(0.0, 1.0).powf(1.0 / 2.2) * 255.0) as u8;
                let b = (c[2].clamp(0.0, 1.0).powf(1.0 / 2.2) * 255.0) as u8;
                f.write_all(&[r, g, b]).unwrap();
            }
        }
        println!("Baked {}", out_path);
    }
}
