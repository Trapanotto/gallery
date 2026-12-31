import './style.css';
import { Input } from './input.ts';
import { clamp, mix, smooth, turn, type V3 } from './math.ts';
import { arrival, blocked, move, pick, route, viewpoint, type P2 } from './nav.ts';
import { Panel, lightbox } from './panel.ts';
import { Quality, guess } from './quality.ts';
import { Renderer, type Camera } from './render.ts';
import { ROOMS } from './rooms.ts';
import { Sound } from './sound.ts';
import { store } from './store.ts';
import { t } from './text.ts';
import { BASE, loadWorks, note, works } from './works.ts';
import { ATRIUM, EYE, TERRACE, cellAt, paintings } from './world.ts';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const root = document.documentElement, canvas = $<HTMLCanvasElement>('#view'), intro = $('#intro'), hint = $('#hint'), caption = $('#caption');
const params = new URLSearchParams(location.search), sound = new Sound();
const deep = paintings.findIndex(p => p.id === params.get('work'));
let r: Renderer | null = null, quality: Quality;

// ---------- visitor ----------
const cam: Camera = { ...arrival(ATRIUM), fov: 1 };
const vel: P2 = [0, 0];
let path: P2[] = [], stuck = 0, focus = -1, zoom = 1, near = -1, acted = false, lookX = 0, lookY = 0;
let fly: { from: Camera; to: { p: V3; yaw: number; pitch: number }; t: number; time: number } | null = null;
/** Where the visitor returns to after looking at a work. */
let stand: { p: V3; yaw: number; pitch: number } | null = null;

const baseFov = () => { const a = innerWidth / innerHeight; return a > 1 ? 1.08 : clamp(2 * Math.atan(Math.tan(0.5) / a), 1.08, 1.42); };
const ground = (p: V3): V3 => [p[0], EYE, p[2]];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function glide(to: { p: V3; yaw: number; pitch: number }) {
  const d = Math.hypot(to.p[0] - cam.p[0], to.p[2] - cam.p[2]);
  fly = { from: { ...cam, p: [...cam.p] }, to, t: 0, time: calm.matches ? 0.01 : clamp(0.55 + d * 0.13, 0.6, 1.5) }; wake();
}
function look(i: number) {
  const p = paintings[i]; if (!p) return;
  const far = cellAt(cam.p[0], cam.p[2]) !== p.cell, v = viewpoint(p, baseFov(), innerWidth / innerHeight);
  path = []; near = -1; lookX = lookY = 0; acted = true; hint.classList.remove('on');
  const s: P2 = [p.p[0] + p.n[0] * 2.4, p.p[2] + p.n[2] * 2.4];
  let k = 0; while (blocked(s[0], s[1]) && k++ < 12) { s[0] -= p.n[0] * 0.1; s[1] -= p.n[2] * 0.1; }
  stand = { p: [s[0], EYE, s[1]], yaw: v.yaw, pitch: 0 };
  focus = i; zoom = 1; root.classList.add('focus'); describe(i, true); address(i);
  if (far || jumping) jump(v); else glide(v);
}
function leave() {
  if (focus < 0) return;
  focus = -1; zoom = 1; lookX = lookY = 0; root.classList.remove('focus'); describe(-1, false); address(-1);
  if (stand) (jumping ? jump : glide)(stand);
}
let jumps = 0, jumping = false;
/** Change of place behind a short black moment. */
function jump(v: { p: V3; yaw: number; pitch: number }) {
  const mine = ++jumps; jumping = true; fly = null; path = []; vel[0] = vel[1] = 0;
  canvas.animate([{ opacity: 0 }], { duration: 160, fill: 'forwards' }).onfinish = async () => {
    if (mine !== jumps) return;
    await r?.prepare(cellAt(v.p[0], v.p[2])); if (mine !== jumps) return;
    jumping = false; fly = null; path = []; vel[0] = vel[1] = lookX = lookY = 0; cam.p = [...v.p]; cam.yaw = v.yaw; cam.pitch = v.pitch; if (focus < 0) nearby(); if (r) r.changed = true; wake();
    canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: 60, fill: 'forwards' });
  };
}
function visit(cell: number) { if (focus >= 0) { focus = -1; root.classList.remove('focus'); address(-1); } near = -1; describe(-1, false); zoom = 1; acted = true; hint.classList.remove('on'); jump(arrival(cell)); }

/** The address always leads back to the work in view. */
function address(i: number) {
  const u = new URL(location.href); if (i < 0) u.searchParams.delete('work'); else u.searchParams.set('work', paintings[i]!.id);
  history.replaceState(null, '', u);
}
function describe(i: number, full: boolean) {
  const w = works[i];
  if (!w) { caption.classList.add('off'); return; }
  caption.hidden = false; caption.classList.remove('off'); caption.classList.toggle('full', full);
  caption.children[0]!.textContent = w.title; caption.children[1]!.textContent = full ? note(w) : ''; caption.children[2]!.textContent = full ? ROOMS[w.room]!.name : '';
}
function ray(x: number, y: number): V3 {
  const f = Math.tan(cam.fov / 2), a = (x / innerWidth * 2 - 1) * f * innerWidth / innerHeight, b = (1 - y / innerHeight * 2) * f;
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), l = Math.hypot(a, b, 1);
  return [(a * cy + b * sy * sp - sy * cp) / l, (b * cp + sp) / l, (-a * sy + b * cy * sp - cy * cp) / l];
}

const panel = new Panel({
  room: c => { panel.toggle(false); visit(c); },
  work: i => { if (panel.flat) lightbox(i); else { panel.toggle(false); look(i); } },
  sound: () => sound.toggle(), soundOn: () => sound.on,
  quality: () => (quality.mode === 'auto' ? t('auto') : t(`q${quality.mode as '0' | '1' | '2'}`)),
  nextQuality: () => { quality.next(); void r?.setTier(quality.tier).then(refit); },
  language: () => { if (focus >= 0) describe(focus, true); showHint(); },
});

const input = new Input(canvas, {
  look(dx, dy, touch) {
    if (focus >= 0 && zoom < 0.95) { // closer than the whole picture: drag it around
      const p = paintings[focus]!, d = Math.abs((cam.p[0] - p.p[0]) * p.n[0] + (cam.p[2] - p.p[2]) * p.n[2]), k = 2 * d * Math.tan(cam.fov / 2) / innerHeight, half = p.size / 2;
      const s = clamp((cam.p[0] - p.p[0]) * p.n[2] - (cam.p[2] - p.p[2]) * p.n[0] - dx * k, -half, half);
      cam.p = [p.p[0] + p.n[0] * d + p.n[2] * s, clamp(cam.p[1] + dy * k, p.p[1] - half, p.p[1] + half), p.p[2] + p.n[2] * d - p.n[0] * s]; r!.changed = true; wake(); return;
    }
    if (focus >= 0) { if (!touch) { if (Math.hypot(dx, dy) > 2) { lookX += dx; if (Math.abs(lookX) > 50) { lookX = 0; leave(); } } } return; }
    if (fly) return;
    const k = cam.fov / innerHeight * (touch ? 1.9 : 1.25); lookX += dx * k; lookY += dy * k; wake();
  },
  tap(x, y) {
    sound.wake(); if (panel.open) { panel.toggle(false); return; }
    const h = pick(cam.p, ray(x, y));
    if (focus >= 0) { const i = h?.work ? paintings.indexOf(h.work) : -1; if (i >= 0 && i !== focus) look(i); else leave(); return; }
    start();
    if (h?.work && h.t < 16) look(paintings.indexOf(h.work));
    else if (h?.floor && !fly) { path = route([cam.p[0], cam.p[2]], h.floor) ?? []; stuck = 0; }
    wake();
  },
  hover(x, y) { const h = pick(cam.p, ray(x, y)); canvas.classList.toggle('point', !!h?.work && h.t < 16); },
  zoom(k) { zoom = clamp(zoom * k, focus >= 0 ? 0.3 : 0.55, 1); if (focus >= 0 && zoom === 1 && k > 1 && !fly && !jumping) glide(viewpoint(paintings[focus]!, baseFov(), innerWidth / innerHeight)); wake(); },
  swipe(d) { if (focus >= 0 && zoom > 0.95) look((focus + d + paintings.length) % paintings.length); },
  key(k) {
    if (k === 'Escape') { if (panel.open) panel.toggle(false); else leave(); return true; }
    if (k === 'm' || k === 'M') { panel.toggle(); return true; }
    if (focus >= 0 && (k === 'ArrowRight' || k === 'ArrowLeft')) { look((focus + (k === 'ArrowRight' ? 1 : -1) + paintings.length) % paintings.length); return true; }
    if (k === 'Enter' || k === 'e' || k === 'E' || k === ' ') { if (focus >= 0) leave(); else if (near >= 0) look(near); wake(); return true; }
    return false;
  },
  start() { sound.wake(); start(); if (focus >= 0) leave(); wake(); },
  focused: () => focus >= 0,
});
function start() { if (!acted) { acted = true; hint.classList.remove('on'); store.set('seen', '1'); } }
function showHint() { hint.textContent = t(root.classList.contains('touch') ? 'touch' : 'mouse'); }

/** Advances the visitor. Returns true while anything moves. */
function step(dt: number): boolean {
  const before: V3 = [...cam.p], yaw = cam.yaw, pitch = cam.pitch, fov = cam.fov;
  const target = 2 * Math.atan(Math.tan(baseFov() / 2) * zoom); cam.fov = Math.abs(target - cam.fov) < 1e-4 ? target : mix(cam.fov, target, 1 - Math.exp(-dt * 10));
  const [sx, fy, tn] = input.read(), pushing = Math.hypot(sx, fy) > 0.02;
  if (fly && pushing && fly.to === stand) { cam.p = ground(cam.p); [cam.p[0], cam.p[2]] = move(cam.p[0], cam.p[2], 0, 0); fly = null; }
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / fly.time); const k = smooth(fly.t), { from, to } = fly;
    cam.p = [mix(from.p[0], to.p[0], k), mix(from.p[1], to.p[1], k), mix(from.p[2], to.p[2], k)]; cam.yaw = from.yaw + turn(from.yaw, to.yaw) * k; cam.pitch = mix(from.pitch, to.pitch, k);
    if (fly.t === 1) { fly = null; if (focus < 0) nearby(); }
    lookX = lookY = 0; return true;
  }
  if (focus >= 0) return cam.fov !== fov;
  if (pushing) path = [];
  // Look: a little smoothing hides uneven touch events
  const e = 1 - Math.exp(-dt * 28); cam.yaw += lookX * e + tn * dt * 1.9; cam.pitch = clamp(cam.pitch + lookY * e, -1.2, 1.2); lookX *= 1 - e; lookY *= 1 - e;
  if (Math.abs(lookX) + Math.abs(lookY) < 1e-5) lookX = lookY = 0;
  let wx = 0, wz = 0;
  if (pushing) { const v = input.run ? 5.6 : 3.3, c = Math.cos(cam.yaw), s = Math.sin(cam.yaw); wx = (sx * c - fy * s) * v; wz = (-sx * s - fy * c) * v; }
  else if (path.length) {
    const [x, z] = path[0]!, dx = x - cam.p[0], dz = z - cam.p[2], d = Math.hypot(dx, dz);
    if (d < (path.length > 1 ? 0.35 : 0.08)) path.shift();
    else { const v = Math.min(path.length > 1 ? 3.8 : 3.8 * Math.min(1, d / 0.9) + 0.25, 3.8); wx = dx / d * v; wz = dz / d * v; if (d > 0.7 && !lookX) { const a = turn(cam.yaw, Math.atan2(-dx, -dz)); cam.yaw += a * (1 - Math.exp(-dt * 2.4)); } }
  }
  const a = 1 - Math.exp(-dt * (wx || wz ? 9 : 13)); vel[0] += (wx - vel[0]) * a; vel[1] += (wz - vel[1]) * a;
  if (Math.hypot(...vel) < 0.01) vel[0] = vel[1] = 0;
  if (vel[0] || vel[1]) {
    [cam.p[0], cam.p[2]] = move(cam.p[0], cam.p[2], vel[0] * dt, vel[1] * dt);
    const went = Math.hypot(cam.p[0] - before[0], cam.p[2] - before[2]);
    if (path.length && went < 0.2 * Math.hypot(...vel) * dt) { stuck += dt; if (stuck > 0.5) path = []; } else stuck = 0;
    sound.update(went, cam.p[0] < -11 || cam.p[2] < -13.3, clamp((-cam.p[2] - 9) / 6, 0, 1) * +(Math.abs(cam.p[0]) < 15));
    nearby();
  } else if (cam.yaw !== yaw) nearby();
  return cam.p[0] !== before[0] || cam.p[2] !== before[2] || cam.yaw !== yaw || cam.pitch !== pitch || cam.fov !== fov || path.length > 0 || pushing || lookX !== 0 || lookY !== 0;
}
/** Quiet title when standing in front of a work. */
function nearby() {
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw); let best = -1, top = 0.86;
  paintings.forEach((p, i) => { const dx = p.p[0] - cam.p[0], dz = p.p[2] - cam.p[2], d = Math.hypot(dx, dz); if (d > 3.6 || dx * p.n[0] + dz * p.n[2] > 0) return; const a = (dx * fx + dz * fz) / d; if (a > top) { top = a; best = i; } });
  if (best !== near) { near = best; describe(best, false); }
}

// ---------- loop ----------
let last = 0, asleep = true, quiet = 0, clock = 0;
function wake() { quiet = 0; if (asleep && r) { asleep = false; last = 0; requestAnimationFrame(tick); } }
function tick(now: number) {
  if (!r || document.hidden) { asleep = true; return; }
  if (resized) { resized = false; size(); }
  const ms = last ? now - last : 16.7, dt = Math.min(ms / 1000, 0.1); last = now; clock += dt;
  const moving = step(dt), here = cellAt(cam.p[0], cam.p[2]), alive = here >= ATRIUM;
  // Water and leaves move, but a weak device may rest at half the rate while the visitor stands still
  if (moving || r.changed || alive || quiet < 12) {
    if (!(alive && !moving && !r.changed && quality.tier === 0 && (++half & 1))) { const settling = r.draw(cam, dt, clock, focus); quiet = moving || settling || r.changed ? 0 : quiet + 1; }
    const change = quality.tick(ms);
    if (change === 'size') refit(); else if (change === 'tier') void r.setTier(quality.tier).then(refit);
  } else { asleep = true; return; }
  requestAnimationFrame(tick);
}
let half = 0, resized = false;
/** A new size clears the canvas, so it waits for the start of the next frame. */
function refit() { resized = true; if (r) r.changed = true; wake(); }
function size() { if (!r) return; r.resize(...quality.size(innerWidth, innerHeight, devicePixelRatio || 1)); r.changed = true; wake(); }

// ---------- start ----------
function flat() {
  intro.remove(); panel.showFlat();
  if (deep >= 0) lightbox(deep);
}
async function begin() {
  const ready = loadWorks();
  if (params.get('mode') === '2d') { await ready; flat(); return; }
  const mobile = matchMedia('(pointer: coarse)').matches; if (mobile) root.classList.add('touch');
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) { await ready; flat(); return; }
  const info = probe.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(probe.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : probe.RENDERER)); probe.getExtension('WEBGL_lose_context')?.loseContext();
  quality = new Quality(guess(gpu, mobile, navigator.hardwareConcurrency || 4, (navigator as { deviceMemory?: number }).deviceMemory ?? 8));
  try {
    r = new Renderer(canvas, BASE, quality.tier); quality.tier = r.tier;
    try { const s = JSON.parse(sessionStorage.getItem('kt-pose') ?? 'null') as { p: V3; yaw: number } | null; sessionStorage.removeItem('kt-pose'); if (s && deep < 0 && !blocked(s.p[0], s.p[2])) { cam.p = ground(s.p); cam.yaw = s.yaw; } } catch { /* start in the hall */ }
    if (deep >= 0) { focus = deep; const v = viewpoint(paintings[deep]!, baseFov(), innerWidth / innerHeight); Object.assign(cam, { p: v.p, yaw: v.yaw, pitch: 0 }); }
    cam.fov = baseFov();
    await r.first(cellAt(cam.p[0], cam.p[2]), p => intro.style.setProperty('--p', String(0.04 + p * 0.96)));
  } catch (e) { console.error(e); r = null; await ready; flat(); return; }
  void ready.then(() => { if (focus >= 0) describe(focus, true); else describe(near, false); if (panel.open) panel.render(); });
  r.onchange = wake;
  canvas.addEventListener('webglcontextlost', () => {
    try { sessionStorage.setItem('kt-pose', JSON.stringify({ p: cam.p, yaw: cam.yaw })); } catch { /* start in the hall */ }
    hint.textContent = t('lost'); hint.classList.add('on'); setTimeout(() => location.reload(), 1200);
  });
  size(); if (deep >= 0) { const f = focus; focus = -1; look(f); }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    intro.classList.add('off'); performance.mark('gallery-ready'); setTimeout(() => intro.remove(), 1000);
    if (!acted) { showHint(); hint.classList.add('on'); }
  }));
  addEventListener('resize', () => { size(); if (focus >= 0) { const v = viewpoint(paintings[focus]!, baseFov(), innerWidth / innerHeight); if (jumping) jump(v); else glide(v); } });
  document.addEventListener('visibilitychange', () => { sound.pause(document.hidden); wake(); });
  setTimeout(() => r?.details(), 60);
  if (params.has('debug')) Object.assign(window, { gallery: { cam, r, quality, look, leave, visit, wake, input, paintings, TERRACE, state: () => ({ focus, near, path, fly: !!fly, asleep }) } });
}
void begin();
