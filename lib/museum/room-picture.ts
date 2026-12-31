import * as THREE from 'three';
import { hideFor } from './mirrors.ts';

/**
 * Reflections from a picture. Each room, court and the lake shore is photographed once in all
 * directions, together with how far away everything is. A mirrored ray is followed through those
 * distances until it meets something, so walls, columns and mountains stand where a real mirror
 * would show them, from any place, and nothing has to be drawn a second time while walking.
 */
export interface RoomPicture {
  texture: THREE.CubeTexture;
  /** Bound by reference into every material that uses the picture. */
  uniforms: Record<'tRoom' | 'tFar' | 'uReady' | 'uLens2' | 'uEye' | 'uMin' | 'uMax', THREE.IUniform>;
  ready: { value: number };
  room: THREE.Box3;
  eye: THREE.Vector3;
  /** The picture is taken while this is visible. */
  attach: (mesh: THREE.Object3D) => void;
  setWanted: (on: boolean) => void;
  setSize: (face: number) => void;
  dispose: () => void;
}

export interface RoomPictureOptions {
  room: THREE.Box3;
  eye: THREE.Vector3;
  face?: number;
  near?: number;
  far?: number;
  outdoors?: boolean;
  /** Where visitors must be for it to be taken again; elsewhere parts of the room may be switched off. */
  zone?: THREE.Box3;
  /** Taken for water, which draws what moves live, but not the furniture. */
  water?: boolean;
  /** Keep furniture baked into this picture (floors that never draw furniture live). */
  bakedFurniture?: boolean;
  /** Left out: drawn live by the surface that uses the picture. */
  without?: (o: THREE.Object3D) => boolean;
  /** Seconds after which it is taken again, for skies with moving clouds. */
  every?: number;
  /** Blurred copies, for surfaces that are not mirror smooth. */
  soft?: boolean;
}

interface Entry {
  mesh: THREE.Object3D | null;
  o: RoomPictureOptions;
  target: THREE.WebGLCubeRenderTarget;
  cube: THREE.CubeCamera | null;
  wanted: boolean;
  face: number;
  /** Moments (in seconds after a change) at which the room is taken again: paintings stream in. */
  due: number[];
  clock: number;
  ready: { value: number };
}
const pictures = new Set<Entry>();
const RETAKE_FULL = [0, 3, 9, 25];
const RETAKE_COMPACT = [0, 6];
let compactMode = false;
const schedule = () => (compactMode ? [...RETAKE_COMPACT] : [...RETAKE_FULL]);
export function setRoomPictureCompact(compact: boolean): void {
  compactMode = compact;
}
let furnitureLive = false;
/** Furniture drawn live by the floors must not be in the picture as well. */
export function setFurnitureLive(on: boolean): void {
  if (on !== furnitureLive) { furnitureLive = on; refreshRoomPictures(); }
}

const FURNISHED = (o: THREE.Object3D) => Boolean(o.userData.inFloorMirror);
const MOVING = (o: THREE.Object3D) => Boolean(o.userData.mirrorMover);

const cameraFrustum = new THREE.Frustum();
const projectionView = new THREE.Matrix4();

// A reflector's local visibility may still be true inside a hidden wing.
// Stay conservative for shared pictures on transparent architectural groups.
function inView(mesh: THREE.Object3D) {
  for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return !mesh.frustumCulled || !(mesh instanceof THREE.Mesh) || cameraFrustum.intersectsObject(mesh);
}

/** Draws at most one face of one room per frame, prioritizing the active room. */
export function renderRoomPictures(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, dt: number): void {
  if (renderer.shadowMap.needsUpdate) return;
  cameraFrustum.setFromProjectionMatrix(projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  let best: Entry | null = null;
  let bestPrio = -1;
  for (const p of pictures) {
    if (!p.wanted || !p.mesh || !inView(p.mesh)) continue;
    p.clock += dt;
    if (p.face > 0) {
      if (bestPrio < 3) { best = p; bestPrio = 3; }
      continue;
    }
    if (!p.due.length || p.clock < p.due[0]) continue;
    const inside = (p.o.zone ?? p.o.room).containsPoint(camera.position);
    if (p.ready.value && !inside) continue;
    const prio = inside ? 2 : 1;
    if (prio > bestPrio) { best = p; bestPrio = prio; }
  }
  if (!best) return;
  const p = best;
  if (!p.cube) {
    p.cube = new THREE.CubeCamera(p.o.near ?? 0.2, p.o.far ?? 90, p.target);
    p.cube.position.copy(p.o.eye);
    p.cube.coordinateSystem = renderer.coordinateSystem;
    p.cube.updateCoordinateSystem();
    p.cube.updateMatrixWorld(true);
  }
  const last = p.face === 5;
  const furnished = p.o.water || p.o.bakedFurniture || !furnitureLive;
  const shown = hideFor(scene, p.o.outdoors ? 'skipLakeReflector' : 'skipReflector', furnished ? FURNISHED : undefined,
    (o) => ((p.o.water || furnitureLive) && MOVING(o)) || (!furnished && FURNISHED(o)) || Boolean(p.o.without?.(o)));
  const target = renderer.getRenderTarget();
  p.target.texture.generateMipmaps = last && p.o.soft !== false;
  try {
    renderer.setRenderTarget(p.target, p.face);
    renderer.render(scene, p.cube.children[p.face] as THREE.PerspectiveCamera);
  } finally {
    shown();
    renderer.setRenderTarget(target);
  }
  p.face = (p.face + 1) % 6;
  if (last) {
    p.due.shift();
    if (!p.due.length && p.o.every) p.due.push(p.clock + p.o.every * (compactMode ? 2.2 : 1));
    p.ready.value = 1;
  }
}

/** New mood or weather: every room looks different now. */
export function refreshRoomPictures(): void {
  for (const p of pictures) { p.due = schedule(); p.clock = 0; }
}

export function createRoomPicture(o: RoomPictureOptions): RoomPicture {
  const face = o.face ?? 256;
  const depth = new THREE.CubeDepthTexture(face);
  const target = new THREE.WebGLCubeRenderTarget(face, {
    type: THREE.HalfFloatType, generateMipmaps: false, minFilter: o.soft === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter, depthTexture: depth as unknown as THREE.DepthTexture, // the typings only know the flat kind
  });
  const ready = { value: 0 };
  const entry: Entry = { mesh: null, o, target, cube: null, wanted: true, face: 0, due: schedule(), clock: 0, ready };
  pictures.add(entry);
  return {
    texture: target.texture, ready, room: o.room, eye: o.eye,
    uniforms: {
      tRoom: { value: target.texture }, tFar: { value: depth }, uReady: ready, uLens2: { value: new THREE.Vector2(o.near ?? 0.2, o.far ?? 90) },
      uEye: { value: o.eye }, uMin: { value: o.room.min }, uMax: { value: o.room.max },
    },
    attach: (mesh) => { entry.mesh = mesh; },
    setWanted: (on) => { entry.wanted = on; },
    setSize: (n) => {
      if (target.width === n) return;
      target.setSize(n, n);
      ready.value = entry.face = 0;
      entry.due = schedule();
      entry.clock = 0;
    },
    dispose: () => { pictures.delete(entry); depth.dispose(); target.dispose(); },
  };
}

/** `follow` gives the direction, seen from where the picture was taken, of what a mirrored ray meets. */
export const ROOM_PICTURE_GLSL = /* glsl */ `
  uniform samplerCube tRoom, tFar;
  uniform float uReady;
  uniform vec2 uLens2;
  uniform vec3 uMin, uMax, uEye;

  // Distance from the eye to what the picture shows in this direction
  float reach( vec3 d ) {
    vec3 a = abs( d );
    float z = textureLod( tFar, d, 0.0 ).r;
    return uLens2.x * uLens2.y / ( uLens2.y - z * ( uLens2.y - uLens2.x ) ) * length( d ) / max( a.x, max( a.y, a.z ) );
  }
  float roomEnd( vec3 from, vec3 R ) {
    vec3 far = max( ( uMin - from ) / R, ( uMax - from ) / R );
    return min( min( far.x, far.y ), far.z );
  }
  vec3 follow( vec3 from, vec3 R, float first, float grow, float end, float slack, out float t ) {
    vec3 o = from - uEye;
    float a = 0.0, b = first;
    bool behind = false;
    t = end;
    for ( int i = 0; i < 22; i ++ ) {
      b = min( b, end );
      vec3 q = o + R * b;
      bool past = length( q ) > reach( q );
      if ( past && ! behind ) {
        float lo = a, hi = b;
        for ( int k = 0; k < 7; k ++ ) {
          float m = 0.5 * ( lo + hi );
          vec3 p = o + R * m;
          if ( length( p ) > reach( p ) ) hi = m; else lo = m;
        }
        // At a surface the gap closes; where it does not, the ray only passed behind an edge and goes on
        vec3 p = o + R * hi;
        if ( length( p ) - reach( p ) < slack + 0.03 * hi ) { t = hi; break; }
      }
      behind = past;
      if ( b >= end ) break;
      a = b; b *= grow;
    }
    return o + R * t;
  }
`;
