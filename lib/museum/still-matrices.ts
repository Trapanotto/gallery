import * as THREE from 'three';

/**
 * Almost nothing in a museum moves, yet three.js rebuilds the matrix of every object
 * in every frame. This keeps a flat list instead: whatever moved lately is checked each
 * frame, the rest in turns, so something that starts to move is picked up within
 * `TURNS` frames and followed closely from then on.
 */
const TURNS = 6;
const FOLLOW = 90; // frames without movement until an object goes back to taking turns
const STRIDE = 10;

let changed = true;
// Streaming may build entire hierarchies off scene. Only invalidate the flat list
// when the parent receiving or losing children belongs to the tracked scene.
function invalidate(parent: THREE.Object3D): void {
  if (changed) return;
  for (let node: THREE.Object3D | null = parent; node; node = node.parent) {
    if (node === list[0]) {
      changed = true;
      return;
    }
  }
}

export function installSceneWatch(): void {
  const proto = THREE.Object3D.prototype;
  const { add, remove } = proto;
  proto.add = function (...o) { invalidate(this); return add.apply(this, o); };
  proto.remove = function (...o) { invalidate(this); return remove.apply(this, o); };
}

let list: THREE.Object3D[] = [];
let lamps: THREE.Light[] = [];
let seen = new Float64Array(0);
let follow = new Uint8Array(0);
let moving: number[] = [];
let turn = 0;

/** Drop references to the disposed scene even if no replacement ever renders. */
export function releaseSceneMatrices(scene: THREE.Scene): void {
  if (list[0] !== scene) return;
  list = [];
  lamps = [];
  seen = new Float64Array(0);
  follow = new Uint8Array(0);
  moving = [];
  changed = true;
}

function differs(i: number): boolean {
  const o = list[i], k = i * STRIDE, p = o.position, q = o.quaternion, s = o.scale;
  if (!o.matrixAutoUpdate) return o.matrixWorldNeedsUpdate;
  if (seen[k] === p.x && seen[k + 1] === p.y && seen[k + 2] === p.z && seen[k + 3] === q.x && seen[k + 4] === q.y && seen[k + 5] === q.z
    && seen[k + 6] === q.w && seen[k + 7] === s.x && seen[k + 8] === s.y && seen[k + 9] === s.z) return false;
  remember(i);
  return true;
}
function remember(i: number): void {
  const o = list[i], k = i * STRIDE, p = o.position, q = o.quaternion, s = o.scale;
  seen[k] = p.x; seen[k + 1] = p.y; seen[k + 2] = p.z; seen[k + 3] = q.x; seen[k + 4] = q.y; seen[k + 5] = q.z; seen[k + 6] = q.w;
  seen[k + 7] = s.x; seen[k + 8] = s.y; seen[k + 9] = s.z;
}

/** `everything`: something may have jumped (new mood, new shadow map), so skip nothing. */
export function updateSceneMatrices(scene: THREE.Scene, everything = false): readonly THREE.Light[] {
  if (changed || list[0] !== scene) {
    changed = false;
    list = [];
    // Light order follows the same traversal. Cache hidden lamps too so toggles need no rebuild.
    lamps = [];
    scene.traverse((o) => {
      list.push(o);
      if ((o as THREE.Light).isLight) lamps.push(o as THREE.Light);
    });
    seen = new Float64Array(list.length * STRIDE);
    follow = new Uint8Array(list.length);
    for (let i = 0; i < list.length; i++) remember(i);
    moving = [];
    scene.updateMatrixWorld();
    return lamps;
  }
  // A parent comes before its children, and updating it takes the children along
  // Compact in place. Removing settled objects preserves traversal order.
  let kept = 0;
  for (let j = 0; j < moving.length; j++) {
    const i = moving[j];
    if (differs(i)) { follow[i] = FOLLOW; list[i].updateMatrixWorld(); }
    if (--follow[i] > 0) moving[kept++] = i;
  }
  moving.length = kept;
  const step = everything ? 1 : TURNS;
  for (let i = everything ? 0 : turn; i < list.length; i += step) {
    if (follow[i] || !differs(i)) continue;
    follow[i] = FOLLOW;
    moving.push(i);
    list[i].updateMatrixWorld();
  }
  if (kept && moving.length > kept) moving.sort((a, b) => a - b);
  turn = (turn + 1) % TURNS;
  return lamps;
}
