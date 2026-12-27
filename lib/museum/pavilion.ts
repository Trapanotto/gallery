import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assetUrl } from '../assets.ts';
import type { ArtItem } from './artworks.ts';
import { OUTDOOR_GLSL, outdoorMaterial, type OutdoorUniforms } from './outdoor-shading.ts';
import { bakedBoxes } from './baked-boxes.ts';
import charts from './pavilion-charts.json';
import { BRUSHES, GUEST_BOOK, ISLAND, MAT, PICTURE, SLOPE, SLOT, WINDOW, islandHeight, roofAt } from './pavilion-spec.ts';
import type { GuestEntry } from './guest-book.ts';
import { textures } from './texture-stream.ts';

const { size: SIZE, high: HIGH, ground: GROUND, groundM: GROUND_M } = charts;
const f = (n: number) => n.toFixed(4);

/** Light worked out beforehand by tools/bake/pavilion.mjs, tinted by the hour. */
const BAKED_GLSL = /* glsl */ `
uniform sampler2D tBake;
uniform vec3 uLamp;
struct Baked { vec3 sun; vec3 soft; float open; };
Baked baked( vec2 texel ) {
  vec2 uv = ( texel + 0.5 ) / vec2( ${f(SIZE)}, ${f(HIGH * 3)} );
  vec3 a = texture2D( tBake, uv ).rgb, b = texture2D( tBake, uv + vec2( 0.0, 1.0 / 3.0 ) ).rgb, c = texture2D( tBake, uv + vec2( 0.0, 2.0 / 3.0 ) ).rgb;
  Baked o;
  o.sun = uSun * dot( a * a, uMood );
  o.soft = uSun * dot( b * b, uMood ) * 0.5 + uSky * c.r * c.r * 1.15 + uLamp * c.g * c.g * 2.0;
  o.open = c.b * c.b;
  // The eye gets used to a dim corner: deep shade is lifted, bright walls stay as they are
  float lum = dot( o.soft + o.sun, vec3( 0.3, 0.6, 0.1 ) ), key = dot( uSky, vec3( 0.3, 0.6, 0.1 ) );
  o.soft *= 1.0 + 1.3 * ( 1.0 - o.open ) * exp( -lum / max( key * 0.16, 1e-4 ) );
  return o;
}`;

/**
 * The pavilion on its island: one picture of the collection, a different one every day, in a
 * room lit by the sky. Needs no lamp and no shadow map of the museum: its light is baked.
 */
export function createPavilion(outdoor: OutdoorUniforms, compact: boolean) {
  const group = new THREE.Group();
  group.position.set(ISLAND.x, ISLAND.floorY, ISLAND.z);
  group.rotation.y = ISLAND.turn;
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T): T => { disposables.push(o); return o; };

  const bake = track(textures.get('/landscape/pavilion.webp', { flipY: false, wrap: false, anisotropy: 1, priority: 2, fill: [90, 90, 90] }));
  bake.generateMipmaps = false;
  bake.minFilter = THREE.LinearFilter;
  const shared = {
    tBake: { value: bake }, uLamp: { value: new THREE.Vector3() },
    tPicture: { value: null as THREE.Texture | null }, tPaper: { value: null as THREE.Texture | null }, uPicture: { value: new THREE.Vector3(1, 1, 0) },
    uFrame: { value: new THREE.Vector2(Math.sin(ISLAND.turn), Math.cos(ISLAND.turn)) },
  };

  // ── The building: the same faces, in the same order, as in the bake ─────────────────────────
  const geo = track(bakedBoxes(BRUSHES, charts.charts));

  const houseMat = track(outdoorMaterial(outdoor, shared, {
    vertexShader: /* glsl */ `
      attribute vec2 aTexel; attribute float aKind;
      varying vec3 vLp, vLn, vWp, vWn; varying vec2 vTexel, vUv; varying float vKind;
      void main() {
        vLp = position; vLn = normal; vTexel = aTexel; vUv = uv; vKind = aKind;
        vec4 wp = modelMatrix * vec4( position, 1.0 );
        vWp = wp.xyz; vWn = mat3( modelMatrix ) * normal;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      ${OUTDOOR_GLSL}
      ${BAKED_GLSL}
      uniform sampler2D tPicture, tPaper;
      uniform vec3 uPicture;
      uniform vec2 uFrame;
      varying vec3 vLp, vLn, vWp, vWn; varying vec2 vTexel, vUv; varying float vKind;
      float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      // Boards of width w running along q.y; returns grain, a groove and the lean of each board
      vec4 boards( vec2 q, float w, float px, float seed ) {
        float id = floor( q.x / w ), e = ( fract( q.x / w ) - 0.5 ) * w, r = hash( vec2( id, seed ) );
        float cutAt = 2.4 + r * 1.3, piece = floor( ( q.y + r * 7.0 ) / cutAt );
        float r2 = hash( vec2( id + 31.0, piece ) );
        float edge = w * 0.5 - abs( e );
        float groove = 1.0 - clamp( edge / max( 0.004, px * 0.8 ), 0.0, 1.0 ) * min( 1.0, w / ( px * 3.0 ) );
        vec2 g = vec2( e * 3.1 + r * 5.0 + r2, q.y * 0.16 + r * 3.0 );
        float grain = texture2D( tNoise, g + vec2( texture2D( tNoise, g * 0.35 ).g * 0.12, 0.0 ) ).r;
        return vec4( grain, groove, r2, e / w );
      }
      void main() {
        int kind = int( vKind + 0.05 );
        vec3 n = normalize( vLn ), an = abs( n );
        float dist = distance( cameraPosition, vWp ), px = dist * 0.0011;
        vec2 wall = an.x > 0.5 && an.y < 0.3 ? vec2( vLp.z, vLp.y ) : an.z > 0.5 ? vec2( vLp.x, vLp.y ) : vec2( vLp.x, vLp.z );
        float cloudy = texture2D( tNoise, wall * 0.21 + 0.3 ).r, fine = texture2D( tNoise, wall * 1.9 ).g;
        vec3 albedo; float gloss = 0.0, rough = 0.5; vec2 lean = vec2( 0.0 ); vec3 glow = vec3( 0.0 );
        Baked L = baked( vTexel );

        if ( kind == ${MAT.stone} ) {
          albedo = mix( vec3( 0.26, 0.25, 0.235 ), vec3( 0.42, 0.40, 0.365 ), cloudy * 0.7 + fine * 0.3 );
          albedo *= 0.92 + 0.16 * texture2D( tNoise, wall * 3.1 ).b;
          if ( vLp.z < 5.0 && an.y > 0.5 ) { vec2 j = abs( fract( vec2( vLp.x / 1.42, vLp.z / 0.94 + 0.2 ) ) - 0.5 ) * vec2( 1.42, 0.94 ); albedo *= 1.0 - 0.5 * smoothstep( 0.012 + px, 0.004, min( 0.71 - j.x, 0.47 - j.y ) ); }
          float wet = 1.0 - smoothstep( -1.50, -1.30, vWp.y + ( fine - 0.5 ) * 0.12 );
          albedo = mix( albedo, albedo * vec3( 0.30, 0.34, 0.26 ), wet ); // algae at the waterline
          albedo = mix( albedo, vec3( 0.075, 0.09, 0.035 ), 0.4 * smoothstep( 0.56, 0.9, texture2D( tNoise, wall * 0.17 + 0.7 ).b * 0.7 + fine * 0.3 ) * step( vLp.y, -0.02 ) );
        } else if ( kind == ${MAT.larch} || kind == ${MAT.lining} || kind == ${MAT.oak} ) {
          bool flatDown = an.y > 0.4, beam = kind == ${MAT.oak} && vLp.y > 0.02;
          float grainOn = vKind - floor( vKind );
          float w = kind == ${MAT.larch} ? 0.13 : kind == ${MAT.lining} ? 0.115 : 0.19;
          vec2 q = beam ? ( grainOn < 0.1 ? vec2( vLp.y + vLp.z, vLp.x ) : grainOn < 0.2 ? vec2( vLp.x + vLp.z, vLp.y ) : vec2( vLp.x + vLp.y, vLp.z ) ) : flatDown ? vec2( vLp.x * ( kind == ${MAT.lining} ? 1.28 : 1.0 ), vLp.z ) : vec2( wall.x, wall.y + 9.0 );
          if ( beam ) w = 7.3; // one piece, no joints
          vec4 b = boards( q, w, px, floor( vKind ) );
          if ( beam ) { b.x = texture2D( tNoise, vec2( q.x * 2.3 + texture2D( tNoise, q * vec2( 0.4, 0.09 ) ).g * 0.2, q.y * 0.13 ) ).r; b.yw = vec2( 0.0 ); b.z = 0.45; }
          if ( kind == ${MAT.larch} ) {
            vec3 fresh = mix( vec3( 0.20, 0.105, 0.050 ), vec3( 0.36, 0.215, 0.115 ), b.x );
            vec3 grey = mix( vec3( 0.135, 0.130, 0.122 ), vec3( 0.27, 0.262, 0.25 ), b.x );
            // Weather bites where rain reaches: low down and away from the eaves
            albedo = mix( fresh, grey, clamp( 0.30 + 0.45 * L.open + 0.25 * ( b.z - 0.5 ) + 0.25 * ( cloudy - 0.5 ) - 0.12 * vLp.y, 0.0, 0.92 ) );
          } else if ( kind == ${MAT.lining} ) albedo = mix( vec3( 0.30, 0.19, 0.105 ), vec3( 0.50, 0.35, 0.215 ), b.x );
          else { albedo = mix( vec3( 0.155, 0.095, 0.050 ), vec3( 0.33, 0.215, 0.125 ), b.x ); gloss = vLp.y < 0.02 ? 0.7 : 0.45; rough = 0.32; }
          albedo *= ( 0.80 + 0.40 * b.z ) * ( 1.0 - 0.82 * b.y );
          lean.x = ( smoothstep( 0.42, 0.5, b.w ) - smoothstep( 0.42, 0.5, -b.w ) ) * 0.35 * ( 1.0 - smoothstep( 4.0, 14.0, dist ) );
        } else if ( kind == ${MAT.plaster} ) {
          albedo = vec3( 0.72, 0.69, 0.63 ) * ( 0.95 + 0.05 * cloudy + 0.03 * fine );
          vec2 trowel = texture2D( tNoise, wall * 0.9 + 0.5 ).rg - 0.5;
          lean = trowel * 0.045 + ( texture2D( tNoise, wall * 5.0 ).rg - 0.5 ) * 0.05 * ( 1.0 - smoothstep( 2.0, 8.0, dist ) );
          albedo *= mix( 1.0, 0.86, smoothstep( 0.35, 0.0, vLp.y ) ); // shoes and brooms
        } else if ( kind == ${MAT.shingle} ) {
          float down = ( 5.24 - vLp.y ) * 1.62; vec2 q = vec2( vLp.z, down );
          if ( an.y > 0.5 ) {
            float row = floor( q.y / 0.17 ), e = fract( q.y / 0.17 ), wd = 0.13;
            float x = q.x / wd + hash( vec2( row, 3.0 ) ) * 7.0; float id = floor( x ), ex = fract( x );
            float r = hash( vec2( id, row ) ), lip = 0.86 + 0.12 * r;
            float gap = smoothstep( 0.05 + px / wd, 0.02, min( ex, 1.0 - ex ) );
            float g = texture2D( tNoise, vec2( x * 0.21, q.y * 0.25 + r ) ).r;
            albedo = mix( vec3( 0.10, 0.093, 0.085 ), vec3( 0.245, 0.23, 0.212 ), g * 0.65 + r * 0.35 );
            albedo *= mix( 1.0, 0.35, max( gap, smoothstep( lip, lip + 0.06, e ) ) * ( 1.0 - smoothstep( 25.0, 70.0, dist ) * 0.7 ) );
            albedo = mix( albedo, vec3( 0.085, 0.10, 0.035 ), 0.6 * smoothstep( 0.56, 0.78, cloudy + 0.25 * e - 0.05 ) );
          } else albedo = vec3( 0.16, 0.145, 0.125 );
        } else if ( kind == ${MAT.bronze} ) { albedo = vec3( 0.06, 0.045, 0.03 ); gloss = 1.0; rough = 0.3; }
        else if ( kind == ${MAT.lamp} ) { albedo = vec3( 0.75, 0.70, 0.62 ); glow = uLamp * vec3( 3.2 ); }
        else if ( kind == ${MAT.picture} ) {
          if ( an.z > 0.5 ) {
            vec2 uv = ( vUv - 0.5 ) * uPicture.xy + 0.5;
            albedo = mix( vec3( 0.42, 0.39, 0.34 ), texture2D( tPicture, uv ).rgb, uPicture.z );
            vec2 weave = vec2( texture2D( tNoise, vUv * vec2( 21.0, 14.0 ) ).r, texture2D( tNoise, vUv * vec2( 14.0, 21.0 ) + 0.4 ).g ) - 0.5;
            lean = weave * 0.12 * ( 1.0 - smoothstep( 1.0, 5.0, dist ) );
          } else albedo = vec3( 0.5, 0.47, 0.42 );
        } else {
          albedo = vec3( 0.76, 0.73, 0.66 );
          if ( vLp.z < -3.0 && an.z > 0.5 ) albedo = texture2D( tPaper, vec2( vUv.x, 0.5 + vUv.y * 0.5 ) ).rgb;
          else if ( an.y > 0.5 ) albedo = texture2D( tPaper, vec2( 1.0 - vUv.x, 0.5 - vUv.y * 0.5 ) ).rgb;
        }

        vec3 t = an.y > 0.4 ? vec3( 1.0, 0.0, 0.0 ) : vec3( n.z, 0.0, -n.x ), bt = cross( n, t );
        n = normalize( n + t * lean.x + bt * lean.y );
        // World normal: the frame only turns about the vertical
        vec3 N = vec3( n.x * uFrame.y + n.z * uFrame.x, n.y, -n.x * uFrame.x + n.z * uFrame.y );
        float indoors = step( abs( vLp.x ), 3.12 ) * step( -4.1, vLp.z ) * step( vLp.z, 4.78 ) * step( vLp.y, 3.15 );
        float snow = uSnow * step( 0.5, vLn.y ) * smoothstep( 0.45, 0.8, L.open ) * step( float( kind ), 5.5 ) * ( 1.0 - indoors );
        albedo = mix( albedo, vec3( 0.80, 0.83, 0.87 ), snow );

        // A touch of direction in the soft light, or grooves and plaster would look painted on
        vec3 light = L.sun * max( dot( N, uSunDir ), 0.0 ) + L.soft * ( 1.0 + 0.7 * ( lean.x - lean.y ) );
        vec3 col = albedo * light + glow;
        if ( gloss > 0.0 ) {
          vec3 V = normalize( cameraPosition - vWp ), H = normalize( uSunDir + V );
          float F = 0.04 + 0.5 * pow( 1.0 - max( dot( N, V ), 0.0 ), 5.0 );
          col += gloss * F * ( L.soft * 1.6 + L.sun * pow( max( dot( N, H ), 0.0 ), 2.0 / ( rough * rough ) ) * 3.0 );
        }
        gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
      }`,
  }));
  const house = new THREE.Mesh(geo, houseMat);

  // ── The ground: shore, meadow, the worn path ────────────────────────────────────────────────
  const n = compact ? 64 : 110;
  const land = track(new THREE.PlaneGeometry(GROUND_M, GROUND_M, n, n).rotateX(-Math.PI / 2));
  {
    const p = land.attributes.position, idx = land.index!, keep: number[] = [];
    for (let i = 0; i < p.count; i++) p.setY(i, islandHeight(p.getX(i), p.getZ(i)));
    for (let i = 0; i < idx.count; i += 3) if ([0, 1, 2].some((q) => p.getY(idx.getX(i + q)) > -2.6)) keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
    land.setIndex(keep);
    land.computeVertexNormals();
  }
  const landMat = track(outdoorMaterial(outdoor, {
    ...shared,
    tGrass: { value: textures.get('leaf_grass_albedo', { srgb: true, fill: [84, 104, 48] }) },
    tPebbles: { value: textures.get('pebbles_albedo', { srgb: true }) },
  }, {
    vertexShader: 'varying vec3 vLp, vWp, vWn; void main() { vLp = position; vec4 wp = modelMatrix * vec4( position, 1.0 ); vWp = wp.xyz; vWn = mat3( modelMatrix ) * normal; gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: /* glsl */ `
      ${OUTDOOR_GLSL}
      ${BAKED_GLSL}
      uniform sampler2D tGrass, tPebbles;
      varying vec3 vLp, vWp, vWn;
      void main() {
        vec3 a = texture2D( tNoise, vWp.xz * 0.047 + 0.37 ).rgb, b = texture2D( tNoise, vWp.xz * 0.33 ).rgb;
        vec3 blades = texture2D( tGrass, vWp.xz / 1.9 ).rgb;
        vec3 grass = mix( vec3( 0.062, 0.100, 0.024 ), vec3( 0.145, 0.145, 0.048 ), clamp( ( a.r - 0.5 ) * 1.6 + 0.4, 0.0, 1.0 ) ) * mix( 1.0, dot( blades, vec3( 0.34, 0.5, 0.16 ) ) / 0.105, 0.8 );
        grass = mix( grass, dot( grass, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 0.80, 1.0, 1.05 ), uStars * 0.7 );
        vec3 stones = texture2D( tPebbles, vWp.xz / 2.2 ).rgb;
        vec3 gravel = texture2D( tPebbles, vWp.zx / 0.9 ).rgb * vec3( 1.05, 0.98, 0.86 );
        float ragged = ( b.r - 0.5 ) * 0.9;
        float path = smoothstep( 1.75, 1.15, abs( vLp.x - 1.2 ) + ragged ) * step( 4.0, vLp.z );
        path = max( path, smoothstep( 0.55, 0.2, max( abs( vLp.x ) - 3.55, max( -4.5 - vLp.z, vLp.z - 4.9 ) ) + ragged * 0.4 ) );
        float beach = 1.0 - smoothstep( -1.42, -1.14, vWp.y + ( b.g - 0.5 ) * 0.34 );
        vec3 albedo = mix( grass, gravel, path );
        albedo = mix( albedo, stones * mix( 0.36, 1.0, smoothstep( -1.62, -1.42, vWp.y + ( b.b - 0.5 ) * 0.08 ) ), beach );
        albedo = mix( albedo, vec3( 0.80, 0.83, 0.87 ), uSnow * ( 1.0 - beach ) * smoothstep( 0.2, 0.5, b.r + 0.12 ) );
        Baked L = baked( ( vLp.xz / ${f(GROUND_M)} + 0.5 ) * ${f(GROUND)} - 0.5 );
        vec3 N = normalize( vWn + vec3( b.r - 0.5, 0.0, b.g - 0.5 ) * 0.5 );
        vec3 col = albedo * ( L.sun * max( dot( N, uSunDir ), 0.0 ) + L.soft );
        gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
      }`,
  }));
  const ground = new THREE.Mesh(land, landMat);

  // ── Glass over the light slot and in the long window ────────────────────────────────────────
  const [zs0, zs1] = SLOT, e = roofAt(2.9) + 0.2, panes: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => panes.push(...a, ...b, ...c, ...a, ...c, ...d);
  quad([-2.9, e, zs1], [0, 5.2, zs1], [0, 5.2, zs0], [-2.9, e, zs0]);
  quad([0, 5.2, zs1], [2.9, e, zs1], [2.9, e, zs0], [0, 5.2, zs0]);
  const [wy0, wy1] = WINDOW.y, [wz0, wz1] = WINDOW.z;
  for (const [a, b] of [[wz0 + 0.04, -0.41], [-0.39, wz1 - 0.04]]) quad([-3.06, wy0 + 0.04, a], [-3.06, wy0 + 0.04, b], [-3.06, wy1 - 0.04, b], [-3.06, wy1 - 0.04, a]);
  const paneGeo = track(new THREE.BufferGeometry());
  paneGeo.setAttribute('position', new THREE.Float32BufferAttribute(panes, 3));
  paneGeo.computeVertexNormals();
  const paneMat = track(outdoorMaterial(outdoor, {}, {
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: 'varying vec3 vWp, vN; void main() { vec4 wp = modelMatrix * vec4( position, 1.0 ); vWp = wp.xyz; vN = mat3( modelMatrix ) * normal; gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: /* glsl */ `
      ${OUTDOOR_GLSL}
      varying vec3 vWp, vN;
      void main() {
        vec3 V = normalize( cameraPosition - vWp ), n = normalize( vN );
        bool within = dot( n, V ) * ( n.y > 0.3 ? 1.0 : -1.0 ) < 0.0 && abs( n.y ) > 0.3;
        if ( dot( n, V ) < 0.0 ) n = -n;
        float F = 0.04 + 0.96 * pow( 1.0 - max( dot( n, V ), 0.0 ), 5.0 ); F = 2.0 * F / ( 1.0 + F );
        if ( within ) F *= 0.15;
        vec3 R = reflect( -V, n );
        vec3 col = R.y > 0.0 ? skyColor( R, 0.0 ) : uSky * 0.3;
        gl_FragColor = vec4( col * F, F );
      }`,
  }));
  const glass = new THREE.Mesh(paneGeo, paneMat);
  glass.renderOrder = 6;

  // Slim bronze bars carry the panes: along the roof edge, along the wall and across every half metre
  const bars: THREE.BufferGeometry[] = [];
  const run = Math.hypot(2.9, 2.9 * SLOPE), tilt = Math.atan(SLOPE);
  for (const s of [-1, 1]) {
    const lay = (len: number, deep: number, wide: number, along: number, z: number) => bars.push(
      new THREE.BoxGeometry(len, deep, wide).translate(-s * along, 0, 0).rotateZ(-s * tilt).translate(0, roofAt(0) + 0.1, z));
    lay(run, 0.13, 0.05, -run / 2, zs1 - 0.02);
    lay(run, 0.10, 0.045, -run / 2, zs0 + 0.022);
    for (let i = 1; i < 6; i++) lay(0.035, 0.10, zs1 - zs0 - 0.06, -(i / 6) * run, (zs0 + zs1) / 2);
  }
  bars.push(new THREE.BoxGeometry(0.07, 0.14, zs1 - zs0).translate(0, roofAt(0) + 0.1, (zs0 + zs1) / 2));
  bars.push(new THREE.BoxGeometry(0.05, wy1 - wy0 - 0.06, 0.045).translate(-3.06, (wy0 + wy1) / 2, -0.40));
  const barGeo = track(mergeGeometries(bars)!);
  bars.forEach((g) => g.dispose());
  const barMat = track(outdoorMaterial(outdoor, {}, {
    vertexShader: 'varying vec3 vWp, vN; void main() { vec4 wp = modelMatrix * vec4( position, 1.0 ); vWp = wp.xyz; vN = mat3( modelMatrix ) * normal; gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: /* glsl */ `
      ${OUTDOOR_GLSL}
      varying vec3 vWp, vN;
      void main() {
        vec3 n = normalize( vN );
        vec3 col = vec3( 0.075, 0.058, 0.043 ) * ( uSun * max( dot( n, uSunDir ), 0.0 ) * 0.8 + uSky * ( 0.55 + 0.45 * n.y ) );
        gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
      }`,
  }));
  const frame = new THREE.Mesh(barGeo, barMat);

  for (const m of [ground, house, glass, frame]) { m.userData.skipGTAO = true; m.userData.sorted = true; group.add(m); }
  glass.userData.skipLakeReflector = true;

  // ── The picture of the day ──────────────────────────────────────────────────────────────────
  const picture = new THREE.Mesh(track(new THREE.PlaneGeometry(PICTURE.w, PICTURE.h)), track(new THREE.MeshBasicMaterial({ visible: false })));
  picture.position.set(0, PICTURE.y, PICTURE.z + 0.06);
  group.add(picture);
  const paper = document.createElement('canvas');
  paper.width = 512; paper.height = 640;
  const paperTex = track(new THREE.CanvasTexture(paper));
  paperTex.colorSpace = THREE.SRGBColorSpace;
  paperTex.anisotropy = 8;
  shared.tPaper.value = paperTex;
  shared.tPicture.value = paperTex;
  let entry: GuestEntry | null = null;
  const write = (art: ArtItem | null) => {
    const c = paper.getContext('2d')!;
    c.fillStyle = '#f5efe2'; c.fillRect(0, 0, 512, 320);
    c.strokeStyle = '#9a8462'; c.lineWidth = 4; c.strokeRect(14, 14, 484, 292);
    c.fillStyle = '#9e7b44'; c.fillRect(36, 36, 72, 6);
    c.fillStyle = '#5c4b32'; c.textAlign = 'left'; c.font = '700 21px Arial, sans-serif';
    c.fillText('BILD DES TAGES · SEEPAVILLON', 36, 72);
    if (art) {
      c.fillStyle = '#14110e'; c.font = '700 46px Georgia, serif';
      const words = art.title.split(' ');
      let line = '', y = 132;
      for (const w of words) {
        if (line && c.measureText(`${line} ${w}`).width > 436) {
          c.fillText(line, 36, y);
          y += 50;
          line = w;
          if (y > 232) break;
        } else {
          line = line ? `${line} ${w}` : w;
        }
      }
      if (y <= 232 && line) c.fillText(line, 36, y);
      c.fillStyle = '#3d342a'; c.font = '600 24px Georgia, serif';
      c.fillText(new Date().toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }), 36, 276);
    }
    // The open guest book in the lower half
    c.fillStyle = '#e9e1cf'; c.fillRect(0, 320, 512, 320);
    const fold = c.createLinearGradient(216, 0, 296, 0);
    fold.addColorStop(0, 'rgba(70,55,35,0)'); fold.addColorStop(0.5, 'rgba(70,55,35,0.5)'); fold.addColorStop(1, 'rgba(70,55,35,0)');
    c.fillStyle = fold; c.fillRect(216, 320, 80, 320);
    c.strokeStyle = '#33405e'; c.lineWidth = 1.7;
    for (let page = 0; page < (entry ? 1 : 2); page++) for (let row = 0; row < (page ? 6 : 11); row++) {
      if (row % 4 === 3) continue;
      c.beginPath();
      const x0 = 26 + page * 262, y = 350 + row * 24;
      for (let x = 0; x < 190 - (row * 53) % 70; x += 3) c.lineTo(x0 + x, y + Math.sin(x * 0.55 + row * 2) * 4 * Math.abs(Math.sin(x * 0.09 + row)) + Math.sin(x * 0.17) * 1.5);
      c.stroke();
    }
    if (entry) {
      c.fillStyle = '#26345a';
      c.font = "24px 'Segoe Script', 'Bradley Hand', 'Snell Roundhand', cursive";
      let line = '', y = 364;
      for (const w of `${entry.text}`.split(/\s+/)) {
        if (line && c.measureText(`${line} ${w}`).width > 196) { c.fillText(line, 290, y, 200); y += 31; line = w; } else line = line ? `${line} ${w}` : w;
        if (y > 560) break;
      }
      if (y <= 560) c.fillText(line, 290, y, 200);
      c.fillText(entry.name, 300, Math.min(y + 42, 616), 190);
    }
    paperTex.needsUpdate = true;
  };

  let art: ArtItem | null = null, asked = false, gone = false;
  const fetchPicture = () => {
    if (!art || asked) return;
    asked = true;
    new THREE.TextureLoader().load(assetUrl(art.src), (t) => {
      if (gone) { t.dispose(); return; }
      track(t);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      const img = t.image as { width: number; height: number };
      const k = img.width / img.height / (PICTURE.w / PICTURE.h);
      shared.uPicture.value.set(k > 1 ? 1 / k : 1, k > 1 ? 1 : k, 1);
      shared.tPicture.value = t;
    }, undefined, () => { asked = false; });
  };
  const book = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.3, 0.6)), picture.material);
  book.position.set(GUEST_BOOK.x, GUEST_BOOK.y, GUEST_BOOK.z);
  group.add(book);
  write(null);
  group.updateMatrixWorld(true);

  return {
    group, picture, book,
    /** Writes the latest entry on to the open page. */
    setGuestBook: (entries: GuestEntry[]) => { entry = entries.at(-1) ?? null; write(art); },
    /** The same work for everyone on a given day; neighbours in the list never follow each other. */
    setCollection: (list: ArtItem[]) => {
      const now = new Date();
      const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
      art = list[(day * 73 + 11) % list.length] ?? null;
      picture.userData.art = art;
      write(art);
    },
    setMood: (mood: 'morning' | 'golden' | 'evening') => {
      const lamp = { morning: 0.10, golden: 0.28, evening: 0.62 }[mood];
      shared.uLamp.value.set(1.0, 0.72, 0.44).multiplyScalar(lamp);
    },
    update: (x: number, z: number) => { if (!asked && Math.hypot(x - ISLAND.x, z - ISLAND.z) < 45) fetchPicture(); },
    dispose: () => { gone = true; disposables.forEach((d) => d.dispose()); },
  };
}
export type Pavilion = ReturnType<typeof createPavilion>;
