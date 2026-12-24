import * as THREE from 'three';

/**
 * The drawing of a real ceiling laid over the plain one: joints between the boards, a shadow
 * gap along the edge, linear air outlets, access panels, loudspeaker and sprinkler discs.
 * One flat sheet that only darkens; the lines are as wide as a pixel allows, so they never crawl.
 */
export function createCeilingDetail(o: { shape: THREE.BufferGeometry; height: number; position: [number, number]; half: [number, number]; hole?: [number, number, number, number]; board?: [number, number]; ink?: number }): THREE.Mesh {
  const hole = o.hole ?? [0, 0, -1, -1];
  const mat = new THREE.ShaderMaterial({
    name: 'CeilingDetail',
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.MultiplyBlending, premultipliedAlpha: true,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: {
      uHalf: { value: new THREE.Vector2(...o.half) }, uHole: { value: new THREE.Vector4(...hole) },
      uBoard: { value: new THREE.Vector2(...(o.board ?? [2.4, 1.2])) }, uInk: { value: o.ink ?? 0.4 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = vec2( position.x, -position.y ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uHalf, uBoard;
      uniform vec4 uHole;
      uniform float uInk;
      varying vec2 vP;
      float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      // Coverage of a band |d| < w, never thinner than a pixel but fading instead
      float band( float d, float w, float px ) { return clamp( ( w - abs( d ) ) / px + 0.5, 0.0, 1.0 ) * min( 1.0, 2.0 * w / px ); }
      float boxEdge( vec2 p, vec2 b ) { vec2 q = abs( p ) - b; return length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ); }
      void main() {
        vec2 w = max( fwidth( vP ), 1e-4 );
        float px = max( w.x, w.y ), dark = 0.0, tone = 1.0;

        vec2 q = vP / uBoard; float row = floor( q.y );
        q.x += mod( row, 2.0 ) * 0.5;
        vec2 id = floor( q ), e = ( fract( q ) - 0.5 );
        tone -= 0.028 * hash( id ) * smoothstep( 0.5, 0.05, px );
        dark = max( dark, uInk * band( ( 0.5 - abs( e.x ) ) * uBoard.x, 0.0035, w.x ) );
        dark = max( dark, uInk * band( ( 0.5 - abs( e.y ) ) * uBoard.y, 0.0035, w.y ) );

        // Along walls and round the opening the board stops short
        float wall = min( uHalf.x - abs( vP.x ), uHalf.y - abs( vP.y ) );
        float rim = uHole.z > 0.0 ? boxEdge( vP - uHole.xy, uHole.zw ) : 99.0;
        float edge = min( wall, rim );
        dark = max( dark, 0.8 * band( edge - 0.03, 0.022, px ) );
        tone *= 1.0 - 0.16 * exp( -max( wall, 0.0 ) * 1.7 );

        // Air outlets: twin slots, a metre off the wall and around the opening
        float at = min( abs( wall - 1.0 ), abs( rim - 0.8 ) );
        float along = abs( wall - 1.0 ) < abs( rim - 0.8 )
          ? ( uHalf.x - abs( vP.x ) < uHalf.y - abs( vP.y ) ? vP.y : vP.x )
          : ( abs( vP.x - uHole.x ) - uHole.z > abs( vP.y - uHole.y ) - uHole.w ? vP.y : vP.x );
        float bay = abs( fract( along / 3.6 ) - 0.5 ) * 3.6;
        float slot = max( band( at - 0.022, 0.011, px ), band( at + 0.022, 0.011, px ) ) * step( bay, 1.1 );
        dark = max( dark, 0.86 * slot );

        // Now and then an access panel, a loudspeaker, a sprinkler
        vec2 cell = floor( vP / 4.8 ), c = vP - ( cell + 0.5 ) * 4.8;
        float pick = hash( cell + 11.0 );
        if ( edge > 1.4 ) {
          if ( pick < 0.3 ) dark = max( dark, 0.62 * band( boxEdge( c - vec2( 0.6, 0.3 ), vec2( 0.3 ) ), 0.004, px ) );
          else if ( pick < 0.75 ) {
            float r = length( c - vec2( 0.6, 0.0 ) );
            float mesh = 0.35 + 0.2 * step( 0.5, fract( r * 90.0 ) ) * smoothstep( 0.01, 0.003, px );
            dark = max( dark, max( mesh * smoothstep( 0.085 + px, 0.085, r ), 0.6 * band( r - 0.09, 0.004, px ) ) );
          }
          float s = length( c + vec2( 1.2, 0.6 ) );
          dark = max( dark, 0.75 * smoothstep( 0.028 + px, 0.028, s ) * min( 1.0, 0.05 / px ) );
        }
        gl_FragColor = vec4( vec3( tone * ( 1.0 - dark ) ), 1.0 );
      }`,
  });
  const mesh = new THREE.Mesh(o.shape, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(o.position[0], o.height, o.position[1]);
  Object.assign(mesh.userData, { skipGTAO: true, skipReflector: true, skipLakeReflector: true, sorted: true });
  return mesh;
}
