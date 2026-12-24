import * as THREE from 'three';
import type { RoomPicture } from './room-picture.ts';

/**
 * What window glass gives back: hardly anything seen straight on, a mirror at a flat angle.
 * A thin skin just in front of the pane shows the picture of the surroundings that was
 * taken once for this side of the glass, and dims what lies behind by the same share.
 * Each pane sits a hair out of plane, so reflections break from one pane to the next.
 */
export function createGlassSheen(o: { panes: THREE.BufferGeometry; probe: RoomPicture; pane: [number, number]; strength?: number }): THREE.Mesh {
  const { probe } = o;
  const mat = new THREE.ShaderMaterial({
    name: 'GlassSheen',
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      varying vec3 vWp, vN;
      void main() {
        vec4 wp = modelMatrix * vec4( position, 1.0 );
        vWp = wp.xyz; vN = normalize( mat3( modelMatrix ) * normal );
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform samplerCube tRoom;
      uniform float uReady, uStrength;
      uniform vec2 uPane;
      uniform vec3 uMin, uMax, uEye;
      varying vec3 vWp, vN;
      float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      void main() {
        vec3 V = normalize( cameraPosition - vWp ), n = normalize( vN );
        vec3 side = vec3( n.z, 0.0, -n.x );
        vec2 q = vec2( dot( vWp, side ), vWp.y ) / uPane, id = floor( q ), e = fract( q ) - 0.5;
        // Tempered glass is never quite flat: a slight bow within the pane
        vec2 tilt = ( vec2( hash( id + 1.7 ), hash( id + 5.3 ) ) - 0.5 ) * 0.012 + e * e * e * 0.03;
        n = normalize( n + side * tilt.x + vec3( 0.0, tilt.y, 0.0 ) );
        float nv = max( dot( n, V ), 0.0 );
        float f = 0.04 + 0.96 * pow( 1.0 - nv, 5.0 );
        f = 2.0 * f / ( 1.0 + f ) * uStrength; // front and back face
        vec3 R = reflect( -V, n );
        vec3 far = max( ( uMin - vWp ) / R, ( uMax - vWp ) / R );
        vec3 dir = vWp + R * min( min( far.x, far.y ), far.z ) - uEye;
        vec3 col = min( textureLod( tRoom, dir, 0.3 ).rgb, vec3( 4.0 ) ) * vec3( 0.95, 1.0, 0.98 );
        gl_FragColor = vec4( col * f, f ) * uReady;
      }`,
  });
  // Assigned afterwards: these are shared with the picture they come from
  mat.uniforms = {
    tRoom: { value: probe.texture }, uReady: probe.ready, uStrength: { value: o.strength ?? 1 }, uPane: { value: new THREE.Vector2(...o.pane) },
    uMin: { value: probe.room.min }, uMax: { value: probe.room.max }, uEye: { value: probe.eye },
  };
  const mesh = new THREE.Mesh(o.panes, mat);
  Object.assign(mesh.userData, { skipGTAO: true, skipReflector: true, skipLakeReflector: true, sorted: true });
  return mesh;
}
