import * as THREE from 'three';
import type { Reflector } from 'three/addons/objects/Reflector.js';

/**
 * Planar mirrors are drawn before the main image, not from inside it. three.js keeps
 * separate light state for nested renders, so a mirror drawn mid-frame made every
 * material look up its program again, twice per frame. Drawing them up front also
 * lets the due ones be spread over several frames instead of all landing in one.
 */
export interface Mirror {
  /** Draw at the next opportunity, whatever the interval says. */
  refresh: () => void;
  setInterval: (frames: number) => void;
  setEnabled: (on: boolean) => void;
  dispose: () => void;
}

interface Entry {
  mesh: Reflector;
  skip: 'skipReflector' | 'skipLakeReflector';
  keep?: (o: THREE.Object3D) => boolean;
  /** Nothing in this mirror moves by itself, so a still camera needs few updates. */
  calm: boolean;
  draw: Reflector['onBeforeRender'];
  interval: number;
  enabled: boolean;
  stale: boolean;
  age: number;
  bounds: THREE.Box3;
  /** Draws nothing but this layer, on clear ground: the still surroundings come from a picture. */
  layer?: number;
}

/**
 * What a mirror still draws live. Rooms and landscape do not change, so they come from a picture
 * taken once (room-picture.ts); only what moves, and for floors the furniture standing on them, is drawn.
 */
export const MOVERS = 5, FURNITURE = 6, LAKESIDE = 7;
let sorted = 0;
function standByTheLake(o: THREE.Object3D): void {
  if (o.userData.skipLakeReflector) return;
  o.layers.enable(LAKESIDE);
  o.children.forEach(standByTheLake);
}
function sortLayers(scene: THREE.Scene): void {
  if (performance.now() < sorted) return;
  sorted = performance.now() + 700; // models and furniture arrive while the visitor is already walking
  const put = (o: THREE.Object3D, layer: number) => o.traverse((c) => { c.layers.enable(layer); });
  scene.traverse((o) => {
    // Lamps belong to every layer: their number is part of every shader
    if ((o as THREE.Light).isLight) { o.layers.enable(MOVERS); o.layers.enable(FURNITURE); o.layers.enable(LAKESIDE); }
    if (o.userData.mirrorMover) { put(o, MOVERS); put(o, FURNITURE); }
    else if (o.userData.inFloorMirror) o.layers.enable(FURNITURE);
    if (o.userData.lakeside) standByTheLake(o);
  });
}

const entries = new Set<Entry>();
let perFrame = 2;
/** How many mirrors may be redrawn in one frame (a stale one is always drawn). */
export const setMirrorBudget = (n: number): void => { perFrame = n; };

export function registerMirror(mesh: Reflector, opts: { skip?: Entry['skip']; interval?: number; calm?: boolean; keep?: Entry['keep']; layer?: number } = {}): Mirror {
  const entry: Entry = {
    mesh, skip: opts.skip ?? 'skipReflector', keep: opts.keep, calm: opts.calm ?? true, draw: mesh.onBeforeRender,
    interval: opts.interval ?? 1, enabled: true, stale: true, age: 0, bounds: new THREE.Box3(), layer: opts.layer,
  };
  mesh.onBeforeRender = () => {};
  entries.add(entry);
  return {
    refresh: () => { entry.stale = true; },
    setInterval: (n) => { entry.interval = Math.max(1, Math.round(n)); },
    setEnabled: (on) => { if (on && !entry.enabled) entry.stale = true; entry.enabled = on; },
    dispose: () => { entries.delete(entry); },
  };
}

const lit = new WeakMap<THREE.Object3D, boolean>();
function holdsLight(o: THREE.Object3D): boolean {
  let found = lit.get(o);
  if (found === undefined) {
    found = false;
    o.traverse((c) => { if ((c as THREE.Light).isLight) found = true; });
    lit.set(o, found);
  }
  return found;
}

// The number of lights is part of every shader, so lamps stay on while their fittings hide
function hide(o: THREE.Object3D, hidden: THREE.Object3D[]): void {
  if (!o.visible || (o as THREE.Light).isLight) return;
  if (holdsLight(o)) for (const c of o.children) hide(c, hidden);
  else { o.visible = false; hidden.push(o); }
}
function hideFlagged(o: THREE.Object3D, entry: Pick<Entry, 'skip' | 'keep'> & { drop?: Entry['keep'] }, hidden: THREE.Object3D[]): void {
  if (!o.visible) return;
  if (entry.drop?.(o) || (o.userData[entry.skip] && !entry.keep?.(o))) hide(o, hidden);
  else for (const c of o.children) hideFlagged(c, entry, hidden);
}

/** Hides what mirrors leave out; the returned function brings it back. */
export function hideFor(scene: THREE.Scene, skip: Entry['skip'], keep?: Entry['keep'], drop?: Entry['keep']): () => void {
  const hidden: THREE.Object3D[] = [];
  hideFlagged(scene, { skip, keep, drop }, hidden);
  return () => { for (const o of hidden) o.visible = true; };
}

const frustum = new THREE.Frustum();
const viewProj = new THREE.Matrix4();
const seenFrom = new THREE.Matrix4();
const ground = new THREE.Color();
const shown = (o: THREE.Object3D | null): boolean => { for (; o; o = o.parent) if (!o.visible) return false; return true; };

export function renderMirrors(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
  // The shared shadow map is redrawn by the main image, where nothing is hidden. Drawn
  // from here, the hidden objects would cast none.
  if (renderer.shadowMap.needsUpdate) {
    for (const e of entries) e.stale = true;
    return;
  }
  viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  let still = true;
  for (let i = 0; i < 16; i++) if (Math.abs(viewProj.elements[i] - seenFrom.elements[i]) > 1e-4) { still = false; break; }
  seenFrom.copy(viewProj);
  frustum.setFromProjectionMatrix(viewProj);

  const due: Entry[] = [];
  for (const e of entries) {
    if (!e.enabled) continue;
    if (!shown(e.mesh) || !frustum.intersectsObject(e.mesh)) { e.stale = true; continue; }
    e.age++;
    if (e.stale || e.age >= e.interval * (still && e.calm ? 4 : 1)) due.push(e);
  }
  due.sort((a, b) => Number(b.stale) - Number(a.stale) || b.age / b.interval - a.age / a.interval);
  let budget = perFrame;
  for (const e of due) {
    if (!e.stale && budget <= 0) break;
    budget--;
    e.stale = false;
    e.age = 0;
    if (e.layer !== undefined) {
      sortLayers(scene);
      e.mesh.getReflectionCamera(camera).layers.set(e.layer);
      const { background } = scene, alpha = renderer.getClearAlpha();
      renderer.getClearColor(ground);
      scene.background = null;
      renderer.setClearColor(0x000000, 0);
      try {
        e.draw.call(e.mesh, renderer, scene, camera, e.mesh.geometry, e.mesh.material as THREE.Material, null as never);
      } finally {
        scene.background = background;
        renderer.setClearColor(ground, alpha);
      }
      continue;
    }
    const back = hideFor(scene, e.skip, e.keep);
    try {
      e.draw.call(e.mesh, renderer, scene, camera, e.mesh.geometry, e.mesh.material as THREE.Material, null as never);
    } finally {
      back();
    }
  }
}
