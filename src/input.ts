// Touch, mouse and keys, reduced to: walk vector, look deltas, taps.
import { clamp } from './math.ts';

export interface Handlers { look(dx: number, dy: number, touch: boolean): void; tap(x: number, y: number): void; hover(x: number, y: number): void; zoom(k: number): void; swipe(dir: number): void; key(k: string): boolean; start(): void; focused(): boolean }
const STICK = 52;
export class Input {
  walk: [number, number] = [0, 0]; run = false; private keys = new Set<string>(); private el: HTMLElement; private h: Handlers; private stick = document.querySelector<HTMLElement>('#stick')!;
  private fingers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; move: boolean; stick: boolean; touch: boolean; multi: boolean }>(); private vec: [number, number] = [0, 0]; private pinch = 0;
  constructor(el: HTMLElement, h: Handlers) {
    this.el = el; this.h = h;
    el.addEventListener('pointerdown', e => this.down(e)); el.addEventListener('pointermove', e => this.moved(e));
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(n, e => this.up(e, n === 'pointerup'));
    el.addEventListener('wheel', e => { e.preventDefault(); h.zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.03 : 0.0012))); }, { passive: false });
    for (const n of ['gesturestart', 'contextmenu']) el.addEventListener(n, e => e.preventDefault());
    addEventListener('keydown', e => {
      if (document.documentElement.classList.contains('flat')) return;
      const at = e.target instanceof HTMLElement ? e.target : null, press = e.key === 'Enter' || e.key === ' ';
      if (e.ctrlKey || e.metaKey || e.altKey || at?.closest('input,dialog,#panel') || (press && at?.closest('button'))) { if (e.key === 'Escape') h.key('Escape'); return; }
      if (e.repeat) { if (map(e.code) || e.key === ' ') e.preventDefault(); return; }
      if (h.key(e.key)) { e.preventDefault(); return; }
      const k = map(e.code); if (k) { this.keys.add(k); h.start(); e.preventDefault(); }
      this.run = e.shiftKey;
    });
    addEventListener('keyup', e => { const k = map(e.code); if (k) this.keys.delete(k); this.run = e.shiftKey; });
    addEventListener('blur', () => this.reset()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
  }
  reset() { this.keys.clear(); this.fingers.clear(); this.vec = [0, 0]; this.run = false; this.showStick(null); this.el.classList.remove('drag'); }
  private showStick(f: { sx: number; sy: number } | null) {
    this.stick.classList.toggle('on', !!f); this.stick.style.cssText = f ? `left:${f.sx - 52}px;top:${f.sy - 52}px;bottom:auto` : '';
    (this.stick.firstElementChild as HTMLElement).style.transform = f ? `translate(${this.vec[0] * 36}px,${this.vec[1] * 36}px)` : '';
  }
  private down(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button) return;
    const touch = e.pointerType !== 'mouse';
    if (touch) document.documentElement.classList.add('touch');
    this.el.focus({ preventScroll: true });
    try { this.el.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    const stick = touch && !this.h.focused() && e.clientX < innerWidth * 0.42 && e.clientY > innerHeight * 0.4 && ![...this.fingers.values()].some(f => f.stick);
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp, move: false, stick, touch, multi: false });
    const free = [...this.fingers.values()].filter(f => !f.stick); if (free.length > 1) for (const f of free) f.multi = true; // neither tap nor swipe
    this.pinch = 0;
  }
  private moved(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId);
    if (!f) { if (e.pointerType === 'mouse') this.h.hover(e.clientX, e.clientY); return; }
    const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
    if (!f.move && Math.hypot(f.x - f.sx, f.y - f.sy) > (f.touch ? 9 : 4)) { f.move = true; if (!this.h.focused()) this.h.start(); if (!f.stick) this.el.classList.add('drag'); }
    if (!f.move) return;
    if (f.stick) {
      const x = f.x - f.sx, y = f.y - f.sy, l = Math.hypot(x, y), k = clamp((l - 7) / (STICK - 7), 0, 1) / (l || 1);
      this.vec = [x * k, y * k]; this.showStick(f);
      return;
    }
    const free = [...this.fingers.values()].filter(o => !o.stick);
    if (free.length === 2) {
      const d = Math.hypot(free[0]!.x - free[1]!.x, free[0]!.y - free[1]!.y);
      if (this.pinch) this.h.zoom(this.pinch / d); this.pinch = d;
      if (this.h.focused()) return;
    }
    if (!this.h.focused() || free.length === 1) this.h.look(dx, dy, f.touch);
  }
  private up(e: PointerEvent, clean: boolean) {
    const f = this.fingers.get(e.pointerId); if (!f) return;
    this.fingers.delete(e.pointerId); this.pinch = 0;
    if (f.stick) { this.vec = [0, 0]; this.showStick(null); }
    if (!this.fingers.size) this.el.classList.remove('drag');
    if (!clean || f.multi) return;
    if (!f.move && e.timeStamp - f.t < 500) this.h.tap(e.clientX, e.clientY);
    else if (this.h.focused() && f.touch && e.timeStamp - f.t < 500 && Math.abs(f.x - f.sx) > 60 && Math.abs(f.x - f.sx) > 2 * Math.abs(f.y - f.sy)) this.h.swipe(f.x < f.sx ? 1 : -1);
  }
  /** Walk vector: right, forward. */
  read(): [number, number, number] {
    const k = this.keys, x = +k.has('r') - +k.has('l'), y = +k.has('f') - +k.has('b'), l = Math.hypot(x, y) || 1, turn = +k.has('tl') - +k.has('tr');
    this.walk = [clamp(x / l + this.vec[0], -1, 1), clamp(y / l - this.vec[1], -1, 1)];
    return [...this.walk, turn];
  }
}
const map = (c: string) => ({ KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', KeyQ: 'tl' } as Record<string, string>)[c];
