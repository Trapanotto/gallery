import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { FURNITURE, registerMirror } from './mirrors.ts';
import { createRoomPicture, ROOM_PICTURE_GLSL, type RoomPicture } from './room-picture.ts';
import type { AnimatedWaterSurface } from './water.ts';

/**
 * Light mirrored by a stone floor, added on top of the floor itself: the room from its picture
 * (room-picture.ts), and on stronger devices the furniture standing on the floor drawn live, so
 * the blur grows with the height of what is mirrored: chair legs sharp, ceiling soft.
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
  /** Pixels along one side of the picture's six faces. */
  face?: number;
  /** False: furniture is never drawn live. */
  live?: boolean;
  room: { min: [number, number, number]; max: [number, number, number]; eye: [number, number, number] };
}

export interface PolishedFloor extends AnimatedWaterSurface {
  setSource: (live: boolean, size: number, interval: number, pictureFace?: number) => void;
  /** The picture of the room, for other things in it that mirror. */
  picture: RoomPicture;
}

export function createPolishedFloor(o: PolishedFloorOptions): PolishedFloor {
  const initRt = o.live === false ? 16 : 64;
  const depth = new THREE.DepthTexture(initRt, initRt, THREE.UnsignedIntType);
  const face = o.face ?? 256;
  const room = new THREE.Box3(new THREE.Vector3(...o.room.min), new THREE.Vector3(...o.room.max));
  const picture = createRoomPicture({ room, eye: new THREE.Vector3(...o.room.eye), face, bakedFurniture: o.live === false });
  const reflector = new Reflector(o.geometry, {
    clipBias: 0.002,
    textureWidth: initRt,
    textureHeight: initRt,
    multisample: 0,
    shader: {
      name: 'PolishedFloor',
      uniforms: {
        color: { value: new THREE.Color() }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() },
        uLive: { value: 1 },
        uUnproject: { value: new THREE.Matrix4() }, uLens: { value: 1 }, uAspect: { value: 1 }, uFrame: { value: 0 },
        uRough: { value: o.roughness }, uStrength: { value: o.strength }, uPixelAngle: { value: Math.PI / 2 / face },
        uSlab: { value: new THREE.Vector2(...(o.slab ?? [0, 0])) },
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
        ${ROOM_PICTURE_GLSL}
        uniform mat4 uUnproject;
        uniform float uLive, uLens, uAspect, uFrame, uRough, uStrength, uPixelAngle;
        uniform vec2 uSlab;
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

          vec3 R = normalize( vec3( -V.x + tilt.x * 2.0, V.y, -V.z + tilt.y * 2.0 ) );
          float turn = hash( gl_FragCoord.xy + uFrame * 17.31 ), t;
          t = roomEnd( vWp, R );
          vec3 dir = vWp + R * t - uEye;
          vec3 refl = min( textureLod( tRoom, dir, log2( max( 2.0 * rough * t / length( dir ) / uPixelAngle, 1.0 ) ) + 0.4 ).rgb, vec3( 3.0 ) ) * uReady;

          if ( uLive > 0.5 ) {
            vec2 uv = vUvReflect.xy / vUvReflect.w, px = vec2( uLens / uAspect, uLens );
            float near = travel( uv );
            vec2 lean = near / ( near + dist ) * px;
            uv += tilt * lean * 2.0;
            // The blur must not end where the depth jumps: look around first
            vec2 wide = rough * 3.0 / ( 3.0 + dist ) * px;
            near = min( min( near, travel( uv + wide * vec2( 0.8, 0.5 ) ) ), min( travel( uv - wide * vec2( 0.8, -0.5 ) ), travel( uv - wide * vec2( 0.0, 1.2 ) ) ) );
            if ( near < 39.0 ) {
              // Seen at a low angle the scatter is drawn out towards the eye
              vec2 radius = rough * near / ( near + dist ) * px * vec2( 1.0, min( 1.0 / nv, 3.5 ) );
              vec4 stood = vec4( 0.0 );
              for ( int i = 0; i < 8; i ++ ) {
                float r = sqrt( ( float( i ) + 0.5 ) / 8.0 ), a = float( i ) * 2.39996 + turn * 6.2832;
                stood += min( texture2D( tDiffuse, clamp( uv + vec2( cos( a ), sin( a ) ) * r * radius, 0.002, 0.998 ) ), vec4( 3.0, 3.0, 3.0, 1.0 ) );
              }
              refl = refl * ( 1.0 - stood.a / 8.0 ) + stood.rgb / 8.0;
            }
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
  Object.assign(mat.uniforms, { tDepth: { value: depth } }, picture.uniforms);
  const u = mat.uniforms;
  const draw = reflector.onBeforeRender;
  reflector.onBeforeRender = function (renderer, scene, camera, ...rest) {
    draw.call(this, renderer, scene, camera, ...rest);
    const cam = reflector.getReflectionCamera(camera as THREE.PerspectiveCamera) as THREE.PerspectiveCamera;
    u.uUnproject.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    u.uLens.value = camera.projectionMatrix.elements[5] / 2;
    u.uAspect.value = camera.projectionMatrix.elements[5] / camera.projectionMatrix.elements[0];
  };
  const mirror = registerMirror(reflector, { layer: FURNITURE });
  picture.attach(reflector);

  return {
    mesh: reflector,
    update: () => { u.uFrame.value = (u.uFrame.value + 1) % 64; },
    forceNextRender: mirror.refresh,
    picture,
    setSource: (wanted, size, interval, pictureFace) => {
      const live = wanted && o.live !== false;
      u.uLive.value = live ? 1 : 0;
      if (pictureFace !== undefined) {
        u.uPixelAngle.value = Math.PI / 2 / pictureFace;
        picture.setSize(pictureFace);
      }
      mirror.setEnabled(live);
      mirror.setInterval(interval);
      const rt = reflector.getRenderTarget(), n = live ? size : 16;
      if (rt.width !== n) rt.setSize(n, n);
    },
    dispose: () => {
      mirror.dispose();
      picture.dispose();
      depth.dispose();
      o.geometry.dispose();
      reflector.dispose();
    },
  };
}
