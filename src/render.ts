import { Art } from './art.ts';
import { STRIDE, buildDecals, buildGlass, buildStatic, type Range } from './geometry.ts';
import { compares, Program, arrayTexture, bind, filter, loadBitmap, mesh, target, texture, type GL, type Target } from './gl.ts';
import { basis, cross, forward, mul, ortho, perspective, view, type M4, type V3 } from './math.ts';
import { loadModel, type Model } from './models.ts';
import type { ProgramName } from './shaders.ts';
import { neighbours, visible } from './visibility.ts';
import { ATLAS_WIDTH, ATRIUM, SUN, TERRACE, atlasHeight, cells, labels, places, pool, type Place } from './world.ts';

export type Tier = 0 | 1 | 2;
export interface Camera { p: V3; yaw: number; pitch: number; fov: number }
type P2 = [number, number];
/** Drawn double-sided with cut-out leaves. */
const LEAFY = ['tree', 'fern', 'calathea'];
const NAMES: ProgramName[] = ['static', 'art', 'model', 'decal', 'sky', 'water', 'glass'];
const EXPOSURE = (cell: number) => (cell === TERRACE ? 0.55 : cell === ATRIUM ? 0.62 : 1.2);

type Set3 = Record<string, Program>;
export class Renderer {
  gl: GL; art: Art; tier: Tier; base: string; canvas: HTMLCanvasElement;
  private sets = new Map<string, Set3>(); private post: Set3 = {};
  private statics!: { vao: WebGLVertexArrayObject; ranges: Range[]; type: number; size: number }; private decals!: { vao: WebGLVertexArrayObject; ranges: Range[] };
  private glass!: { vao: WebGLVertexArrayObject; count: number }; private quad: WebGLVertexArrayObject; private none: WebGLVertexArrayObject;
  private lights: (WebGLTexture | null)[] = [null, null, null]; private pano: WebGLTexture; private surf: WebGLTexture; private detail: WebGLTexture | null = null;
  private wave: WebGLTexture; private ink: WebGLTexture; private shadow: WebGLTexture | null = null; private sunM: M4 = new Float32Array(16);
  private models = new Map<string, Model | null>(); private shadowDirty = true; private shadowSize = 0;
  private main: Target | null = null; private resolve: Target | null = null; private mirror: Target | null = null; private bloom: Target[] = [];
  private float: boolean; private compare: boolean; private boxes: { min: Float32Array; max: Float32Array; chart: Float32Array; face: Float32Array }[];
  private exposure = 0; private frame = 0; private black: WebGLTexture; private dusk: WebGLTexture; private lost = false;
  width = 0; height = 0; stats = { draws: 0, tris: 0, cells: 0 };
  /** Called whenever something new can be shown, because the frame loop may be asleep. */
  onchange: (() => void) | null = null; private stale = true; private wanted: Tier; private smooth: boolean; private shade: WebGLVertexArrayObject;
  get changed() { return this.stale; } set changed(v: boolean) { this.stale = v; if (v) this.onchange?.(); }

  constructor(canvas: HTMLCanvasElement, base: string, tier: Tier) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: tier < 2, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2');
    this.gl = gl; this.canvas = canvas; this.base = base;
    this.float = !!gl.getExtension('EXT_color_buffer_float');
    this.tier = this.float ? tier : 0; this.compare = compares(gl);
    this.wanted = this.tier; this.smooth = !!gl.getContextAttributes()?.antialias;
    this.art = new Art(gl, base, () => { this.changed = true; }); this.limits();
    this.quad = mesh(gl, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), null, [[0, 2, gl.FLOAT, false, 8, 0]]);
    this.none = gl.createVertexArray()!;
    // The west wing and the south wall as the sun sees them: closed, without doorways or a gap at the corner
    const wall = (a: P2, b: P2) => [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]].flatMap(([p, t]) => [(p as P2)[0], t ? 9.88 : -0.5, (p as P2)[1]]);
    this.shade = mesh(gl, new Float32Array([...wall([-11.45, -13.2], [-11.45, 13.45]), ...wall([-12.6, 13.45], [11.6, 13.45])]), null, [[0, 3, gl.FLOAT, false, 12, 0]]);
    const flat = (r: number, g: number, b: number) => { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, 255])); filter(gl, gl.TEXTURE_2D, {}); return t; };
    this.black = flat(0, 0, 0); this.dusk = flat(125, 122, 118); this.pano = flat(120, 160, 205);
    this.surf = gl.createTexture()!; gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.surf);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA, 1, 1, 7, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(28).fill(128)); filter(gl, gl.TEXTURE_2D_ARRAY, {});
    this.wave = this.waves();
    this.boxes = cells.map(c => {
      const chart = new Float32Array(24), face = new Float32Array(18), H = atlasHeight[c.atlas]!;
      c.box.forEach((f, i) => { if (!f) return; const [x, y, w, h] = f.chart; chart.set([(x + 0.5) / ATLAS_WIDTH, (y + 0.5) / H, (w - 1) / ATLAS_WIDTH, (h - 1) / H], i * 4); face.set(f.col, i * 3); });
      return { min: new Float32Array(c.min), max: new Float32Array(c.max), chart, face };
    });
    this.geometry();
    this.ink = this.letters();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
  }

  // ---------- resources ----------
  private geometry() {
    const gl = this.gl, s = buildStatic();
    this.statics = { ranges: s.ranges, type: s.index instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, size: s.index.BYTES_PER_ELEMENT, vao: mesh(gl, s.data, s.index, [
      [0, 3, gl.FLOAT, false, STRIDE, 0], [1, 3, gl.BYTE, true, STRIDE, 12], [2, 1, gl.UNSIGNED_BYTE, false, STRIDE, 15],
      [3, 4, gl.UNSIGNED_BYTE, true, STRIDE, 16], [4, 2, gl.UNSIGNED_SHORT, false, STRIDE, 20], [5, 2, gl.FLOAT, false, STRIDE, 24]]) };
    const g = buildGlass();
    this.glass = { count: g.length / 6, vao: mesh(gl, g, null, [[0, 3, gl.FLOAT, false, 24, 0], [1, 3, gl.FLOAT, false, 24, 12]]) };
  }
  private letters(): WebGLTexture {
    const gl = this.gl, W = 1024, ROW = 80, texts = [...new Set(labels.map(l => l.text))], H = 2048, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d')!, rows = new Map<string, { v0: number; v1: number; aspect: number; u1: number }>();
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H); x.fillStyle = '#fff'; x.textBaseline = 'middle';
    texts.forEach((t, i) => {
      x.font = `400 ${ROW * 0.7}px ui-serif, "New York", "Iowan Old Style", Charter, Georgia, "Noto Serif", serif`;
      const w = Math.min(W, x.measureText(t).width + 16);
      x.fillText(t, 8, (i + 0.5) * ROW, W - 16);
      rows.set(t, { v0: i * ROW / H, v1: (i + 1) * ROW / H, aspect: w / ROW, u1: w / W });
    });
    const S = 128, y = H - S, img = x.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const e = (k: number) => Math.min(1, Math.min(k, S - 1 - k) / (S * 0.17)), a = e(i) * e(j);
      img.data.fill(255 * a * a * (3 - 2 * a), (j * S + i) * 4, (j * S + i) * 4 + 3); img.data[(j * S + i) * 4 + 3] = 255;
    }
    x.putImageData(img, 0, y);
    const d = buildDecals(t => rows.get(t)!, [0.5 / W, (y + 0.5) / H, (S - 0.5) / W, (y + S - 0.5) / H]);
    this.decals = { ranges: d.ranges, vao: mesh(gl, d.data, null, [[0, 3, gl.FLOAT, false, 36, 0], [1, 2, gl.FLOAT, false, 36, 12], [2, 4, gl.FLOAT, false, 36, 20]]) };
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 5, gl.R8, W, H);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RED, gl.UNSIGNED_BYTE, c);
    filter(gl, gl.TEXTURE_2D, { mips: true, aniso: 4 }); gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }
  /** Tileable water slope from a handful of sine waves. */
  private waves(): WebGLTexture {
    const gl = this.gl, S = 128, d = new Uint8Array(S * S * 4), w: number[][] = [];
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 26; i++) { const kx = Math.round((r() - 0.5) * 18), ky = Math.round((r() - 0.5) * 18), k = Math.hypot(kx, ky) || 1; w.push([kx, ky, r() * 6.28, 1 / Math.sqrt(k)]); }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let a = 0, b = 0;
      for (const [kx, ky, p, h] of w) { const k = Math.hypot(kx!, ky!) || 1, c = Math.cos(2 * Math.PI * (kx! * x + ky! * y) / S + p!) * h!; a += c * kx! / k; b += c * ky! / k; }
      d.set([128 + a * 34, 128 + b * 34, 128, 255], (y * S + x) * 4);
    }
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 8, gl.RGBA8, S, S); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, d);
    filter(gl, gl.TEXTURE_2D, { mips: true, repeat: true, aniso: 4 }); gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }

  private set(tier: Tier, mirror: boolean): Set3 {
    const key = `${tier}${mirror}`;
    let s = this.sets.get(key);
    if (!s) {
      const defs = `#define TIER ${tier}\n${mirror ? '#define MIRROR\n' : ''}${this.compare ? '' : '#define NOCOMPARE'}`;
      s = Object.fromEntries((mirror ? (['static', 'art', 'model', 'sky'] as ProgramName[]) : NAMES).map(n => [n, new Program(this.gl, n, defs)]));
      s.leaf = new Program(this.gl, 'model', defs + '\n#define LEAF');
      this.sets.set(key, s);
    }
    return s;
  }
  private need(tier: Tier): Set3[] {
    const l = [this.set(tier, false)];
    if (tier > 0) l.push(this.set(tier, true));
    this.post.depth ??= new Program(this.gl, 'depth', ''); this.post.leafdepth ??= new Program(this.gl, 'leafdepth', '#define LEAF');
    if (tier === 2) for (const n of ['down', 'up', 'post'] as const) this.post[n] ??= new Program(this.gl, n, '#define TIER 2');
    return [...l, this.post];
  }
  /** Compiles in the background where the driver allows it. */
  async compile(tier: Tier) {
    const gl = this.gl, ext = gl.getExtension('KHR_parallel_shader_compile'), all = this.need(tier).flatMap(s => Object.values(s));
    for (const p of all) {
      while (ext && !p.ready && !gl.isContextLost() && !gl.getProgramParameter(p.handle, ext.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r, 8));
      if (!p.ready) { p.finish(); if (!ext) await new Promise(r => setTimeout(r)); }
    }
  }
  async setTier(tier: Tier) {
    if (!this.float) tier = 0;
    this.wanted = tier;
    if (tier === this.tier) return;
    await this.compile(tier);
    if (this.wanted !== tier) return; // a later choice overtook this one
    this.tier = tier; this.width = 0; this.shadowDirty = true; this.limits(); this.changed = true;
    this.details();
  }
  private limits() { const a = this.art, t = this.tier; a.limit = [70e6, 170e6, 520e6][t]!; a.parallel = [3, 5, 8][t]!; a.close = [0, 620, 440][t]!; }

  /** Everything the first view needs. */
  async first(cell: number, progress: (f: number) => void) {
    const gl = this.gl;
    let done = 0; const step = (p: Promise<unknown>) => p.then(() => { progress(++done / 6); });
    const keep = (e: unknown) => { console.warn(e); }; // a plain stand-in is better than no gallery
    await Promise.all([
      step(this.compile(this.tier)),
      step(this.light(cells[cell]!.atlas).catch(keep)),
      step(this.prepare(cell)),
      step(loadBitmap(`${this.base}surface-s.webp`).then(b => arrayTexture(gl, b, { srgb: true, aniso: this.tier ? 8 : 2 })).then(t => { gl.deleteTexture(this.surf); this.surf = t; }).catch(keep)),
      step(loadBitmap(`${this.base}pano-s.webp`).then(b => { const t = texture(gl, b, { srgb: true, mips: true }); gl.deleteTexture(this.pano); this.pano = t; }).catch(keep)),
      step(this.model(this.tier ? 'tree' : 'tree-s')),
    ]);
  }
  /** Refinements that arrive while the visitor is already walking. */
  private sharp: Tier = 0; private work: Promise<void> = Promise.resolve();
  details() { this.work = this.work.then(() => this.refine()).catch(e => { console.warn(e); setTimeout(() => this.details(), 5000); }); }
  private async refine() {
    const gl = this.gl, had = this.sharp, tier = this.tier;
    await Promise.all([0, 1, 2].map(i => this.light(i)));
    if (tier <= had) return;
    const swap = (old: WebGLTexture | null, now: WebGLTexture) => { gl.deleteTexture(old); this.changed = true; return now; };
    if (!had) this.pano = swap(this.pano, texture(gl, await loadBitmap(`${this.base}pano.webp`), { srgb: true, mips: true, aniso: 4 }));
    this.detail = swap(this.detail, await arrayTexture(gl, await loadBitmap(`${this.base}detail-${tier === 2 ? 'l' : 's'}.webp`), { aniso: 8 }));
    if (tier === 2) this.surf = swap(this.surf, await arrayTexture(gl, await loadBitmap(`${this.base}surface-l.webp`), { srgb: true, aniso: 16 }));
    this.sharp = tier;
  }
  private lightJobs: (Promise<void> | undefined)[] = [];
  private light(i: number): Promise<void> {
    return this.lightJobs[i] ??= loadBitmap(`${this.base}light/${i}.webp`).then(b => { this.lights[i] = texture(this.gl, b); this.changed = true; }).catch(e => { this.lightJobs[i] = undefined; throw e; });
  }
  private async model(name: string) {
    if (this.models.has(name)) return;
    this.models.set(name, null);
    try { this.models.set(name, await loadModel(this.gl, this.base, name, name === 'tree-s' ? 'tree' : name)); this.changed = true; if (name.startsWith('tree')) this.shadowDirty = true; }
    catch (e) { console.warn('model', name, e); setTimeout(() => { this.models.delete(name); this.changed = true; }, 5000); }
  }

  /** Resolves when a room can be shown, or after a moment on a slow line. */
  async prepare(cell: number) {
    const go = () => !!this.lights[cells[cell]!.atlas] && (cell >= ATRIUM || !!this.art.sheets[cell]);
    if (cell < ATRIUM) this.art.sheet(cell);
    void this.light(cells[cell]!.atlas).catch(() => {});
    for (let i = 0; i < 60 && !go(); i++) await new Promise(r => setTimeout(r, 50));
  }

  // ---------- sizes ----------
  resize(w: number, h: number) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    if (w === this.width && h === this.height) return;
    const gl = this.gl;
    this.width = this.canvas.width = w; this.height = this.canvas.height = h; this.changed = true;
    for (const t of [this.main, this.resolve, this.mirror, ...this.bloom]) t?.free();
    this.main = this.resolve = this.mirror = null; this.bloom = [];
    if (this.tier < 2 && !this.smooth) try { // the canvas itself came without antialiasing
      this.main = target(gl, w, h, { format: gl.RGBA8, depth: true, samples: 4 }); this.resolve = target(gl, w, h, { format: gl.RGBA8 });
    } catch { this.main?.free(); this.main = null; }
    if (this.tier === 0) return;
    const hdr = gl.R11F_G11F_B10F;
    try {
      const k = this.tier === 2 ? 0.6 : 0.4;
      this.mirror = target(gl, Math.round(w * k), Math.round(h * k), { format: hdr, depth: true, mips: true });
      if (this.tier === 2) {
        const max = (gl.getInternalformatParameter(gl.RENDERBUFFER, hdr, gl.SAMPLES) as Int32Array | null)?.[0] ?? 0;
        this.main = target(gl, w, h, { format: hdr, depth: true, samples: Math.min(4, max) });
        this.resolve = this.main.tex ? this.main : target(gl, w, h, { format: hdr });
        for (let i = 0, x = w >> 1, y = h >> 1; i < 6 && Math.min(x, y) > 4; i++, x >>= 1, y >>= 1) this.bloom.push(target(gl, x, y, { format: hdr }));
      }
    } catch { this.float = false; this.tier = 0; this.width = 0; this.need(0); this.resize(w, h); }
  }

  // ---------- drawing ----------
  private sunShadow() {
    const gl = this.gl, size = this.tier === 2 ? 4096 : 2048;
    this.shadowDirty = false;
    if (size !== this.shadowSize) {
      gl.deleteTexture(this.shadow); this.shadow = gl.createTexture()!; this.shadowSize = size;
      gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, this.shadow);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size); filter(gl, gl.TEXTURE_2D, {});
      if (this.compare) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      else for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST);
    }
    const z = SUN, x = cross([0, 1, 0], z), l = Math.hypot(...x), X: V3 = [x[0] / l, 0, x[2] / l], Y = cross(z, X);
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < 8; i++) { const p = [i & 1 ? 15 : -15, i & 2 ? 9.8 : -0.5, i & 4 ? 13 : -22]; [X, Y, z].forEach((a, k) => { const d = a[0] * p[0]! + a[1] * p[1]! + a[2] * p[2]!; lo[k] = Math.min(lo[k]!, d); hi[k] = Math.max(hi[k]!, d); }); }
    const mid = lo.map((v, k) => (v + hi[k]!) / 2), at = [0, 1, 2].map(k => X[k]! * mid[0]! + Y[k]! * mid[1]! + z[k]! * hi[2]!) as V3;
    this.sunM = mul(ortho((hi[0]! - lo[0]!) / 2, (hi[1]! - lo[1]!) / 2, -30, hi[2]! - lo[2]! + 1), basis(at, X, Y, z));
    const f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadow, 0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    gl.viewport(0, 0, size, size); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 4);
    this.post.depth!.use().set('uVP', this.sunM); this.drawStatic([ATRIUM, TERRACE]);
    gl.bindVertexArray(this.shade); gl.drawArrays(gl.TRIANGLES, 0, 12);
    const leaf = this.post.leafdepth!.use().set('uVP', this.sunM).set('uTime2', 0);
    for (const p of places) if (p.cell === ATRIUM) this.drawModel(leaf, p);
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.enable(gl.CULL_FACE);
    gl.deleteFramebuffer(f);
  }
  private drawStatic(list: number[]) {
    const gl = this.gl; gl.bindVertexArray(this.statics.vao);
    for (const c of list) this.range(c);
  }
  private range(c: number) { const [f, n] = this.statics.ranges[c]!; this.gl.drawElements(this.gl.TRIANGLES, n, this.statics.type, f * this.statics.size); this.stats.draws++; this.stats.tris += n / 3; }
  private drawModel(p: Program, at: Place) {
    const gl = this.gl, m = this.models.get(at.model) ?? this.models.get(at.model + '-s');
    if (!m) { void this.model(at.model === 'tree' && this.tier === 0 ? 'tree-s' : at.model); return; }
    p.set('uLo', m.lo).set('uHi', m.hi).set('uAt', at.p).set('uRot', [Math.cos(at.yaw), Math.sin(at.yaw), at.scale]).set('uHasTex', m.tex ? 1 : 0);
    bind(gl, 'uTex', m.tex ?? this.black); gl.bindVertexArray(m.vao);
    if (m.leaf) gl.disable(gl.CULL_FACE);
    gl.drawElements(gl.TRIANGLES, m.count, m.type, 0); this.stats.draws++; this.stats.tris += m.tris;
    if (m.leaf) gl.enable(gl.CULL_FACE);
  }

  private scene(set: Set3, eye: V3, vp: M4, axes: [V3, V3, V3], list: number[], mirror: boolean, w: number, h: number, time: number) {
    const gl = this.gl, open = list.includes(ATRIUM) || list.includes(TERRACE);
    const common = (p: Program) => p.use().set('uVP', vp).set('uEye', eye).set('uExp', this.exposure).set('uTime', time).set('uTime2', time).set('uRes', [w, h]).set('uSunM', this.sunM).set('uAir', list.includes(ATRIUM) ? 1 : 0);
    const cell = (p: Program, c: number) => {
      const b = this.boxes[c]!; p.set('uMin', b.min).set('uMax', b.max).set('uChart', b.chart).set('uFace', b.face).set('uSun', cells[c]!.sun ? 1 : 0);
      bind(gl, 'uLight', this.lights[cells[c]!.atlas] ?? this.dusk);
    };
    const s = common(set.static!).set('uHasDetail', this.detail ? 1 : 0).set('uHasRefl', !mirror && this.mirror ? 1 : 0).set('uAtlas', [1, 1]);
    gl.bindVertexArray(this.statics.vao);
    for (const c of list) { cell(s, c); s.set('uAtlas', [1 / (32 * ATLAS_WIDTH), 1 / (32 * atlasHeight[cells[c]!.atlas]!)]); this.range(c); }

    const a = common(set.art!); gl.bindVertexArray(this.quad);
    for (const c of list) {
      if (c >= ATRIUM) continue;
      cell(a, c); const H = atlasHeight[cells[c]!.atlas]!;
      bind(gl, 'uSheet', this.art.sheets[c] ?? this.black);
      for (const k of this.art.works) {
        const p = k.p; if (p.cell !== c) continue;
        if ((eye[0] - p.p[0]) * p.n[0] + (eye[2] - p.p[2]) * p.n[2] <= 0) continue;
        const cw = vp[3]! * p.p[0] + vp[7]! * p.p[1] + vp[11]! * p.p[2] + vp[15]!, cx = vp[0]! * p.p[0] + vp[4]! * p.p[1] + vp[8]! * p.p[2] + vp[12]!;
        if (cw < -p.size || Math.abs(cx) > cw + p.size * 2.5) continue;
        const u: V3 = [p.n[2] * p.size, 0, -p.n[0] * p.size], f = p.wall, lu = Math.hypot(...f.u), i = k.index % 10;
        const s0 = ((p.p[0] - u[0] / 2 - f.o[0]) * f.u[0] + (p.p[2] - u[2] / 2 - f.o[2]) * f.u[2]) / (lu * lu), t0 = (p.p[1] - p.size / 2) / f.v[1];
        a.set('uC', p.p).set('uU', u).set('uH', p.size).set('uN', p.n).set('uFade', k.cur ? k.fade : 0)
          .set('uRect', this.art.sheets[c] ? [(i % 5) / 5, Math.floor(i / 5) / 2, 0.2, 0.5] : [0, 0, 0, 0])
          .set('uL', [(f.chart[0] + 0.5 + s0 * (f.chart[2] - 1)) / ATLAS_WIDTH, (f.chart[1] + 0.5 + t0 * (f.chart[3] - 1)) / H, p.size / lu * (f.chart[2] - 1) / ATLAS_WIDTH, p.size / f.v[1] * (f.chart[3] - 1) / H]);
        bind(gl, 'uTex', k.cur?.tex ?? this.black);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); this.stats.draws++;
      }
    }
    for (const leaf of [false, true]) {
      const m = common(leaf ? set.leaf! : set.model!);
      for (const p of places) if (list.includes(p.cell) && LEAFY.includes(p.model) === leaf) { cell(m, p.cell); this.drawModel(m, p); }
    }
    if (open) {
      const [X, Y, Z] = axes; gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
      common(set.sky!).set('uX', X).set('uY', Y).set('uZ', Z); cell(set.sky!, ATRIUM); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(this.none); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.CULL_FACE); gl.depthMask(true); this.stats.draws++;
    }
    if (mirror) return;
    gl.enable(gl.BLEND); gl.depthMask(false);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    const d = common(set.decal!); gl.bindVertexArray(this.decals.vao);
    for (const c of list) { const [f, n] = this.decals.ranges[c]!; if (n) { cell(d, c); gl.drawArrays(gl.TRIANGLES, f, n); this.stats.draws++; } }
    if (open) {
      gl.disable(gl.CULL_FACE); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
      const q = common(set.water!).set('uR', [pool.x0, pool.z0, pool.x1, pool.z1]).set('uYy', pool.y).set('uHasRefl', this.mirror ? 1 : 0); cell(q, ATRIUM);
      gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const g = common(set.glass!); cell(g, ATRIUM); gl.bindVertexArray(this.glass.vao); gl.drawArrays(gl.TRIANGLES, 0, this.glass.count);
      gl.enable(gl.CULL_FACE); this.stats.draws += 2;
    }
    gl.disable(gl.BLEND); gl.depthMask(true);
  }

  /** Draws one frame. Returns true if the picture is still settling. */
  draw(cam: Camera, dt: number, time: number, focus: number): boolean {
    const gl = this.gl;
    if (this.lost || !this.width) return false;
    this.changed = false; this.frame++;
    const { width: w, height: h } = this, aspect = w / h, V = view(cam.p, cam.yaw, cam.pitch), P = perspective(cam.fov, aspect, 0.08, 400), vp = mul(P, V);
    const list = visible(cam.p, vp), here = list[0]!;
    const near = [...new Set([...list.slice(0, 5), ...neighbours[here]!])].filter(c => c < ATRIUM);
    for (const c of [...list, ...neighbours[here]!]) if (c < ATRIUM) this.art.sheet(c);
    for (const p of places) if (near.includes(p.cell) || list.includes(p.cell)) if (!this.models.has(p.model) && !(p.model === 'tree' && this.models.has('tree-s'))) void this.model(p.model);
    this.art.plan(cam.p, forward(cam.yaw, cam.pitch), near, h / (2 * Math.tan(cam.fov / 2)), focus, this.frame);
    let busy = this.art.step(dt, this.frame);
    const want = EXPOSURE(here);
    this.exposure = this.exposure ? this.exposure + (want - this.exposure) * Math.min(1, dt * 2.2) : want;
    if (Math.abs(this.exposure - want) > 0.004) busy = true;
    if (this.shadowDirty) this.sunShadow();
    this.stats = { draws: 0, tris: 0, cells: list.length };

    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.depthFunc(gl.LEQUAL); gl.clearColor(0.02, 0.02, 0.022, 1);
    bind(gl, 'uPano', this.pano); bind(gl, 'uShadow', this.shadow); bind(gl, 'uSurf', this.surf, gl.TEXTURE_2D_ARRAY); bind(gl, 'uDetail', this.detail ?? this.surf, gl.TEXTURE_2D_ARRAY);
    bind(gl, 'uWave', this.wave); bind(gl, 'uInk', this.ink); bind(gl, 'uRefl', this.black);
    const axes = (m: M4, y: number): [V3, V3, V3] => {
      const t = Math.tan(cam.fov / 2);
      return [[m[0]! * t * aspect, m[4]! * t * aspect * y, m[8]! * t * aspect], [m[1]! * t, m[5]! * t * y, m[9]! * t], [-m[2]!, -m[6]! * y, -m[10]!]];
    };
    if (this.mirror) {
      // The room upside down, clipped at the floor with an oblique near plane
      const M = this.mirror, flip = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), VM = mul(V, flip), Q = P.slice();
      const pl = [V[4]!, V[5]!, V[6]!, 0], y0 = here < ATRIUM ? 0.14 : 0.004; // floor plane in eye space, seen from below
      pl[3] = -(V[4]! * (V[12]! + V[4]! * y0) + V[5]! * (V[13]! + V[5]! * y0) + V[6]! * (V[14]! + V[6]! * y0));
      const c = pl.map(v => -v), q = [(Math.sign(c[0]!) + Q[8]!) / Q[0]!, (Math.sign(c[1]!) + Q[9]!) / Q[5]!, -1, (1 + Q[10]!) / Q[14]!];
      const k = 2 / (c[0]! * q[0]! + c[1]! * q[1]! + c[2]! * q[2]! + c[3]! * q[3]!);
      Q[2] = c[0]! * k; Q[6] = c[1]! * k; Q[10] = c[2]! * k + 1; Q[14] = c[3]! * k;
      gl.bindFramebuffer(gl.FRAMEBUFFER, M.fbo); gl.viewport(0, 0, M.w, M.h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.frontFace(gl.CW);
      this.scene(this.set(this.tier, true), [cam.p[0], -cam.p[1], cam.p[2]], mul(Q, VM), axes(V, -1), list, true, M.w, M.h, time);
      gl.frontFace(gl.CCW);
      bind(gl, 'uRefl', M.tex); gl.generateMipmap(gl.TEXTURE_2D);
    }
    const T = this.main;
    gl.bindFramebuffer(gl.FRAMEBUFFER, T?.fbo ?? null); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.scene(this.set(this.tier, false), cam.p, vp, axes(V, 1), list, false, w, h, time);
    if (T) this.finish(T, time);
    return busy;
  }
  private finish(T: Target, time: number) {
    const gl = this.gl, R = this.resolve!;
    if (R !== T) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, R.fbo);
      gl.blitFramebuffer(0, 0, T.w, T.h, 0, 0, R.w, R.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    }
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(this.none);
    const pass = (p: Program, from: Target, to: Target | null) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo ?? null); gl.viewport(0, 0, to?.w ?? this.width, to?.h ?? this.height);
      bind(gl, 'uTex', from.tex); p.set('uPx', [1 / from.w, 1 / from.h]); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    if (this.tier < 2) { pass((this.post.copy ??= new Program(gl, 'copy', '')).use(), R, null); return; }
    const down = this.post.down!.use(); let last = R;
    for (const b of this.bloom) { pass(down, last, b); last = b; }
    const up = this.post.up!.use().set('uMix', 0.62); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (let i = this.bloom.length - 1; i > 0; i--) pass(up, this.bloom[i]!, this.bloom[i - 1]!);
    gl.disable(gl.BLEND);
    bind(gl, 'uBloom', this.bloom[0]?.tex ?? this.black);
    pass(this.post.post!.use().set('uTime', time % 1), R, null);
  }
}
