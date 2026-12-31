// Picks a starting tier from the hardware and then keeps the frame rate by adjusting resolution, last of all the tier.
import type { Tier } from './render.ts';
import { store } from './store.ts';
import { clamp } from './math.ts';

export function guess(gpu: string, mobile: boolean, cores: number, memory: number): Tier {
  const g = gpu.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(g)) return 0;
  if (mobile) {
    if (/apple/.test(g)) return 1;
    if (/adreno \(tm\) ([789]\d\d)|adreno.*x\d|immortalis|mali-g(6[1-9]\d|7[1-9]\d|9\d\d)|xclipse/.test(g)) return 1;
    return 0;
  }
  if (/nvidia|geforce|rtx|gtx|quadro|radeon (rx|pro)|apple m\d|apple gpu/.test(g)) return /geforce (gt |mx|[789]\d\dm)|gtx [4-9]\d\dm?\b/.test(g) ? 1 : 2;
  if (/iris\(r\) xe|arc|radeon/.test(g)) return 1;
  if (/intel|mali|adreno|powervr/.test(g)) return 0;
  return cores >= 8 && memory >= 8 ? 1 : 0;
}
/** Pixels drawn per frame at most, by tier. */
const BUDGET = [0.95e6, 2.1e6, 5.2e6], FLOOR = [0.34, 0.6, 0.6];

export class Quality {
  mode = store.get('quality') ?? 'auto'; tier: Tier; scale = 1; private times: number[] = []; private good = 0; private cap = 1; private wait = 0; private sum = 0; private long = 0;
  /** Frame time to hold: 60 per second, or whatever the display allows. */
  private goal = 1000 / 60; private before = 0; private futile = 0; private start = 0;
  private guessed: Tier;
  constructor(guessed: Tier) { this.guessed = guessed; const forced = new URLSearchParams(location.search).get('q'); if (forced && /^[012]$/.test(forced)) this.mode = forced; this.tier = this.mode === 'auto' ? guessed : (+this.mode as Tier); }
  next() { const l = ['auto', '0', '1', '2']; this.mode = l[(l.indexOf(this.mode) + 1) % 4]!; store.set('quality', this.mode); this.tier = this.mode === 'auto' ? this.guessed : (+this.mode as Tier); this.scale = this.cap = 1; this.goal = 1000 / 60; this.before = this.start = 0; this.reset(); }
  private reset() { this.times = []; this.sum = 0; }
  size(w: number, h: number, dpr: number): [number, number] {
    const ratio = Math.min(dpr, this.tier === 0 ? 1.5 : 2), k = Math.min(ratio, Math.sqrt(BUDGET[this.tier]! / (w * h))) * this.scale;
    return [Math.round(w * k), Math.round(h * k)];
  }
  /** Feed every continuous frame. Returns what should change. */
  tick(ms: number): 'size' | 'tier' | null {
    // One long frame is a hitch, several in a row are a device far below its limit
    if (ms <= 250) this.long = 0; else if (++this.long < 3) { this.reset(); return null; }
    if (this.wait > 0) { this.wait -= ms; return null; }
    this.times.push(ms); this.sum += ms;
    const n = this.times.length; if (n < 45 && (n < 5 || this.sum < 1500)) return null;
    const s = this.times.sort((a, b) => a - b), mid = s[n >> 1]!, slow = s[Math.floor(n * 0.85)]!; this.reset();
    if (mid > this.goal * 1.2 || slow > this.goal * 2.1) {
      this.good = 0;
      // Fewer pixels did not help twice: either the display is capped (30 Hz power saving) or the GPU is not the limit
      this.futile = this.before && mid > this.before * 0.93 ? this.futile + 1 : 0; this.before = mid;
      if (this.futile >= 2 && slow < mid * 1.2) { this.goal = mid; this.scale = this.start; this.cap = this.start; this.futile = 0; this.wait = 500; return 'size'; }
      if (this.scale > FLOOR[this.tier]! + 0.01) {
        if (!this.futile) this.start = Math.max(this.start, this.scale);
        this.cap = this.scale * 0.97; this.scale = Math.max(FLOOR[this.tier]!, this.scale * clamp(Math.sqrt(this.goal * 1.05 / mid), 0.7, 0.92)); this.wait = 250; return 'size';
      }
      if (this.mode === 'auto' && this.tier > 0 && mid > this.goal * 1.3) { this.tier = (this.tier - 1) as Tier; this.guessed = this.tier; this.scale = 0.85; this.cap = 1; this.before = 0; this.wait = 1500; return 'tier'; }
    } else {
      this.before = 0; this.futile = 0;
      if (mid < this.goal * 1.08 && ++this.good >= 6 && this.scale < this.cap - 0.02) { this.good = 0; this.scale = Math.min(this.cap, this.scale * 1.08); this.wait = 250; return 'size'; }
    }
    return null;
  }
}
