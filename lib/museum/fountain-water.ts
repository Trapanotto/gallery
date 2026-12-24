import * as THREE from 'three';
import { OUTDOOR_GLSL, type OutdoorUniforms } from './outdoor-shading.ts';
import { textures } from './texture-stream.ts';

/**
 * Clear water in a shallow stone basin: rings spreading from the ten jets, the pale stone
 * floor seen through them, and the real sky, the museum front and its dome mirrored on top.
 * The building is three planes and a sphere worked out in the shader, so there is no
 * second render of the square.
 */
export function createFountainWater(outdoor: OutdoorUniforms, stone: THREE.Texture) {
  const flow = { value: 1 };
  const waves = textures.get('/landscape/waves.webp', { flipY: false, priority: 1, fill: [128, 128, 128] });
  const water = new THREE.ShaderMaterial({
    uniforms: { ...outdoor, tWaves: { value: waves }, tStone: { value: stone }, uFlow: flow },
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        vec4 wp = modelMatrix * vec4( position, 1.0 );
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      ${OUTDOOR_GLSL}
      uniform sampler2D tWaves, tStone;
      uniform float uFlow;
      varying vec3 vWp;
      varying vec2 vPos;

      // What the mirrored ray meets: sky, the stone front with its door, the wings, the dome
      vec3 around( vec3 o, vec3 d ) {
        vec3 sky = skyColor( normalize( d + vec3( 0.0, 0.02, 0.0 ) ), 0.0 );
        vec3 stoneLit = vec3( 0.52, 0.47, 0.38 ) * ( uSky * 0.9 + uSun * max( uSunDir.z, 0.0 ) ) + uStars * vec3( 0.16, 0.105, 0.055 );
        if ( d.z < -0.02 ) {
          vec3 p = o + d * ( ( 25.6 - o.z ) / d.z );
          float y = p.y;
          if ( abs( p.x ) < 9.2 && y < 6.9 ) {
            vec3 c = stoneLit * ( 0.92 + 0.08 * step( 0.05, fract( p.y / 1.1 ) ) );
            if ( abs( p.x ) < 2.4 && y < 4.2 ) c = vec3( 0.16, 0.12, 0.08 ) * ( uSky + 0.35 ) + uStars * vec3( 0.75, 0.50, 0.24 );
            return c * ( 1.0 - 0.35 * step( 6.5, y ) );
          }
          p = o + d * ( ( 14.3 - o.z ) / d.z );
          if ( abs( p.x ) < 54.5 && p.y < 11.9 ) return stoneLit * 0.94;
          vec3 c = o - vec3( 0.0, 1.8, 0.0 );
          float b = dot( c, d ), q = b * b - dot( c, c ) + 17.2 * 17.2;
          if ( q > 0.0 ) return mix( vec3( 0.13, 0.12, 0.10 ) * ( uSky + uSun * 0.35 ), sky, 0.18 );
        } else {
          float hill = 0.16 + 0.05 * texture2D( tNoise, vec2( atan( d.x, d.z ) * 0.7, 0.3 ) ).r;
          return mix( aerial( skyAmbient( vec3( 0.0, 0.3, -0.95 ) ) * vec3( 0.10, 0.14, 0.08 ), o + d * 90.0 ), sky, smoothstep( hill, hill + 0.03, d.y ) );
        }
        return sky;
      }

      void main() {
        bool bowl = vWp.y > 0.2;
        float r = length( vPos ), rim = bowl ? 1.07 : 2.9;
        vec3 V = normalize( cameraPosition - vWp );
        float far = smoothstep( 6.0, 30.0, distance( cameraPosition, vWp ) );

        vec2 s = ( texture2D( tWaves, vPos / 2.1 + uTime * vec2( 0.05, 0.031 ) ).rg - 0.5 ) * 0.11;
        s += ( texture2D( tWaves, vPos.yx / 0.9 - uTime * vec2( 0.06, -0.045 ) ).rg - 0.5 ) * 0.08;
        float foam = 0.0;
        float grain = texture2D( tNoise, vPos * 0.9 + uTime * vec2( 0.09, -0.07 ) ).r;
        for ( int i = 0; i < 10; i ++ ) {
          float a = float( i ) * 0.6283185;
          vec2 q = vPos - vec2( cos( a ), sin( a ) ) * ( bowl ? 0.78 : 1.38 );
          float d = length( q ) + 1e-4;
          // Each jet drums at its own pace; rings from neighbours cross
          float ring = cos( d * 26.0 - uTime * ( 8.0 + 0.7 * sin( float( i ) * 2.4 ) ) + float( i ) * 1.9 );
          s += q / d * ring * 0.24 * exp( -d * 2.1 ) * smoothstep( 0.0, 0.1, d ) * uFlow;
          foam = max( foam, smoothstep( 0.24, 0.02, d + ( grain - 0.5 ) * 0.34 ) );
        }
        s *= mix( 1.0, 0.45, far );
        vec3 n = normalize( vec3( -s.x, 1.0, s.y ) );

        float nv = max( dot( n, V ), 0.02 );
        float F = 0.02 + 0.98 * pow( 1.0 - nv, 5.0 ) / ( 1.0 + 2.5 * length( s ) );
        vec3 R = reflect( -V, n ); R.y = abs( R.y );
        vec3 refl = around( vWp, R );

        // Down through the surface to the stone floor, and back
        vec3 T = refract( -V, n, 0.75 );
        float depth = bowl ? 0.12 : 0.34;
        vec2 bed = vPos + vec2( T.x, -T.z ) / max( -T.y, 0.2 ) * depth;
        float br = length( bed );
        float vis = dot( texture2D( tLight, terrainUv( vWp.xz ) ).rgb, uMood );
        vec3 light = uSun * vis * max( uSunDir.y, 0.0 ) + uSky;
        vec3 floorCol = bowl ? vec3( 0.07, 0.065, 0.06 ) : texture2D( tStone, bed * 0.42 ).rgb * vec3( 0.36, 0.35, 0.30 );
        if ( ! bowl ) {
          float arc = abs( fract( br / 0.62 ) - 0.5 ) * 0.62, row = floor( br / 0.62 );
          float along = abs( fract( atan( bed.y, bed.x ) / 6.2832 * ( 8.0 + row * 7.0 ) + row * 0.37 ) - 0.5 ) * 6.2832 * br / ( 8.0 + row * 7.0 );
          floorCol *= 1.0 - 0.42 * ( 1.0 - far ) * smoothstep( 0.022, 0.006, min( 0.31 - arc, along ) );
        }
        float net = texture2D( tWaves, bed / 0.8 + s * 0.5 + uTime * 0.03 ).b * texture2D( tWaves, bed.yx / 0.62 - uTime * 0.026 ).b * 3.1;
        floorCol *= 0.85 + 0.45 * min( pow( net, 3.0 ), 1.8 ) * vis;
        floorCol *= smoothstep( rim + 0.25, rim - 0.5, br ) * 0.55 + 0.45; // the wall shades the edge
        vec3 trans = exp( -vec3( 0.95, 0.40, 0.46 ) * depth * ( 1.0 + 1.0 / max( -T.y, 0.3 ) ) * 0.9 );
        vec3 col = ( floorCol * trans + vec3( 0.010, 0.040, 0.044 ) * ( 1.0 - trans ) ) * light;

        col = mix( col, refl, clamp( F, 0.0, 1.0 ) );
        foam *= ( 0.45 + 0.55 * grain ) * uFlow;
        col = mix( col, vec3( 0.80, 0.86, 0.88 ) * light * 0.8, foam * 0.8 );
        vec3 H = normalize( uSunDir + V );
        col += uSun * vis * pow( max( dot( n, H ), 0.0 ), 900.0 ) * 3.0;
        gl_FragColor = vec4( col, 1.0 );
      }`,
  });

  // Falling water is a lens, not a white ribbon: bright at the edges, clear in the middle
  const jets = new THREE.ShaderMaterial({
    uniforms: { ...outdoor, uFlow: flow },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vWp, vN;
      varying vec2 vUv;
      void main() {
        vUv = uv; vN = normalize( mat3( modelMatrix ) * normal );
        vec4 wp = modelMatrix * vec4( position, 1.0 );
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      ${OUTDOOR_GLSL}
      varying vec3 vWp, vN;
      varying vec2 vUv;
      void main() {
        vec3 V = normalize( cameraPosition - vWp ), n = normalize( vN );
        float beads = texture2D( tNoise, vec2( vUv.x * 0.3 + vWp.x, vUv.y * 0.55 - uTime * 0.85 ) ).r;
        n = normalize( n + ( beads - 0.5 ) * 0.9 );
        float edge = pow( 1.0 - abs( dot( n, V ) ), 1.6 );
        vec3 R = reflect( -V, n );
        vec3 col = mix( uSky * 0.55, skyColor( normalize( vec3( R.x, abs( R.y ) + 0.05, R.z ) ), 0.0 ), 0.35 + 0.65 * edge );
        col += uSun * pow( max( dot( n, normalize( uSunDir + V ) ), 0.0 ), 60.0 ) * 1.6;
        // Towards the end the stream breaks up into drops
        float torn = smoothstep( 0.55, 1.0, vUv.y ) * smoothstep( 0.62, 0.36, beads );
        gl_FragColor = vec4( col, ( 0.20 + 0.62 * edge ) * ( 1.0 - 0.75 * torn ) );
      }`,
  });
  return { water, jets, setFlow: (v: number) => { flow.value = v; }, dispose: () => { water.dispose(); jets.dispose(); } };
}
