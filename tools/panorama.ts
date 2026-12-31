// Bakes the view from the lake terrace into public/pano.webp and public/pano-s.webp.
//
//   node tools/panorama.ts [--cache dir] [--spp n] [--scale n] [--map] [--grade] [--draft]
//   --grade reuses the last render, --draft writes nothing to public/, --map shows the terrain only
//
// 1. A 30 km square of alpine terrain is grown on the CPU: tectonic uplift against river incision
//    (implicit stream power law) with talus limits, refined from 117 m to 15 m cells.
// 2. Headless Edge amplifies it to 3.7 m cells (gullies, strata, rock), then ray-marches it with
//    individual conifers, sun shadows, one sky bounce, aerial haze and volumetric clouds, in tiles.
// 3. The linear result is graded and encoded with sharp.
//
// Mapping: u -> azimuth u*PI, direction (-cos, 0, -sin); t (0 bottom .. 1 top) -> 90deg*(0.45t+0.55t^2).
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright-core'
import sharp from 'sharp'

const arg = (name: string, fallback = '') => {
  const i = process.argv.indexOf('--' + name)
  return i < 0 ? fallback : (process.argv[i + 1] ?? '')
}
const flag = (name: string) => process.argv.includes('--' + name)
const root = fileURLToPath(new URL('..', import.meta.url))
const cache = arg('cache', join(tmpdir(), 'gallery-panorama'))
mkdirSync(cache, { recursive: true })

const W = 4096
const H = 1024
/** Terrain square: x from -15 to 15 km (east), n from -1.5 to 28.5 km (north). */
const SIZE = 30000
const X0 = -15000
const N0 = -1500

// ---------------------------------------------------------------- terrain

const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = Math.imul(h ^ (h >>> 16), 2246822519)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
const noise = (x: number, y: number, s: number) => {
  const i = Math.floor(x)
  const j = Math.floor(y)
  let f = x - i
  let g = y - j
  f = f * f * f * (f * (f * 6 - 15) + 10)
  g = g * g * g * (g * (g * 6 - 15) + 10)
  const a = hash(i, j, s)
  const b = hash(i + 1, j, s)
  const c = hash(i, j + 1, s)
  const d = hash(i + 1, j + 1, s)
  return (a + (b - a) * f) * (1 - g) + (c + (d - c) * f) * g
}
const fbm = (x: number, y: number, s: number, o: number) => {
  let v = 0
  let a = 0.5
  for (let i = 0; i < o; i++) {
    v += a * (noise(x, y, s + i) * 2 - 1)
    a *= 0.5
    x = x * 2.03 + 11.3
    y = y * 2.03 - 7.1
  }
  return v
}

/** Signed distance to the lake shore in metres, positive on land. */
const shore = (x: number, n: number) => {
  const k = n / 1000
  const centre = 900 * smooth(1, 6, k) + 1500 * smooth(5, 10, k) + 700 * smooth(10, 15, k)
  const half = 3000 - 1500 * smooth(0.5, 5, k) - 700 * smooth(5, 10, k) - 250 * smooth(10, 14, k)
  let d = Math.abs(x - centre) - half
  d += 420 * fbm(x / 1700, n / 1700, 5, 4)
  // the delta with the village, east shore
  d = Math.max(d, 620 - Math.hypot((x - 2750) * 0.9, n - 3300))
  return Math.max(d, (k - 13.6) * 1000)
}
/** Valley floors that stay flat although they are land. */
const flat = (x: number, n: number) => {
  const k = n / 1000
  const axis = 3100 + 900 * smooth(14, 18, k) + 5500 * smooth(17, 23, k)
  const valley = smooth(900, 250, Math.abs(x - axis + 300 * Math.sin(k * 0.9))) * smooth(12, 13.5, k)
  const delta = smooth(1000, 350, Math.hypot(x - 2900, n - 3300))
  return Math.max(valley, delta)
}

type Peak = [x: number, n: number, height: number, radius: number]
/** Where the picture wants summits; the erosion decides what they look like. */
const peaks: Peak[] = [
  [-6900, 700, 1500, 2600],
  [-5600, 3300, 1750, 2300],
  [-3300, 6300, 2150, 2300],
  [-1500, 10200, 2500, 2600],
  [-6500, 9500, 2500, 3000],
  [5300, 800, 1450, 2100],
  [6000, 4300, 2050, 2300],
  [5000, 7900, 1950, 2100],
  [7300, 10800, 2650, 2900],
  [0, 16500, 2700, 3000],
  [8200, 15500, 2700, 2700],
  [-200, 23500, 2600, 3000],
  [4500, 23000, 2550, 2000],
  [2600, 26500, 2700, 2500],
  [6400, 26500, 2700, 2300],
  [-7500, 17500, 2800, 3500],
  [10500, 3000, 2200, 3000],
  [-10500, 4500, 2300, 3200],
]
const target = (x: number, n: number) => {
  let v = 0
  let s = 1e-6
  for (const [px, pn, h, r] of peaks) {
    const w = Math.exp(-((x - px) ** 2 + (n - pn) ** 2) / (r * r * 1.1))
    v += w * w * h
    s += w * w
  }
  const m = v / s
  const c = clamp(s * 6)
  return 1500 * (1 - c) + m * c
}

let lcg = 12345
const random = () => (lcg = (Math.imul(lcg, 1664525) + 1013904223) | 0) / 4294967296 + 0.5

function flood(h: Float32Array, base: Uint8Array, w: number, order: Int32Array) {
  // Priority flood: fills pits by a hair and returns land cells from the lake upwards.
  const n = w * w
  const heap = new Int32Array(n + 1)
  let size = 0
  const seen = new Uint8Array(n)
  const push = (c: number) => {
    let i = ++size
    const k = h[c]
    while (i > 1) {
      const p = i >> 1
      if (h[heap[p]] <= k) break
      heap[i] = heap[p]
      i = p
    }
    heap[i] = c
  }
  const pop = () => {
    const top = heap[1]
    const last = heap[size--]
    const k = h[last]
    let i = 1
    for (;;) {
      let c = i * 2
      if (c > size) break
      if (c < size && h[heap[c + 1]] < h[heap[c]]) c++
      if (h[heap[c]] >= k) break
      heap[i] = heap[c]
      i = c
    }
    heap[i] = last
    return top
  }
  for (let c = 0; c < n; c++)
    if (base[c]) {
      seen[c] = 1
      push(c)
    }
  let count = 0
  while (size) {
    const c = pop()
    if (!base[c]) order[count++] = c
    const x = c % w
    const y = (c / w) | 0
    const low = h[c] + 0.002
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const X = x + i
        const Y = y + j
        if (X < 0 || Y < 0 || X >= w || Y >= w) continue
        const q = Y * w + X
        if (seen[q]) continue
        seen[q] = 1
        if (h[q] < low) h[q] = low
        push(q)
      }
  }
  return count
}

function erode(h: Float32Array, w: number, steps: number, dt: number, area: Float32Array) {
  const n = w * w
  const dx = SIZE / w
  const base = new Uint8Array(n)
  const lift = new Float32Array(n)
  const talus = new Float32Array(n)
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const c = y * w + x
      const X = X0 + (x + 0.5) * dx
      const N = N0 + (y + 0.5) * dx
      const d = shore(X, N)
      const f = flat(X, N)
      base[c] = d < 0 ? 1 : 0
      if (y === w - 1 && f > 0.6) base[c] = 1
      const u = target(X, N) / 1900
      const vary = 1 + 0.55 * fbm(X / 2300, N / 2300, 40, 3)
      lift[c] = 250 * u * vary * smooth(-100, 1300, d) * (1 - f)
      // resistant and weak rock: some faces stand at 60 degrees, others lie at 32
      const rock = fbm(X / 1300 + 9, N / 1300, 60, 6)
      talus[c] = (0.92 + 1.15 * rock + 0.35 * smooth(500, 0, d)) * (1 - 0.93 * f)
      if (talus[c] < 0.05) talus[c] = 0.05
    }
  const order = new Int32Array(n)
  const receiver = new Int32Array(n)
  const length = new Float32Array(n)
  for (let step = 0; step < steps; step++) {
    for (let c = 0; c < n; c++) if (base[c]) h[c] = 0
    const count = flood(h, base, w, order)
    area.fill(dx * dx)
    for (let k = 0; k < count; k++) {
      const c = order[k]
      const x = c % w
      const y = (c / w) | 0
      let best = 0
      let to = c
      let len = dx
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          if (!i && !j) continue
          const X = x + i
          const Y = y + j
          if (X < 0 || Y < 0 || X >= w || Y >= w) continue
          const q = Y * w + X
          if (h[q] >= h[c]) continue
          const l = i && j ? dx * Math.SQRT2 : dx
          // a little randomness keeps channels from locking to eight directions
          const s = ((h[c] - h[q]) / l) * (0.45 + 1.1 * random())
          if (s > best) {
            best = s
            to = q
            len = l
          }
        }
      receiver[c] = to
      length[c] = len
    }
    for (let k = count - 1; k >= 0; k--) {
      const c = order[k]
      if (receiver[c] !== c) area[receiver[c]] += area[c]
    }
    for (let k = 0; k < count; k++) {
      const c = order[k]
      const r = receiver[c]
      const F = r === c ? 0 : (dt * Math.sqrt(area[c])) / length[c]
      let v = (h[c] + dt * lift[c] + F * h[r]) / (1 + F)
      // random toughness turns the octagonal metric of the grid into a round one
      const top = h[r] + talus[c] * length[c] * (0.35 + 1.5 * random())
      if (v > top && r !== c) v = top
      h[c] = v
    }
  }
}

function resize(a: Float32Array, w: number, v: number, rough: number) {
  const b = new Float32Array(v * v)
  const k = w / v
  for (let y = 0; y < v; y++)
    for (let x = 0; x < v; x++) {
      const fx = clamp((x + 0.5) * k - 0.5, 0, w - 1.001)
      const fy = clamp((y + 0.5) * k - 0.5, 0, w - 1.001)
      const i = fx | 0
      const j = fy | 0
      const f = fx - i
      const g = fy - j
      const c = j * w + i
      b[y * v + x] =
        (a[c] * (1 - f) + a[c + 1] * f) * (1 - g) +
        (a[c + w] * (1 - f) + a[c + w + 1] * f) * g +
        rough * (hash(x, y, 99) - 0.5)
    }
  return b
}

function terrain(): { height: Float32Array; area: Float32Array; w: number } {
  const w = 2048
  const file = join(cache, 'terrain.f32')
  if (existsSync(file)) {
    const b = readFileSync(file)
    const all = new Float32Array(b.buffer, b.byteOffset, w * w * 2)
    return { height: all.subarray(0, w * w), area: all.subarray(w * w), w }
  }
  let g = 256
  let h = new Float32Array(g * g)
  for (let i = 0; i < g * g; i++) h[i] = 60 * hash(i, 0, 3)
  let area = new Float32Array(g * g)
  const plan: [number, number, number][] = [
    [256, 70, 0.2],
    [512, 16, 0.12],
    [1024, 9, 0.07],
    [2048, 5, 0.04],
  ]
  for (const [size, steps, dt] of plan) {
    const t = performance.now()
    if (size !== g) h = resize(h, g, size, (SIZE / size) * 0.25)
    g = size
    area = new Float32Array(g * g)
    erode(h, g, steps, dt, area)
    // steer the summits to the composition once the drainage exists
    if (g < 1024) steer(h, g)
    console.log(`terrain ${size}: ${((performance.now() - t) / 1000).toFixed(1)} s`)
  }
  for (let y = 0; y < g; y++)
    for (let x = 0; x < g; x++) {
      const d = shore(X0 + ((x + 0.5) * SIZE) / g, N0 + ((y + 0.5) * SIZE) / g)
      if (d < 0) h[y * g + x] = Math.max(-30, d * 0.2)
    }
  const all = new Float32Array(g * g * 2)
  all.set(h)
  all.set(area, g * g)
  writeFileSync(file, new Uint8Array(all.buffer))
  return { height: h, area, w: g }
}

function steer(h: Float32Array, g: number) {
  // local maxima on a 32x32 board, blurred, against the wanted envelope
  const m = 32
  const k = g / m
  let top = new Float32Array(m * m)
  for (let y = 0; y < g; y++)
    for (let x = 0; x < g; x++) {
      const c = ((y / k) | 0) * m + ((x / k) | 0)
      top[c] = Math.max(top[c], h[y * g + x])
    }
  const spread = (f: (a: number, b: number, w: number) => number, finish: boolean) => {
    const out = new Float32Array(m * m)
    for (let y = 0; y < m; y++)
      for (let x = 0; x < m; x++) {
        let v = 0
        let s = 0
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const X = clamp(x + i, 0, m - 1)
            const Y = clamp(y + j, 0, m - 1)
            const w = 1 / (1 + i * i + j * j)
            v = f(v, top[Y * m + X], w)
            s += w
          }
        out[y * m + x] = finish ? v / s : v
      }
    top = out
  }
  spread((a, b) => Math.max(a, b), false)
  spread((a, b, w) => a + b * w, true)
  spread((a, b, w) => a + b * w, true)
  for (let y = 0; y < g; y++)
    for (let x = 0; x < g; x++) {
      const fx = clamp((x + 0.5) / k - 0.5, 0, m - 1.001)
      const fy = clamp((y + 0.5) / k - 0.5, 0, m - 1.001)
      const i = fx | 0
      const j = fy | 0
      const a = top[j * m + i] * (1 - fx + i) + top[j * m + i + 1] * (fx - i)
      const b = top[(j + 1) * m + i] * (1 - fx + i) + top[(j + 1) * m + i + 1] * (fx - i)
      const t = a * (1 - fy + j) + b * (fy - j)
      const want = target(X0 + ((x + 0.5) * SIZE) / g, N0 + ((y + 0.5) * SIZE) / g)
      h[y * g + x] *= clamp(want / Math.max(200, t), 0.35, 2.6)
    }
}

async function shade(h: Float32Array, w: number, file: string) {
  const v = 1500
  const out = Buffer.alloc(v * v * 3)
  const at = (x: number, y: number) => h[clamp(y | 0, 0, w - 1) * w + clamp(x | 0, 0, w - 1)]
  const k = w / v
  const e = 1
  for (let y = 0; y < v; y++)
    for (let x = 0; x < v; x++) {
      const X = x * k
      const Y = (v - 1 - y) * k
      const s = SIZE / w
      const gx = (at(X + e, Y) - at(X - e, Y)) / (2 * e * s)
      const gn = (at(X, Y + e) - at(X, Y - e)) / (2 * e * s)
      const l = clamp((0.6 * gx + 0.35 * -gn + 0.7) / Math.hypot(gx, gn, 1))
      const z = at(X, Y)
      const o = (y * v + x) * 3
      const t = z / 3000
      out[o] = z <= 0 ? 40 : 255 * l * (0.4 + 0.6 * t)
      out[o + 1] = z <= 0 ? 70 : 255 * l * (0.5 + 0.5 * t)
      out[o + 2] = z <= 0 ? 120 : 255 * l * (0.35 + 0.65 * t)
    }
  await sharp(out, { raw: { width: v, height: v, channels: 3 } }).png().toFile(file)
}

const land = terrain()
if (flag('map')) {
  await shade(land.height, land.w, join(cache, 'map.png'))
  process.exit()
}

// ---------------------------------------------------------------- shaders

const common = /* glsl */ `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
const float SIZE = ${SIZE}.0; const vec2 ORG = vec2(${X0}.0, ${N0}.0);
// x east, y up, z NORTH in this file
const vec3 SUN = normalize(vec3(-0.72, 0.62, -0.30));
uvec2 pcg(uvec2 v) {
  v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; return v;
}
vec2 h2(vec2 p) { return vec2(pcg(uvec2(ivec2(floor(p)) + 70000))) / 4294967295.0; }
float h1(vec2 p) { return h2(p).x; }
float vn(vec2 p) {
  vec2 i = floor(p), f = p - i; f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.0), f.x), f.y);
}
const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p, int o) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < o; i++) { v += a * (vn(p) * 2.0 - 1.0); p = ROT * p * 2.03 + 17.7; a *= 0.5; }
  return v;
}
float ridge(vec2 p, int o) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < o; i++) { v += a * (1.0 - abs(vn(p) * 2.0 - 1.0) * 2.0); p = ROT * p * 2.07 + 9.1; a *= 0.5; }
  return v;
}
`

const vertex = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`

/** 2048 -> 8192: gullies that follow the slope, tilted limestone beds, broken rock. */
const amplify = /* glsl */ `${common}
uniform sampler2D uHeight, uArea; uniform float uSize; out vec4 o;
float H(vec2 uv) { return textureLod(uHeight, uv, 0.0).r; }
float cubic(vec2 uv) {
  float n = 2048.0; vec2 p = uv * n - 0.5, i = floor(p), f = p - i;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 a = w0 + w1, b = w2 + w3, p0 = (i - 0.5 + w1 / a) / n + 0.0, p1 = (i + 1.5 + w3 / b) / n;
  return (H(p0) * a.x + H(vec2(p1.x, p0.y)) * b.x) * a.y + (H(vec2(p0.x, p1.y)) * a.x + H(p1) * b.x) * b.y;
}
vec3 gully(vec2 p, vec2 dir) {
  vec2 ip = floor(p), fp = p - ip; vec3 v = vec3(0); float wt = 0.0;
  for (int i = -2; i <= 1; i++) for (int j = -2; j <= 1; j++) {
    vec2 e = vec2(i, j), pp = fp + e - h2(ip - e) * 0.5; float w = exp(-dot(pp, pp) * 2.0);
    float m = dot(pp, dir) * 6.2832; wt += w; v += vec3(cos(m), -sin(m) * dir) * w;
  }
  return v / wt;
}
float beds(float s, float period, float hard) {
  float k = s / period, f = fract(k), g = smoothstep(0.0, 0.42, f) * 0.80 + 0.20 * f;
  return (mix(f, g, hard) - f) * period;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize, p = ORG + uv * SIZE;
  float h = cubic(uv), e = 1.2 / 2048.0;
  h += 0.0001 * h * max(h, 0.0); // summits sharpen, valleys stay
  vec2 g = vec2(cubic(uv + vec2(e, 0)) - cubic(uv - vec2(e, 0)), cubic(uv + vec2(0, e)) - cubic(uv - vec2(0, e))) / (2.0 * e * SIZE);
  float s = length(g), land = smoothstep(2.0, 40.0, h);
  float steep = smoothstep(0.45, 1.0, s);
  vec2 dir = vec2(g.y, -g.x) / max(s, 0.001) * smoothstep(0.1, 0.7, s) * 1.1;
  float f = 1.0 / 210.0, a = mix(11.0, 19.0, smoothstep(600.0, 1500.0, h)); vec3 v = vec3(0);
  vec2 warp = vec2(fbm(p / 300.0, 3), fbm(p / 300.0 + 40.0, 3)) * 60.0;
  for (int i = 0; i < 5; i++) {
    vec3 q = gully((p + warp) * f, dir + v.zy * vec2(1, -1) * 0.7) * a; v += q * vec3(1.0, 1.0 / 17.0, 1.0 / 17.0);
    f *= 2.0; a *= 0.47;
  }
  h += v.x * land * smoothstep(0.15, 0.9, s);
  h += land * steep * (ridge(p / 170.0, 6) * mix(9.0, 24.0, smoothstep(700.0, 1700.0, h)) + ridge(p / 34.0 + 50.0, 4) * 4.0);
  h += land * fbm(p / 60.0, 5) * 3.5;
  // beds dip gently to the east and are gently folded
  float bed = h + 0.16 * p.x - 0.07 * p.y + 160.0 * fbm(p / 2600.0, 3) + 14.0 * fbm(p / 160.0, 3);
  bed += 110.0 * (vn(vec2(bed / 170.0, 4.0)) - 0.5) + 30.0 * (vn(vec2(bed / 41.0, 8.0)) - 0.5);
  float hard = land * smoothstep(0.75, 1.25, s) * smoothstep(-0.12, 0.35, fbm(p / 900.0 + 5.0, 5));
  h += beds(bed, 118.0, hard) * 0.55 + beds(bed + 31.0, 41.0, hard) * 0.7 + beds(bed, 14.0, hard) * 0.7;
  h += 6.0 * smoothstep(13450.0, 14300.0, p.y) * smoothstep(-1.0, 0.0, h);
  o = vec4(h, 0, 0, 1);
}`

/** What grows or lies where: r forest, g snow, b bare rock, a meadow. */
const cover = /* glsl */ `${common}
uniform sampler2D uHeight, uArea; uniform float uSize; out vec4 o;
float H(vec2 uv) { return textureLod(uHeight, uv, 0.0).r; }
vec2 grad(vec2 uv, float r) {
  float e = r / SIZE;
  return vec2(H(uv + vec2(e, 0)) - H(uv - vec2(e, 0)), H(uv + vec2(0, e)) - H(uv - vec2(0, e))) / (2.0 * r);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize, p = ORG + uv * SIZE;
  float h = H(uv), fine = length(grad(uv, 7.0)), mid = length(grad(uv, 28.0)); vec2 g = grad(uv, 70.0); float wide = length(g);
  float flow = log2(max(1.0, textureLod(uArea, uv, 0.0).r / 214.0));
  float n = fbm(p / 420.0, 6), n2 = fbm(p / 1500.0 + 8.0, 4), n3 = fbm(p / 90.0 + 3.0, 4);
  // hollow or crest
  float e = 55.0 / SIZE;
  float curve = (H(uv + vec2(e, 0)) + H(uv - vec2(e, 0)) + H(uv + vec2(0, e)) + H(uv - vec2(0, e)) - 4.0 * h) / 55.0;
  float rock = smoothstep(1.06, 1.46, mix(mid, wide * 1.12, 0.62) + 0.12 * (fine - mid) + n3 * 0.34 + n * 0.22 - 0.16 + 0.42 * smoothstep(500.0, 1500.0, h + 500.0 * n2));
  float line = 1150.0 + 330.0 * n2 + 260.0 * n;
  float gentle = smoothstep(0.55, 0.30, wide + n * 0.25);
  float meadow = max(gentle * smoothstep(-0.15, 0.12, n2 + 0.5 * n) , smoothstep(0.42, 0.2, wide) * smoothstep(-0.3, 0.0, n));
  float forest = smoothstep(130.0, -160.0, h - line) * (1.0 - meadow) * (1.0 - rock);
  forest = max(forest, 0.07 * step(0.5, 1.0 - rock) * smoothstep(100.0, -100.0, h - line));
  forest *= smoothstep(1.0, 5.0, h) * (1.0 - 0.9 * smoothstep(10.0, 13.0, flow + 3.0 * n3) * smoothstep(100.0, 500.0, h));
  float snowline = 1330.0 + 200.0 * n2 + 160.0 * n - 500.0 * clamp(curve, -0.4, 1.0) + 160.0 * (dot(normalize(vec3(-g.x, 1.0, -g.y)), SUN) - 0.4);
  float snow = smoothstep(-90.0, 260.0, h - snowline) * smoothstep(1.85, 1.25, mix(fine, mid, 0.75) + n3 * 0.45 - 0.75 * smoothstep(1700.0, 2600.0, h));
  snow = max(snow, smoothstep(2000.0, 2700.0, h + 300.0 * n) * smoothstep(1.9, 1.2, mix(fine, mid, 0.5)));
  o = vec4(forest, snow, rock, meadow);
}`

const scene = /* glsl */ `${common}
uniform sampler2D uHeight, uCover; uniform vec4 uTile; uniform vec2 uFrame; uniform int uSample; out vec4 o;
const float PI = 3.14159265;
const vec3 SUNLIGHT = vec3(1.72, 1.22, 0.68) * 1.1;
uint seed; float rnd() { seed = seed * 747796405u + 2891336453u; uint w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u; return float((w >> 22u) ^ w) / 4294967295.0; }

vec2 toUv(vec2 p) { return (p - ORG) / SIZE; }
float ground(vec2 p) { return textureLod(uHeight, toUv(p), 0.0).r; }
vec4 coverAt(vec2 p) { return textureLod(uCover, toUv(p), 0.0); }

// ---- things standing on the ground: conifers, a few broadleaf crowns, houses
float cone(vec2 p, vec2 c, float forest, out vec2 centre, out vec2 r) {
  r = h2(c + 900.0); centre = (c + 0.5 + (h2(c) - 0.5) * 0.85) * 6.6;
  if (r.x > forest * 1.05) return 0.0;
  float H = mix(11.0, 29.0, r.y * r.y * 0.6 + 0.4 * fract(r.x * 37.0)) * (0.55 + 0.45 * forest), R = H * 0.165 + 0.6;
  return H * (1.0 - length(p - centre) / R);
}
float trees(vec2 p, float forest, out vec2 centre, out vec2 id) {
  float best = 0.0; if (forest < 0.02) return 0.0;
  vec2 b = floor(p / 6.6 - 0.5);
  for (int i = 0; i < 4; i++) {
    vec2 c, r; float t = cone(p, b + vec2(i & 1, i >> 1), forest, c, r);
    if (t > best) { best = t; centre = c; id = r; }
  }
  return best;
}
const vec2 VILLAGE = vec2(2820, 3260);
float houses(vec2 p, out vec2 id, out float roof) {
  float best = 0.0; vec2 q0 = p - VILLAGE; float r = length(q0); roof = 0.0;
  if (r > 620.0) return 0.0;
  mat2 m = mat2(0.94, 0.34, -0.34, 0.94); vec2 q = m * q0, c = floor(q / 27.0);
  id = h2(c + 333.0);
  if (id.x < mix(0.85, 0.05, smoothstep(120.0, 600.0, r))) {
    vec2 d = q - (c + 0.5 + (h2(c + 77.0) - 0.5) * 0.35) * 27.0; if (id.y > 0.5) d = d.yx;
    vec2 a = abs(d), s = vec2(5.5 + 2.5 * id.y, 7.0 + 3.0 * fract(id.x * 13.0));
    if (a.x < s.x && a.y < s.y) { float wall = 6.0 + 4.0 * fract(id.y * 7.0); best = wall + (s.x - a.x) * 0.75; roof = 1.0; if (s.x - a.x < 0.7 || s.y - a.y < 0.7) roof = 0.0; }
  }
  // the church
  vec2 k = m * (p - VILLAGE - vec2(-70, 20)); vec2 a = abs(k);
  if (a.x < 3.4 && a.y < 3.4) { best = 24.0 + (3.4 - max(a.x, a.y)) * 5.5; roof = max(a.x, a.y) < 3.0 ? 1.0 : 0.0; id = vec2(0.5, 0.1); }
  return best;
}
float canopyBump(vec2 p) { vec2 a, b; float r; return max(trees(p, coverAt(p).r, a, b), houses(p, a, r)); }

// ---- sky
vec3 sky(vec3 d) {
  float e = max(d.y, 0.0), mu = dot(d, SUN);
  vec3 zen = vec3(0.066, 0.165, 0.365);
  vec3 c = zen + (vec3(0.30, 0.46, 0.62) - zen) * exp(-3.6 * e) + vec3(0.42, 0.29, 0.10) * exp(-10.0 * e);
  float side = clamp(0.5 - 0.5 * d.x / max(0.02, length(d.xz)), 0.0, 1.0);
  c += vec3(0.30, 0.20, 0.07) * pow(side, 2.5) * exp(-5.0 * e);
  c += vec3(0.34, 0.27, 0.17) * exp((mu - 1.0) * 6.0) * (0.35 + 0.65 * exp(-3.0 * e));
  return mix(c, zen, smoothstep(0.86, 0.997, d.y));
}
vec3 hazeColour(vec3 d) {
  vec3 q = normalize(vec3(d.x, 0.035, d.z)); return sky(q) * vec3(0.90, 0.95, 1.0) + vec3(0.24, 0.16, 0.06) * pow(clamp(0.5 - 0.5 * q.x, 0.0, 1.0), 3.0);
}
vec3 transmit(float dy, float t) {
  float k = max(abs(dy), 1e-4) * t;
  float r = 8000.0 * (1.0 - exp(-k / 8000.0)) / k * t, m = 1150.0 * (1.0 - exp(-k / 1150.0)) / k * t;
  return exp(-vec3(7.5, 14.0, 27.0) * 1e-6 * r - vec3(2.35, 2.5, 2.75) * 1e-5 * m);
}

// ---- terrain march
float march(vec3 ro, vec3 rd, float t, float far, float jitter) {
  float last = t;
  for (int i = 0; i < 1400; i++) {
    vec3 p = ro + rd * t;
    if (t > far || p.y > 3700.0 && rd.y > 0.0) return -1.0;
    vec2 q = toUv(p.xz); if (q.x < 0.0 || q.x > 1.0 || q.y > 1.0) return -1.0;
    float g0 = ground(p.xz), gap = p.y - g0;
    if (g0 < -1.0 && gap < 60.0) { last = t; t += -g0 * 4.0; continue; } // open water
    float px = t * 0.00077;
    if (gap < 31.0) {
      if (gap < 0.0 || gap < canopyBump(p.xz)) {
        float a = last, b = t;
        for (int k = 0; k < 7; k++) {
          float m = 0.5 * (a + b); vec3 s = ro + rd * m; float g = s.y - ground(s.xz);
          if (g < 0.0 || g < canopyBump(s.xz)) b = m; else a = m;
        }
        return b;
      }
      last = t; t += max(1.1, px * 0.8) * (i == 0 ? jitter : 1.0) + 0.0;
    } else { last = t; t += max(1.5, (gap - 30.0) * 0.36); }
  }
  return t;
}
float sunlit(vec3 p, vec3 l) {
  float t = 1.0 + 1.5 * rnd();
  for (int i = 0; i < 26; i++) { vec3 q = p + l * t; float g = q.y - ground(q.xz); if (g < canopyBump(q.xz)) return 0.0; t += 1.6; if (g > 32.0) break; }
  for (int i = 0; i < 160; i++) {
    vec3 q = p + l * t; if (q.y > 3700.0) return 1.0; vec2 u = toUv(q.xz); if (u.x < 0.0 || u.y < 0.0) return 1.0;
    float g = q.y - ground(q.xz); if (g < 0.0) return 0.0; t += max(7.0, g * 0.38);
  }
  return 1.0;
}
vec3 around(vec3 p, vec3 n) {
  float z = 1.0 - 2.0 * rnd(), a = 2.0 * PI * rnd(); vec3 l = normalize(n * 1.001 + vec3(sqrt(1.0 - z * z) * vec2(cos(a), sin(a)), z));
  if (l.y < 0.0) return vec3(0.085, 0.085, 0.06);
  float t = 3.0;
  for (int i = 0; i < 40; i++) {
    vec3 q = p + l * t; if (q.y > 3500.0 || t > 9000.0) break;
    float g = q.y - ground(q.xz); if (g < 0.0) return vec3(0.10, 0.10, 0.085) * (0.6 + 0.6 * step(0.0, -l.x * SUN.x)); t += max(6.0, g * 0.5);
  }
  return sky(l) * vec3(0.86, 0.90, 0.98);
}

vec3 surface(vec3 p, vec3 rd, float t) {
  float px = t * 0.00077; vec4 m = coverAt(p.xz); float h = ground(p.xz);
  vec2 c, id; float tr = trees(p.xz, m.r, c, id), roof; vec2 hid; float ho = houses(p.xz, hid, roof);
  float e = max(2.2, px * 0.8);
  vec2 g = vec2(ground(p.xz + vec2(e, 0)) - ground(p.xz - vec2(e, 0)), ground(p.xz + vec2(0, e)) - ground(p.xz - vec2(0, e))) / (2.0 * e);
  float above = p.y - h; vec3 n = normalize(vec3(-g.x, 1.0, -g.y)), alb; float open = 1.0, through = 0.0;
  float n1 = fbm(p.xz / 45.0, 5), n2 = fbm(p.xz / 330.0 + 9.0, 4);
  if (ho > 0.0 && above > 0.5 && ho >= tr) {
    if (roof > 0.5) { alb = mix(vec3(0.20, 0.085, 0.05), vec3(0.13, 0.10, 0.09), hid.y); n = normalize(vec3(hid.x > 0.4 ? -0.5 : 0.5, 0.8, -0.2)); }
    else { alb = mix(vec3(0.74, 0.70, 0.62), vec3(0.55, 0.42, 0.28), step(0.75, fract(hid.x * 17.0))); n = normalize(vec3(-0.5, 0.05, -0.8)); }
  } else if (above > 0.7 && tr > 0.0) {
    vec2 r = p.xz - c; n = normalize(vec3(r.x, 0.0, r.y) / max(0.3, length(r)) + vec3(0, 0.55, 0) + (vec3(rnd(), rnd(), rnd()) - 0.5) * 0.9);
    alb = mix(vec3(0.026, 0.045, 0.013), vec3(0.062, 0.083, 0.020), fract(id.x * 91.0));
    float leafy = smoothstep(500.0, 60.0, h + 300.0 * n2) * step(0.55, fract(id.y * 53.0)); alb = mix(alb, vec3(0.105, 0.125, 0.026), leafy);
    float larch = smoothstep(850.0, 1150.0, h + 250.0 * n2) * step(0.45, fract(id.y * 71.0)); alb = mix(alb, vec3(0.20, 0.125, 0.025), larch * 0.85);
    float k = clamp(above / max(6.0, 22.0), 0.0, 1.0); open = mix(0.22, 1.0, k); through = 0.12;
  } else {
    float bed = h + 0.16 * p.x - 0.07 * p.z + 160.0 * fbm(p.xz / 2600.0, 3);
    float band = vn(vec2(bed / 21.0, 3.0)) * 0.6 + vn(vec2(bed / 6.5, 9.0)) * 0.4;
    vec3 rock = mix(vec3(0.195, 0.193, 0.185), vec3(0.345, 0.33, 0.295), band); rock = mix(rock, vec3(0.30, 0.25, 0.175), 0.32 * smoothstep(0.0, 0.5, n2 + 0.4 * n1));
    rock *= 0.92 + 0.5 * n1;
    vec3 alp = mix(vec3(0.115, 0.125, 0.040), vec3(0.19, 0.155, 0.060), smoothstep(700.0, 1500.0, h + 350.0 * n2)) * (0.95 + 0.45 * n1);
    vec3 green = mix(vec3(0.092, 0.128, 0.032), vec3(0.165, 0.175, 0.050), smoothstep(-0.3, 0.4, n2 + n1 * 0.4));
    vec3 scree = vec3(0.30, 0.28, 0.25) * (0.9 + 0.4 * n1);
    alb = mix(alp, green, m.a * smoothstep(1300.0, 700.0, h));
    alb = mix(alb, vec3(0.045, 0.055, 0.020), smoothstep(0.0, 0.8, m.r) * 0.8);
    alb = mix(alb, scree, smoothstep(1050.0, 1700.0, h + 500.0 * n2) * smoothstep(-0.2, 0.3, n1 + n2 * 0.5) * 0.75);
    alb = mix(alb, rock, m.b);
    float w = smoothstep(0.30, 0.62, m.g + n1 * 0.30); alb = mix(alb, vec3(0.86, 0.87, 0.89), w); n = normalize(mix(n, normalize(n + vec3(0, 0.35, 0)), w));
    if (h < 0.8) alb = mix(vec3(0.24, 0.22, 0.18), alb, smoothstep(0.2, 0.8, h));
    p.y = max(p.y, h + 0.3); open = mix(1.0, 0.55, m.r);
  }
  vec3 l = normalize(SUN + (vec3(rnd(), rnd(), rnd()) - 0.5) * 0.012);
  float nl = dot(n, l), lit = max(nl, 0.0) * (1.0 - through) + through * (0.5 + 0.5 * nl); vec3 s = vec3(0);
  if (lit > 0.0) s = SUNLIGHT * lit * sunlit(p + n * (0.4 + px * 0.6), l);
  return alb * (s + around(p + n * (1.0 + px), n) * open * 1.05);
}

// ---- clouds
float v3(vec3 p) { float z = floor(p.y), f = p.y - z; f = f * f * (3.0 - 2.0 * f); return mix(vn(p.xz + z * 37.17), vn(p.xz + (z + 1.0) * 37.17), f); }
float cumulus(vec3 p, bool fine) {
  float base = 2550.0, y = (p.y - base) / 1150.0; if (y < 0.0 || y > 1.0) return 0.0;
  float c = fbm(p.xz / 5200.0 + vec2(3.3, 1.7), 3) + 0.35 * fbm(p.xz / 1500.0 + 31.0, 2);
  c = c - 0.44 - 0.40 * y * y - 0.25 * smoothstep(0.08, 0.0, y); if (c < -0.22) return 0.0;
  vec3 q = p / 620.0; float v = 0.0, a = 0.5; int k = fine ? 6 : 3;
  for (int i = 0; i < k; i++) { v += a * (1.0 - abs(v3(q) * 2.0 - 1.0) * 1.3); q = q.zyx * 2.11 + 5.3; a *= 0.5; }
  return smoothstep(0.0, 0.22, c + (v - 0.42) * 0.62);
}
vec4 clouds(vec3 rd, float hit, vec3 bg) {
  if (rd.y < 0.02 || rd.y > 0.46) return vec4(0, 0, 0, 1);
  float a = 2550.0 / rd.y, b = min(3700.0 / rd.y, a + 14000.0); if (hit > 0.0) b = min(b, hit); a = max(a, 4000.0); if (a > 46000.0 || b <= a) return vec4(0, 0, 0, 1);
  float dt = (b - a) / 56.0, t = a + dt * rnd(), T = 1.0; vec3 c = vec3(0); float mu = dot(rd, SUN), depth = 0.0;
  for (int i = 0; i < 56 && T > 0.02; i++, t += dt) {
    vec3 p = rd * t; float d = cumulus(p, true); if (d < 0.004) continue;
    float k = 0.0; for (int j = 1; j <= 5; j++) k += cumulus(p + SUN * float(j * j) * 26.0, false) * float(2 * j - 1) * 26.0;
    float sh = 0.75 * exp(-k * 0.011) + 0.25 * exp(-k * 0.0025), y = clamp((p.y - 2550.0) / 1150.0, 0.0, 1.0);
    vec3 L = vec3(1.36, 1.09, 0.77) * sh * (0.80 + 0.35 * exp((mu - 1.0) * 4.0)) + mix(vec3(0.27, 0.33, 0.43), vec3(0.42, 0.50, 0.62), y) * 0.72;
    float s = 1.0 - exp(-d * dt * 0.0075); c += T * s * L; depth += T * s * t; T *= 1.0 - s;
  }
  float A = 1.0 - T; if (A > 0.001) { vec3 tr = transmit(rd.y, depth / A); c = c * tr + bg * (1.0 - tr) * A; }
  float fade = smoothstep(46000.0, 26000.0, a) * smoothstep(0.46, 0.27, rd.y); return vec4(c * fade, mix(1.0, T, fade));
}
vec3 cirrus(vec3 d, vec3 c) {
  // a flat sheet high above: perspective comes for free. Fibres run east-west, so that the
  // mirrored south half continues them without a crease.
  vec2 p = d.xz / (d.y + 0.09) * 1.9; float edge = smoothstep(0.0, 0.45, d.z / length(d.xz));
  vec2 w = vec2(fbm(p * 0.55 + 4.0, 4), fbm(p * 0.55 + 21.0, 4));
  p.y += edge * (w.y * 0.34 + 0.12 * p.x); p.x += w.x * 0.4;
  float patch_ = smoothstep(-0.02, 0.50, fbm(p * vec2(0.34, 0.5) + vec2(2.2, 7.9), 5));
  float hair = fbm(vec2(p.x * 1.1 + fbm(p * 3.0, 3) * 0.5, p.y * 8.5), 8), soft = fbm(p * vec2(1.5, 2.2) + 3.0, 7);
  float k = patch_ * smoothstep(-0.42, 0.95, hair * 0.75 + soft * 0.95) * smoothstep(0.985, 0.80, d.y) * smoothstep(0.0, 0.16, d.y);
  float mu = dot(d, SUN); vec3 L = vec3(1.02, 0.92, 0.78) * (0.90 + 0.25 * exp((mu - 1.0) * 5.0));
  return mix(c, L, 0.70 * (1.0 - exp(-k * 1.35)));
}

void main() {
  vec2 px = gl_FragCoord.xy + uTile.xy; seed = pcg(uvec2(px) + uvec2(uSample * 7919, uSample * 104729)).x;
  vec2 q = fract(vec2(0.7548776662, 0.5698402910) * float(uSample) + h2(px)) - 0.5;
  // slightly wider than a pixel, so the picture is smooth without being soft
  q = px + q * 1.25; vec2 uv = q / uFrame; float t = clamp(uv.y, 0.0, 1.0);
  float a = uv.x * PI, e = 0.5 * PI * (0.45 * t + 0.55 * t * t);
  vec3 rd = vec3(-cos(a) * cos(e), sin(e), sin(a) * cos(e)), ro = vec3(0, 7, 0);
  float hit = -1.0; if (e < 0.45) hit = march(ro, rd, 900.0, 34000.0, rnd());
  vec3 bg = sky(rd), c;
  if (hit > 0.0) { c = surface(ro + rd * hit, rd, hit); vec3 T = transmit(rd.y, hit); c = c * T + hazeColour(rd) * (1.0 - T); }
  else c = cirrus(rd, bg);
  vec4 k = clouds(rd, hit, mix(bg, hazeColour(rd), 0.5)); c = c * k.a + k.rgb;
  if (!(c.r + c.g + c.b < 100.0)) c = bg;
  o = vec4(c, hit > 0.0 ? 1.0 : 0.0);
}`

// ---------------------------------------------------------------- browser side

const page = `<!doctype html><canvas id=c width=16 height=16></canvas><script type=module>
const S = await (await fetch('/shaders')).json()
const gl = document.getElementById('c').getContext('webgl2', { powerPreference: 'high-performance' })
for (const e of ['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_float_blend']) if (!gl.getExtension(e)) throw Error(e)
const program = (f) => {
  const p = gl.createProgram()
  for (const [t, s] of [[gl.VERTEX_SHADER, S.vertex], [gl.FRAGMENT_SHADER, f]]) {
    const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x)
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(x))
    gl.attachShader(p, x)
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
  const u = (n) => gl.getUniformLocation(p, n)
  return { p, u }
}
const texture = (w, h, i, f, t, d) => {
  const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x)
  gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, f, t, d)
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  return x
}
const target = (x) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0); return f }
const bind = (g, n, unit, x) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(g.u(n), unit) }
const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4))
const pre = (src, size, fmt, a, b) => {
  const g = program(src), x = texture(size, size, ...fmt, null), f = target(x)
  gl.useProgram(g.p); bind(g, 'uHeight', 0, a); bind(g, 'uArea', 1, b); gl.uniform1f(g.u('uSize'), size)
  gl.enable(gl.SCISSOR_TEST); gl.viewport(0, 0, size, size)
  for (let y = 0; y < size; y += 512) for (let i = 0; i < size; i += 512) { gl.scissor(i, y, 512, 512); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.flush() }
  gl.disable(gl.SCISSOR_TEST); gl.finish(); return x
}
const data = new Float32Array(await (await fetch('/terrain')).arrayBuffer()), n = 2048
const height = texture(n, n, gl.R32F, gl.RED, gl.FLOAT, data.subarray(0, n * n)), area = texture(n, n, gl.R32F, gl.RED, gl.FLOAT, data.subarray(n * n))
const fine = pre(S.amplify, 8192, [gl.R32F, gl.RED, gl.FLOAT], height, area)
const cov = pre(S.cover, 8192, [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], fine, area)
const g = program(S.scene), T = 128, acc = texture(T, T, gl.RGBA32F, gl.RGBA, gl.FLOAT, null), fb = target(acc)
gl.useProgram(g.p); bind(g, 'uHeight', 0, fine); bind(g, 'uCover', 1, cov)
gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.BLEND); gl.viewport(0, 0, T, T)
window.tile = async (x, y, spp, W, H) => {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
  gl.uniform4f(g.u('uTile'), x, y, 0, 0); gl.uniform2f(g.u('uFrame'), W, H)
  for (let s = 0; s < spp; s++) { gl.uniform1i(g.u('uSample'), s); gl.drawArrays(gl.TRIANGLES, 0, 3); if (s % 2) sync() }
  const b = new Float32Array(T * T * 4); gl.readPixels(0, 0, T, T, gl.RGBA, gl.FLOAT, b)
  for (let i = 0; i < b.length; i++) b[i] /= spp
  await fetch('/tile?x=' + x + '&y=' + y, { method: 'POST', body: b })
}
window.info = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
window.ready = true
</script>`

const TILE = 128
/** Linear light, bottom row first, four floats per pixel. */
async function render(w: number, h: number, spp: number) {
  const image = new Float32Array(w * h * 4)
  const all = new Float32Array(land.w * land.w * 2)
  all.set(land.height)
  all.set(land.area, land.w * land.w)
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x')
    if (url.pathname === '/') return void res.setHeader('content-type', 'text/html').end(page)
    if (url.pathname === '/shaders') return void res.end(JSON.stringify({ vertex, amplify, cover, scene }))
    if (url.pathname === '/terrain') return void res.end(Buffer.from(all.buffer))
    if (url.pathname !== '/tile') return void res.writeHead(404).end()
    const parts: Buffer[] = []
    req.on('data', (d) => parts.push(d))
    req.on('end', () => {
      const b = Buffer.concat(parts)
      const f = new Float32Array(new Uint8Array(b).buffer)
      const x = +url.searchParams.get('x')!
      const y = +url.searchParams.get('y')!
      for (let r = 0; r < TILE; r++) image.set(f.subarray(r * TILE * 4, (r + 1) * TILE * 4), ((y + r) * w + x) * 4)
      res.end()
    })
  }).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=metal', '--enable-gpu'] })
  try {
    const tab = await browser.newPage()
    tab.on('pageerror', (e) => {
      console.error(String(e))
      process.exit(1)
    })
    await tab.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`)
    await tab.waitForFunction('window.ready', null, { timeout: 180000 })
    console.log(await tab.evaluate('info'))
    const t = performance.now()
    for (let y = 0; y < h; y += TILE) {
      for (let x = 0; x < w; x += TILE) await tab.evaluate(`tile(${x},${y},${spp},${w},${h})`)
      console.log(`rows ${y}: ${((performance.now() - t) / 1000).toFixed(0)} s`)
    }
  } finally {
    await browser.close()
    server.close()
  }
  return image
}

// ---------------------------------------------------------------- grading and output

const toSrgb = (x: number) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)
/** Straight up to 0.6, then a soft shoulder that never passes 0.87. */
const shoulder = (x: number) => (x < 0.6 ? x : 0.6 + 0.27 * (1 - Math.exp(-(x - 0.6) / 0.27)))

const contrast = (v: number) => v + 0.22 * (v * v * (3 - 2 * v) - v)

/** 16 bit sRGB, top row first. */
function grade(image: Float32Array, w: number, h: number) {
  const out = new Uint16Array(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const o = ((h - 1 - y) * w + x) * 3
      let [r, g, b] = image.subarray(i, i + 3)
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
      const s = 1.1
      r = shoulder(Math.max(0, l + (r - l) * s))
      g = shoulder(Math.max(0, l + (g - l) * s))
      b = shoulder(Math.max(0, l + (b - l) * s))
      out[o] = 65535 * contrast(toSrgb(r))
      out[o + 1] = 65535 * contrast(toSrgb(g))
      out[o + 2] = 65535 * contrast(toSrgb(b))
    }
  return sharp(out, { raw: { width: w, height: h, channels: 3 } }).toColourspace('rgb16')
}

const scale = +arg('scale', '1')
const w = W / scale
const h = H / scale
const spp = +arg('spp', '64')
const linear = join(cache, `linear-${w}.f32`)
let image: Float32Array
if (flag('grade')) image = new Float32Array(new Uint8Array(readFileSync(linear)).buffer)
else {
  image = await render(w, h, spp)
  writeFileSync(linear, new Uint8Array(image.buffer))
}
const master = await grade(image, w, h).png().toBuffer()
writeFileSync(join(cache, `master-${w}.png`), master)

/** What a visitor sees: 70 degree vertical field of view through the runtime mapping. */
async function view(source: Buffer | string, name: string, yaw: number, pitch: number, fov = 70) {
  const p = sharp(source).removeAlpha().toColourspace('srgb')
  const { data, info } = await p.raw().toBuffer({ resolveWithObject: true })
  const vw = 1440
  const vh = 810
  const out = Buffer.alloc(vw * vh * 3)
  const k = Math.tan((fov * Math.PI) / 360)
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  for (let y = 0; y < vh; y++)
    for (let x = 0; x < vw; x++) {
      const a = ((x + 0.5) / vh - vw / vh / 2) * 2 * k
      const b = (1 - ((y + 0.5) / vh) * 2) * k
      const up = sp + b * cp
      const ahead = cp - b * sp
      const east = a * cy + ahead * sy
      const north = ahead * cy - a * sy
      const len = Math.hypot(east, north, up)
      const e = Math.asin(Math.abs(up) / len) / (Math.PI / 2)
      const t = (-0.45 + Math.sqrt(0.45 * 0.45 + 2.2 * e)) / 1.1
      let u = Math.atan2(north, -east) / Math.PI
      u = Math.abs(u)
      const fx = clamp(u * info.width - 0.5, 0, info.width - 1.001)
      const fy = clamp((1 - t) * info.height - 0.5, 0, info.height - 1.001)
      const i = fx | 0
      const j = fy | 0
      for (let c = 0; c < 3; c++) {
        const at = (X: number, Y: number) => data[(Y * info.width + X) * 3 + c]
        const v =
          (at(i, j) * (1 - fx + i) + at(i + 1, j) * (fx - i)) * (1 - fy + j) +
          (at(i, j + 1) * (1 - fx + i) + at(i + 1, j + 1) * (fx - i)) * (fy - j)
        out[(y * vw + x) * 3 + c] = up < 0 ? v * 0.6 : v
      }
    }
  await sharp(out, { raw: { width: vw, height: vh, channels: 3 } }).jpeg({ quality: 93 }).toFile(join(cache, name + '.jpg'))
}

async function encode(width: number, height: number, limit: number, file: string) {
  for (let quality = 94; quality > 30; quality--) {
    const b = await sharp(master)
      .resize(width, height, { kernel: 'lanczos3' })
      .toColourspace('srgb')
      .webp({ quality, effort: 6, smartSubsample: true, preset: 'photo' })
      .toBuffer()
    if (b.length > limit * 1000) continue
    writeFileSync(join(root, 'public', file), b)
    console.log(`${file}: ${(b.length / 1000).toFixed(0)} kB at quality ${quality}`)
    return
  }
  throw Error(file + ' does not fit')
}

let source: Buffer | string = master
if (!flag('draft')) {
  mkdirSync(join(root, 'public'), { recursive: true })
  await encode(4096, 1024, 380, 'pano.webp')
  await encode(2048, 512, 110, 'pano-s.webp')
  source = join(root, 'public/pano.webp')
}
const deg = Math.PI / 180
await view(source, 'north', 0, 6 * deg)
await view(source, 'northwest', -45 * deg, 6 * deg)
await view(source, 'northeast', 45 * deg, 6 * deg)
await view(source, 'up', 0, 20 * deg)
await view(source, 'close', 10 * deg, 6 * deg, 24)

// averages of the encoded picture, back in linear light
const final = await sharp(source).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const mean = (x0: number, x1: number, y0: number, y1: number) => {
  const { width, height } = final.info
  const s = [0, 0, 0]
  let n = 0
  for (let y = Math.round(y0 * height); y < y1 * height; y++)
    for (let x = Math.round(x0 * width); x < x1 * width; x++, n++)
      for (let c = 0; c < 3; c++) s[c] += toLinear(final.data[(y * width + x) * 3 + c] / 255)
  return s.map((v) => (v / n).toFixed(3)).join(', ')
}
console.log('zenith, linear:', mean(0, 1, 0, 0.01))
console.log('horizon north, linear:', mean(0.47, 0.53, 0.985, 1))
