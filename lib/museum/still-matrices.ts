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
export function installSceneWatch(): void {
  const proto = THREE.Object3D.prototype;
  const { add, remove } = proto;
  proto.add = function (...o) { changed = true; return add.apply(this, o); };
  proto.remove = function (...o) { changed = true; return remove.apply(this, o); };
}

let list: THREE.Object3D[] = [];
let seen = new Float64Array(0);
let follow = new Uint8Array(0);
let moving: number[] = [];
let turn = 0;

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
export function updateSceneMatrices(scene: THREE.Scene, everything = false): void {
  if (changed) {
    changed = false;
    list = [];
    scene.traverse((o) => { list.push(o); });
    seen = new Float64Array(list.length * STRIDE);
    follow = new Uint8Array(list.length);
    for (let i = 0; i < list.length; i++) remember(i);
    moving = [];
    scene.updateMatrixWorld();
    return;
  }
  // A parent comes before its children, and updating it takes the children along
  const kept: number[] = [];
  for (const i of moving) {
    if (differs(i)) { follow[i] = FOLLOW; list[i].updateMatrixWorld(); }
    if (--follow[i] > 0) kept.push(i);
  }
  moving = kept;
  const step = everything ? 1 : TURNS;
  for (let i = everything ? 0 : turn; i < list.length; i += step) {
    if (follow[i] || !differs(i)) continue;
    follow[i] = FOLLOW;
    moving.push(i);
    list[i].updateMatrixWorld();
  }
  moving.sort((a, b) => a - b);
  turn = (turn + 1) % TURNS;
}
