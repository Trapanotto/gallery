import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { hideFor, registerMirror } from './mirrors.ts';
import type { AnimatedWaterSurface } from './water.ts';

/**
 * Light mirrored by a stone floor, added on top of the floor itself. Two sources:
 * - a planar mirror with depth, so the blur grows with the height of what is mirrored,
 *   the way polished stone does it: chair legs sharp, ceiling soft;
 * - a cube map of the room, taken once, whose rays are bent to the room's walls.
 *   It costs next to nothing per frame and serves the weaker devices.
 */
export interface PolishedFloorOptions {
  geometry: THREE.BufferGeometry; // flat, in the xy plane, turned to face up by its mesh
  height: number;
  position: [number, number];
  /** Tangent of the half angle over which the finish scatters light. */
  roughness: number;
  strength: number;
  /** Slab size in metres; each slab lies a hair out of level, as real ones do. */
  slab?: [number, number];
  /** False: always the picture taken once, never a live mirror. */
  live?: boolean;
  room: { min: [number, number, number]; max: [number, number, number]; eye: [number, number, number] };
}

export interface PolishedFloor extends AnimatedWaterSurface {
  setSource: (planar: boolean, size: number, interval: number) => void;
  /** The picture of the room, for other things in it that mirror; from then on it is always taken. */
  sharePicture: () => RoomProbe;
}

export interface RoomProbe {
  texture: THREE.CubeTexture;
  ready: { value: number };
  room: THREE.Box3;
  eye: THREE.Vector3;
}

interface Probe {
  mesh: THREE.Object3D;
  room: THREE.Box3;
  eye: THREE.Vector3;
  target: THREE.WebGLCubeRenderTarget;
  cube: THREE.CubeCamera | null;
  wanted: boolean;
  face: number;
  /** Moments (in seconds after a change) at which the room is taken again: paintings stream in. */
  due: number[];
  clock: number;
  ready: { value: number };
  outdoors?: boolean;
}
const probes = new Set<Probe>();
const RETAKE = [0, 3, 9, 25];

/** Draws at most one face of one room per frame. */
export function renderRoomProbes(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, dt: number): void {
  if (renderer.shadowMap.needsUpdate) return;
  for (const p of probes) {
    if (!p.wanted || !p.mesh.visible) continue;
    p.clock += dt;
    if (p.face === 0) {
      if (!p.due.length || p.clock < p.due[0]) continue;
      // Until someone is in the room, parts of it may be switched off
      if (!p.room.containsPoint(camera.position) && p.ready.value) continue;
    }
    if (!p.cube) {
      p.cube = new THREE.CubeCamera(0.2, 90, p.target);
      p.cube.position.copy(p.eye);
      p.cube.coordinateSystem = renderer.coordinateSystem;
      p.cube.updateCoordinateSystem();
      p.cube.updateMatrixWorld(true);
    }
    const last = p.face === 5;
    const shown = hideFor(scene, p.outdoors ? 'skipLakeReflector' : 'skipReflector');
    const target = renderer.getRenderTarget();
    p.target.texture.generateMipmaps = last;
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
      p.ready.value = 1;
    }
    return;
  }
}

/** New mood or weather: every room looks different now. */
export function refreshRoomProbes(): void {
  for (const p of probes) { p.due = [...RETAKE]; p.clock = 0; }
}

const FACE = 256;

/** A picture of the surroundings of `eye`, taken again whenever mood or weather change, while `mesh` is visible. */
export function createRoomProbe(room: THREE.Box3, eye: THREE.Vector3, outdoors = false): RoomProbe & { attach: (mesh: THREE.Object3D) => void; dispose: () => void } {
  const target = new THREE.WebGLCubeRenderTarget(FACE, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter });
  const ready = { value: 0 };
  let probe: Probe | null = null;
  return {
    texture: target.texture, ready, room, eye,
    attach: (mesh) => { probes.add(probe = { mesh, room, eye, target, cube: null, wanted: true, face: 0, due: [...RETAKE], clock: 0, ready, outdoors }); },
    dispose: () => { if (probe) probes.delete(probe); target.dispose(); },
  };
}

export function createPolishedFloor(o: PolishedFloorOptions): PolishedFloor {
  const depth = new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType);
  const target = new THREE.WebGLCubeRenderTarget(FACE, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter });
  const ready = { value: 0 };
  const room = new THREE.Box3(new THREE.Vector3(...o.room.min), new THREE.Vector3(...o.room.max));
  const reflector = new Reflector(o.geometry, {
    clipBias: 0.002,
    textureWidth: 1024,
    textureHeight: 1024,
    multisample: 0,
    shader: {
      name: 'PolishedFloor',
      uniforms: {
        color: { value: new THREE.Color() }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() },
        uPlanar: { value: 1 },
        uUnproject: { value: new THREE.Matrix4() }, uLens: { value: 1 }, uAspect: { value: 1 }, uFrame: { value: 0 },
        uRough: { value: o.roughness }, uStrength: { value: o.strength }, uSlab: { value: new THREE.Vector2(...(o.slab ?? [0, 0])) },
        uMin: { value: room.min }, uMax: { value: room.max }, uEye: { value: new THREE.Vector3(...o.room.eye) },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUvReflect;
        varying vec3 vWp;
        void main() {
          vUvReflect = textureMatrix * vec4( position, 1.0 );
          vec4 wp = modelMatrix * vec4( position, 1.0 );
          vWp = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse, tDepth;
        uniform samplerCube tRoom;
        uniform mat4 uUnproject;
        uniform float uPlanar, uReady, uLens, uAspect, uFrame, uRough, uStrength;
        uniform vec2 uSlab;
        uniform vec3 uMin, uMax, uEye;
        varying vec4 vUvReflect;
        varying vec3 vWp;

        float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
        float noise( vec2 p ) {
          vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
        }
        // How far the mirrored ray travels before it meets something
        float travel( vec2 uv ) {
          vec4 h = uUnproject * vec4( vec3( uv, texture2D( tDepth, uv ).r ) * 2.0 - 1.0, 1.0 );
          return min( distance( h.xyz / h.w, vWp ), 40.0 );
        }

        void main() {
          vec3 V = cameraPosition - vWp;
          float dist = length( V ); V /= dist;
          float nv = clamp( V.y, 0.02, 1.0 );

          // Footfall dulls the polish in broad, soft patches
          float worn = noise( vWp.xz * 0.55 ) * 0.6 + noise( vWp.xz * 1.9 + 7.0 ) * 0.4;
          float rough = uRough * mix( 0.75, 1.5, worn );
          vec2 tilt = vec2( 0.0 );
          float face = 1.0;
          if ( uSlab.x > 0.0 ) {
            vec2 s = vWp.xz / uSlab, id = floor( s ), e = abs( fract( s ) - 0.5 ) * uSlab;
            float px = dist * 0.0012 / nv;
            tilt = ( vec2( hash( id + 3.1 ), hash( id + 8.7 ) ) - 0.5 ) * 0.007;
            rough *= mix( 0.8, 1.35, hash( id + 21.0 ) );
            vec2 joint = smoothstep( vec2( 0.0 ), vec2( 0.006 + px ), uSlab * 0.5 - 0.008 - e );
            face = mix( joint.x * joint.y, 1.0, smoothstep( 6.0, 26.0, dist ) * 0.5 );
          }

          vec3 refl;
          if ( uPlanar > 0.5 ) {
            vec2 uv = vUvReflect.xy / vUvReflect.w;
            float t = travel( uv );
            vec2 px = vec2( uLens / uAspect, uLens );
            vec2 lean = t / ( t + dist ) * px;
            uv += vec2( tilt.x, tilt.y ) * lean * 2.0;
            // The blur must not end where the depth jumps: look around first
            t = ( t + travel( uv + rough * lean * vec2( 0.8, 0.5 ) ) + travel( uv - rough * lean * vec2( 0.8, -0.5 ) ) + travel( uv - rough * lean * vec2( 0.0, 1.2 ) ) ) * 0.25;
            // Seen at a low angle the scatter is drawn out towards the eye
            vec2 radius = rough * t / ( t + dist ) * px * vec2( 1.0, min( 1.0 / nv, 3.5 ) );
            float turn = hash( gl_FragCoord.xy + uFrame * 17.31 ) * 6.2832;
            refl = vec3( 0.0 );
            for ( int i = 0; i < 9; i ++ ) {
              float r = sqrt( ( float( i ) + 0.5 ) / 9.0 ), a = float( i ) * 2.39996 + turn;
              refl += min( texture2D( tDiffuse, clamp( uv + vec2( cos( a ), sin( a ) ) * r * radius, 0.002, 0.998 ) ).rgb, vec3( 3.0 ) );
            }
            refl /= 9.0;
          } else {
            vec3 R = normalize( vec3( -V.x + tilt.x * 2.0, V.y, -V.z + tilt.y * 2.0 ) );
            vec3 far = max( ( uMin - vWp ) / R, ( uMax - vWp ) / R );
            float t = min( min( far.x, far.y ), far.z );
            vec3 dir = vWp + R * t - uEye;
            float texel = 1.5708 / ${FACE.toFixed(1)};
            refl = min( textureLod( tRoom, dir, log2( max( 2.0 * rough * t / length( dir ) / texel, 1.0 ) ) + 0.6 ).rgb, vec3( 3.0 ) ) * uReady;
          }

          float F = 0.04 + max( 0.96 - uRough * 1.4, 0.0 ) * pow( 1.0 - nv, 5.0 );
          gl_FragColor = vec4( refl * F * uStrength * face, 1.0 );
        }`,
    },
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(o.position[0], o.height, o.position[1]);
  Object.assign(reflector.userData, { skipGTAO: true, skipReflector: true, skipLakeReflector: true, isFloorReflector: true });
  reflector.getRenderTarget().depthTexture = depth;

  const mat = reflector.material as THREE.ShaderMaterial;
  Object.assign(mat, {
    transparent: true, depthWrite: false, // no polygon offset: it would lift the shine onto the rugs
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  // Reflector copies its uniforms, which would tear these from their targets
  Object.assign(mat.uniforms, { tDepth: { value: depth }, tRoom: { value: target.texture }, uReady: ready });
  const u = mat.uniforms;
  const draw = reflector.onBeforeRender;
  reflector.onBeforeRender = function (renderer, scene, camera, ...rest) {
    draw.call(this, renderer, scene, camera, ...rest);
    const cam = reflector.getReflectionCamera(camera as THREE.PerspectiveCamera) as THREE.PerspectiveCamera;
    u.uUnproject.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    u.uLens.value = camera.projectionMatrix.elements[5] / 2;
    u.uAspect.value = camera.projectionMatrix.elements[5] / camera.projectionMatrix.elements[0];
  };
  // Furniture stands on this floor and has to stand in it upside down as well
  const mirror = registerMirror(reflector, { interval: 2, keep: (x) => Boolean(x.userData.inFloorMirror) });
  const probe: Probe = {
    mesh: reflector, room, eye: new THREE.Vector3(...o.room.eye), target, cube: null, wanted: false, face: 0, due: [...RETAKE], clock: 0, ready,
  };
  probes.add(probe);
  let shared = false;

  return {
    mesh: reflector,
    update: () => { u.uFrame.value = (u.uFrame.value + 1) % 64; },
    forceNextRender: mirror.refresh,
    setSource: (wanted, size, interval) => {
      const planar = wanted && o.live !== false;
      u.uPlanar.value = planar ? 1 : 0;
      mirror.setEnabled(planar);
      mirror.setInterval(interval);
      probe.wanted = !planar || shared;
      const rt = reflector.getRenderTarget();
      if (rt.width !== size) rt.setSize(size, size);
    },
    sharePicture: () => { shared = probe.wanted = true; return { texture: target.texture, ready, room, eye: probe.eye }; },
    dispose: () => {
      mirror.dispose();
      probes.delete(probe);
      target.dispose();
      depth.dispose();
      o.geometry.dispose();
      reflector.dispose();
    },
  };
}
