// Streams paintings: contact sheet first, 512 px for the rooms in sight, full size for what is looked at closely.
import { filter, loadBitmap, type GL } from './gl.ts';
import { paintings, type Painting } from './world.ts';
import type { V3 } from './math.ts';

interface Slot { tex: WebGLTexture; level: number; bytes: number }
export interface Work { p: Painting; index: number; cur: Slot | null; fade: number; used: number; want: number; score: number; busy: boolean; fail: number }

export class Art {
  works: Work[] = paintings.map((p, index) => ({ p, index, cur: null, fade: 0, used: 0, want: 0, score: 0, busy: false, fail: 0 }));
  sheets: (WebGLTexture | null | undefined)[] = [];
  /** Fresh decoded images waiting for their turn on the GPU. */
  private queue: { w: Work; level: number; img: ImageBitmap }[] = [];
  private loading = 0; private bytes = 0;
  private gl: GL; private base: string; private dirty: () => void;
  private last = -1; limit = 160e6; parallel = 4; close = 0;
  constructor(gl: GL, base: string, dirty: () => void) { this.gl = gl; this.base = base; this.dirty = dirty; }

  sheet(room: number) {
    if (this.sheets[room] !== undefined) return;
    this.sheets[room] = null;
    loadBitmap(`${this.base}art/s/${room}.webp`).then(img => { this.sheets[room] = this.make(img, 1); this.dirty(); }, () => { setTimeout(() => { this.sheets[room] = undefined; this.dirty(); }, 3000); });
  }
  private make(img: ImageBitmap, level: number) {
    const gl = this.gl, t = gl.createTexture()!, mips = level > 0 && img.width === img.height;
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(img.width)) + 1 : 1, gl.SRGB8_ALPHA8, img.width, img.height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, img);
    filter(gl, gl.TEXTURE_2D, { mips, aniso: 8 });
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    img.close();
    return t;
  }

  /** Choose what to fetch. near: cells worth preparing, in order of importance. */
  plan(eye: V3, dir: V3, near: number[], pixels: number, focus: number, frame: number) {
    if (frame % 6 && focus === this.last) return;
    this.last = focus;
    for (const w of this.works) {
      const rank = near.indexOf(w.p.cell);
      w.want = 0; w.score = -1;
      if (rank < 0 && w.index !== focus) continue;
      const dx = w.p.p[0] - eye[0], dy = w.p.p[1] - eye[1], dz = w.p.p[2] - eye[2], d = Math.hypot(dx, dy, dz);
      const facing = -(dx * w.p.n[0] + dz * w.p.n[2]) / d, ahead = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / d;
      const size = w.p.size * pixels / Math.max(d, 0.5);
      w.want = w.index === focus || (this.close && size * Math.max(facing, 0) > this.close && ahead > 0.5) ? 2 : 1;
      w.score = (w.index === focus ? 1e4 : 0) + (facing > 0 ? size : size * 0.2) * (ahead > 0.3 ? 2 : 1) / (1 + Math.max(rank, 0));
      w.used = frame;
    }
    if (this.loading + this.queue.length >= this.parallel) return;
    const next = this.works.filter(w => !w.busy && w.want > (w.cur?.level ?? 0)).sort((a, b) => b.score - a.score);
    for (const w of next.slice(0, this.parallel - this.loading - this.queue.length)) this.fetch(w, w.cur || w.index === focus ? w.want : 1);
  }
  private fetch(w: Work, level: number) {
    w.busy = true; this.loading++;
    loadBitmap(`${this.base}art/${level === 2 ? 'l' : 'm'}/${w.p.id}.webp`).then(img => { this.queue.push({ w, level, img }); w.fail = 0; this.dirty(); }, () => { setTimeout(() => { w.busy = false; this.dirty(); }, 4000 * 2 ** Math.min(w.fail++, 5)); })
      .finally(() => { this.loading--; });
  }
  /** At most one upload per frame. Returns true while something changes. */
  step(dt: number, frame: number): boolean {
    const job = this.queue.shift(), gl = this.gl;
    if (job) {
      const { w, level, img } = job, bytes = img.width * img.height * 5.33;
      if (w.cur) { gl.deleteTexture(w.cur.tex); this.bytes -= w.cur.bytes; } else w.fade = 0;
      w.cur = { tex: this.make(img, level), level, bytes }; w.busy = false; this.bytes += bytes;
      if (this.bytes > this.limit) {
        for (const o of this.works.filter(o => o.cur && o.used < frame - 6).sort((a, b) => a.used - b.used)) {
          if (this.bytes <= this.limit * 0.85) break;
          gl.deleteTexture(o.cur!.tex); this.bytes -= o.cur!.bytes; o.cur = null; o.fade = 0;
        }
      }
    }
    let moving = this.queue.length > 0;
    for (const w of this.works) if (w.cur && w.fade < 1) { w.fade = Math.min(1, w.fade + dt * 3); moving = true; }
    return moving || !!job;
  }
  get pending() { return this.loading + this.queue.length; }
}
