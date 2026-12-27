import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { assetUrl } from '../assets.ts';
import type { ArtItem } from './artworks.ts';
import { bakedBoxes } from './baked-boxes.ts';
import charts from './depot-charts.json';
import { DEPOT, DEPOT_BRUSHES, EASEL, GRID, LIFT, PARTITION, RACK, STRIPS, SURF } from './depot-spec.ts';
import type { InteractiveTarget } from './sanctuary.ts';

const f = (n: number) => n.toFixed(4);
const S = SURF;
/** Materials only the hand-made things have. */
const EXTRA = { matte: 11, gloss: 12, glass: 13, cloth: 14, label: 15, glow: 16 } as const;

const SHARED_GLSL = /* glsl */ `
uniform sampler2D tNoise, tAir;
uniform vec2 uLamps; // storage, studio
uniform vec4 uMode;  // how far the studio is in: raking light, ultraviolet, infrared; time
varying vec3 vP, vN;
const vec3 WARM = vec3( 1.0, 0.925, 0.82 ), COOL = vec3( 0.96, 0.98, 1.0 );
const vec3 VIOLET = vec3( 0.11, 0.045, 0.42 );
const vec3 RAKE_AT = vec3( 1.20, 1.66, 6.22 ), RAKE_TO = vec3( -0.34, 0.0, -0.94 );
float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }

/** What the two groups of lamps bring, plus the ultraviolet tubes of the studio. */
vec3 lamplight( vec2 e ) {
  float studio = 1.0 - smoothstep( ${f(PARTITION - 0.5)}, ${f(PARTITION + 1.5)}, vP.x );
  e = e * 2.25 + 0.028;
  return WARM * e.x * uLamps.x + COOL * e.y * uLamps.y + VIOLET * uMode.y * ( e.y * 0.45 + 0.02 ) * mix( 0.5, 1.0, studio );
}
/** The lamp beside the easel that grazes the canvas. */
vec3 raking( vec3 p, vec3 n ) {
  if ( uMode.x < 0.002 ) return vec3( 0.0 );
  vec3 d = RAKE_AT - p; float r = length( d ); d /= r;
  float cone = smoothstep( 0.55, 0.93, dot( -d, RAKE_TO ) );
  return vec3( 1.0, 0.80, 0.55 ) * uMode.x * cone * max( dot( n, d ), 0.0 ) * 2.6 / ( 0.25 + r * r );
}
/** Light in the open room, from a grid with six directions. */
vec2 airSide( vec3 g, float dir ) {
  float y0 = floor( g.y ), t = g.y - y0;
  vec2 uv = vec2( ( g.x + 0.5 ) / ${f(GRID.nx * GRID.ny)}, ( dir * ${f(GRID.nz)} + g.z + 0.5 ) / ${f(GRID.nz * 6)} );
  vec2 a = texture2D( tAir, uv + vec2( y0 * ${f(1 / GRID.ny)}, 0.0 ) ).rg, b = texture2D( tAir, uv + vec2( min( y0 + 1.0, ${f(GRID.ny - 1)} ) * ${f(1 / GRID.ny)}, 0.0 ) ).rg;
  return mix( a * a, b * b, t ) * ${f(1 / charts.scale)};
}
vec2 air( vec3 p, vec3 n ) {
  vec3 g = clamp( p / vec3( ${f(DEPOT.w)}, ${f(DEPOT.h)}, ${f(DEPOT.d)} ), 0.0, 1.0 ) * vec3( ${f(GRID.nx - 1)}, ${f(GRID.ny - 1)}, ${f(GRID.nz - 1)} ), w = n * n;
  return airSide( g, n.x > 0.0 ? 0.0 : 1.0 ) * w.x + airSide( g, n.y > 0.0 ? 2.0 : 3.0 ) * w.y + airSide( g, n.z > 0.0 ? 4.0 : 5.0 ) * w.z;
}
/** The light strips as a smooth surface shows them; blur in metres at one metre distance. */
vec3 strips( vec3 p, vec3 r, float blur ) {
  if ( r.y < 0.03 ) return vec3( 0.0 );
  vec2 sum = vec2( 0.0 );
  ${STRIPS.map((s) => `{ float t = ( ${f(s.y)} - p.y ) / r.y; if ( t > 0.0 ) { vec2 h = p.xz + r.xz * t; vec2 q = abs( h - vec2( ${f((s.x0 + s.x1) / 2)}, ${f(s.z)} ) ) - vec2( ${f((s.x1 - s.x0) / 2)}, 0.07 ); float b = blur * t + 0.004; vec2 k = clamp( 0.5 - q / b, 0.0, 1.0 ) * min( vec2( 1.0 ), vec2( ${f(s.x1 - s.x0)}, 0.14 ) / b ); sum.${s.group ? 'y' : 'x'} += k.x * k.y; } }`).join('\n  ')}
  return ( WARM * sum.x * uLamps.x + COOL * sum.y * uLamps.y + VIOLET * 0.4 * sum.y * uMode.y ) * 2.6;
}
/** Colour of a surface; gloss and roughness come back in fin, a tilt of the normal in lean. */
vec3 surface( int kind, float along, vec3 tint, vec3 p, vec3 n, vec2 uv, float dist, out vec2 fin, out vec2 lean ) {
  vec3 an = abs( n );
  vec2 wall = an.x > 0.5 ? vec2( p.z, p.y ) : an.z > 0.5 ? vec2( p.x, p.y ) : p.xz;
  float cloudy = texture2D( tNoise, wall * 0.17 + 0.3 ).r, fine = texture2D( tNoise, wall * 1.7 ).g, grit = texture2D( tNoise, wall * 9.0 ).b;
  float px = dist * 0.0011;
  fin = vec2( 0.0, 0.5 ); lean = vec2( 0.0 );
  vec3 c = tint;
  if ( kind == ${S.concrete} ) {
    c *= mix( vec3( 0.33, 0.325, 0.31 ), vec3( 0.50, 0.49, 0.465 ), cloudy * 0.65 + fine * 0.35 ) * ( 0.94 + 0.12 * grit );
    if ( an.y < 0.5 ) { // marks of the shuttering and its ties
      vec2 q = wall / vec2( 2.4, 1.2 ), e = abs( fract( q ) - 0.5 ) * vec2( 2.4, 1.2 );
      c *= 1.0 - 0.34 * smoothstep( 0.010 + px, 0.003, min( 1.2 - e.x, 0.6 - e.y ) );
      vec2 h = ( abs( fract( q ) - 0.5 ) - vec2( 0.25, 0.25 ) ) * vec2( 2.4, 1.2 );
      c *= 1.0 - 0.6 * smoothstep( 0.020 + px, 0.014, length( h ) );
      c *= 0.96 + 0.08 * hash( floor( q ) );
    }
    lean = ( texture2D( tNoise, wall * 2.3 ).rg - 0.5 ) * 0.10;
  } else if ( kind == ${S.resin} ) {
    if ( an.y > 0.5 ) {
      c = mix( vec3( 0.235, 0.245, 0.245 ), vec3( 0.300, 0.308, 0.302 ), cloudy * 0.7 + fine * 0.3 );
      c *= 1.0 - 0.10 * smoothstep( 0.55, 0.8, texture2D( tNoise, wall * vec2( 0.11, 0.6 ) + 0.6 ).g ); // where the trolleys run
      float line = max( smoothstep( 0.05 + px, 0.05 - px, abs( p.z - 3.98 ) ) * step( 8.0, p.x ) * step( p.x, 17.3 ), smoothstep( 0.05 + px, 0.05 - px, abs( p.z - 9.72 ) ) * step( 8.0, p.x ) * step( p.x, 19.4 ) );
      c = mix( c, vec3( 0.62, 0.45, 0.075 ) * ( 0.75 + 0.4 * fine ), line * ( 0.92 - 0.5 * smoothstep( 0.5, 0.75, fine ) ) );
      float rail = 0.0;
      if ( p.x > 7.95 && p.x < 17.1 ) { float e = abs( fract( ( p.x - ${f(RACK.x(0))} ) / 0.66 + 0.5 ) - 0.5 ) * 0.66; rail = smoothstep( 0.024 + px, 0.018, e ) * step( p.z, 6.55 ) * step( 0.08, p.z ); }
      c = mix( c, vec3( 0.42, 0.42, 0.40 ) * smoothstep( 0.0, 0.01, abs( fract( ( p.x - ${f(RACK.x(0))} ) / 0.66 + 0.5 ) - 0.5 ) * 0.66 - 0.002 ), rail );
      fin = vec2( mix( 1.0, 0.6, rail ), 0.012 + 0.05 * smoothstep( 0.45, 0.75, fine ) );
      lean = ( texture2D( tNoise, wall * 0.55 ).rg - 0.5 ) * 0.012;
    } else c = vec3( 0.2 );
  } else if ( kind == ${S.steel} ) { c *= 0.92 + 0.1 * cloudy; fin = vec2( 0.8, 0.22 ); }
  else if ( kind == ${S.dark} ) { fin = vec2( 0.7, 0.25 ); }
  else if ( kind == ${S.wood} || kind == ${S.ply} ) {
    vec2 q = along < 0.1 ? vec2( p.y + p.z, p.x ) : along < 0.2 ? vec2( p.x + p.z, p.y ) : vec2( p.x + p.y, p.z );
    float warp = texture2D( tNoise, q * vec2( 0.5, 0.10 ) ).g, g = texture2D( tNoise, vec2( q.x * 2.6 + warp * 0.3, q.y * 0.17 ) ).r;
    if ( kind == ${S.wood} ) { c *= mix( vec3( 0.21, 0.128, 0.070 ), vec3( 0.40, 0.265, 0.155 ), g ); fin = vec2( 0.5, 0.16 ); }
    else {
      c *= mix( vec3( 0.42, 0.305, 0.185 ), vec3( 0.62, 0.475, 0.315 ), g * 0.7 + 0.3 * cloudy );
      vec2 e = min( uv, 1.0 - uv );
      // Stencilled arrows and battens on the bigger crates
      if ( an.y < 0.5 ) { vec2 q2 = ( uv - vec2( 0.80, 0.62 ) ) * vec2( 5.5, 5.5 ); float arrow = max( step( abs( q2.x ), 0.10 ) * step( abs( q2.y + 0.2 ), 0.4 ), step( abs( q2.x ) + ( q2.y - 0.2 ) * 0.62, 0.32 ) * step( 0.18, q2.y ) ); c = mix( c, vec3( 0.06, 0.055, 0.05 ), arrow * 0.8 * step( 0.45, fine + 0.2 ) ); }
      c *= 1.0 - 0.3 * smoothstep( 0.03, 0.0, min( e.x, e.y ) );
    }
  } else if ( kind == ${S.card} ) {
    c *= 0.9 + 0.2 * fine;
    c *= 1.0 - 0.45 * smoothstep( 0.012 + px * 4.0, 0.0, abs( uv.y - 0.74 ) ) * step( an.y, 0.5 );
    vec2 q = ( uv - vec2( 0.5, 0.36 ) ) * vec2( 1.0, 0.62 );
    if ( n.z < -0.5 ) { float lab = step( abs( q.x ), 0.24 ) * step( abs( q.y ), 0.13 ); float ink = step( 0.5, fract( q.y * 22.0 ) ) * step( hash( floor( vec2( q.x * 60.0, q.y * 22.0 ) ) + floor( p.xy * 5.0 ) ), 0.55 ) * step( abs( q.x ), 0.2 ) * step( abs( q.y ), 0.09 ); c = mix( c, mix( vec3( 0.80, 0.77, 0.69 ), vec3( 0.25 ), ink * ( 1.0 - smoothstep( 1.5, 5.0, dist ) ) ), lab ); }
  } else if ( kind == ${S.wall} ) { c *= vec3( 0.80, 0.785, 0.75 ) * ( 0.97 + 0.05 * cloudy ); lean = ( texture2D( tNoise, wall * 5.0 ).rg - 0.5 ) * 0.012; }
  else if ( kind == ${S.drawer} ) {
    fin = vec2( 0.7, 0.2 );
    if ( an.z > 0.5 ) {
      float rows = p.x > 9.0 ? 9.0 : p.z < 2.0 ? 4.0 : 2.0, cols = p.z > 10.0 ? 6.0 : 1.0;
      vec2 q = vec2( uv.x * cols, uv.y * rows ), e = min( fract( q ), 1.0 - fract( q ) ) / vec2( cols, rows );
      c *= 1.0 - 0.75 * smoothstep( 0.0050 + px, 0.002, min( e.x * 1.3, e.y * 0.85 ) );
      vec2 h = ( fract( q ) - vec2( 0.5, rows > 8.0 ? 0.55 : 0.78 ) ) / vec2( cols, rows ) * vec2( 1.3, 0.85 );
      float grip = step( abs( h.x ), 0.075 ) * step( abs( h.y ), 0.010 );
      c = mix( c, vec3( 0.55, 0.54, 0.5 ), grip );
      if ( rows > 8.0 ) { vec2 l = h - vec2( 0.38, 0.0 ); c = mix( c, vec3( 0.78, 0.75, 0.66 ), step( abs( l.x ), 0.055 ) * step( abs( l.y ), 0.019 ) ); }
    }
  } else if ( kind == ${S.slab} ) { c *= 0.86 + 0.1 * cloudy; fin = vec2( 0.8, 0.08 ); }
  else if ( kind == ${EXTRA.gloss} ) fin = vec2( 1.0, 0.05 );
  else if ( kind == ${EXTRA.cloth} ) { c *= 0.88 + 0.24 * texture2D( tNoise, uv * 3.0 ).r; lean = ( texture2D( tNoise, uv * 2.0 ).rg - 0.5 ) * 0.5; }
  else if ( kind == ${EXTRA.matte} ) c *= 0.94 + 0.12 * fine;
  return c;
}
vec3 finish( vec3 c, vec2 light, vec3 N, vec2 fin, float open ) {
  vec3 V = normalize( cameraPosition - vP - vec3( ${f(DEPOT.x)}, ${f(DEPOT.y)}, ${f(DEPOT.z)} ) );
  vec3 L = lamplight( light ) + raking( vP, N ), col = c * L;
  if ( fin.x > 0.0 ) {
    float F = fin.x * ( 0.04 + 0.96 * pow( 1.0 - clamp( dot( N, V ), 0.0, 1.0 ), 5.0 ) );
    vec3 R = reflect( -V, N );
    vec2 around = air( vP + R * 1.4, R );
    col = mix( col, lamplight( around ) * 0.30 + strips( vP, R, fin.y * 2.0 + 0.01 ) * open, F );
  }
  return col;
}`;

const VERTEX = /* glsl */ `
attribute float aKind; attribute vec3 aTint; attribute vec2 aTexel;
varying vec3 vP, vN, vTint; varying vec2 vUv, vTexel; varying float vKind;
void main() {
  vUv = uv; vKind = aKind; vTint = aTint; vTexel = aTexel;
  vec4 wp = modelMatrix * vec4( position, 1.0 );
  vP = wp.xyz - vec3( ${f(DEPOT.x)}, ${f(DEPOT.y)}, ${f(DEPOT.z)} ); // the room is not turned
  vN = mat3( modelMatrix ) * normal;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const HEAD = /* glsl */ `
varying vec3 vTint; varying vec2 vUv, vTexel; varying float vKind;`;
const TILT = /* glsl */ `
  vec3 t = abs( n.y ) > 0.4 ? vec3( 1.0, 0.0, 0.0 ) : normalize( vec3( n.z, 0.0, -n.x ) );
  vec3 N = normalize( n + t * lean.x + cross( n, t ) * lean.y );`;

export interface Depot {
  group: THREE.Group;
  interactables: InteractiveTarget[];
  /** Studies on the grids, for looking at the finished work. */
  studies: THREE.Mesh[];
  /** Resolves when all pictures are there, or after a few seconds. */
  ready: Promise<void>;
  pulled: () => number;
  nudgeVisitor: (wx: number, wz: number, radius: number, dt: number) => [number, number];
  update: (dt: number) => void;
  dispose: () => void;
}
interface Options {
  noise: THREE.Texture;
  collection: ArtItem[];
  compact: boolean;
  onSfx: (kind: 'door' | 'switch') => void;
  onLift: () => void;
  onNote: (text: string) => void;
}

const MODES = [
  { name: 'Sichtlicht', next: 'Streiflicht einschalten', note: 'Sichtlicht: das Bild, wie es im Saal hängt.' },
  { name: 'Streiflicht', next: 'UV-Licht einschalten', note: 'Streiflicht: Von der Seite beleuchtet, treten Pinselzug, Leinwand und Craquelé hervor.' },
  { name: 'UV-Licht', next: 'Infrarot einschalten', note: 'UV-Licht: Alter Firnis leuchtet grünlich, spätere Retuschen bleiben dunkel.' },
  { name: 'Infrarot', next: 'Zurück zum Sichtlicht', note: 'Infrarot: Farbschichten werden durchsichtig, die Vorzeichnung kommt zum Vorschein.' },
] as const;

export function createDepot({ noise, collection, compact, onSfx, onLift, onNote }: Options): Depot {
  const group = new THREE.Group();
  group.position.set(DEPOT.x, DEPOT.y, DEPOT.z);
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T): T => { disposables.push(o); return o; };
  const waiting: Array<Promise<unknown>> = [];
  let gone = false;
  const loader = new THREE.TextureLoader();
  const load = (url: string, srgb: boolean, done: (t: THREE.Texture) => void) => {
    waiting.push(loader.loadAsync(assetUrl(url)).then((t) => {
      if (gone) { t.dispose(); return; }
      track(t);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      if (!srgb) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.flipY = false; }
      else t.anisotropy = 4;
      done(t);
    }).catch(() => {}));
  };
  const blank = track(new THREE.DataTexture(new Uint8Array([60, 60, 200, 255]), 1, 1));
  blank.needsUpdate = true;
  const uniforms = {
    tNoise: { value: noise }, tAir: { value: blank as THREE.Texture }, tLight: { value: blank as THREE.Texture },
    uLamps: { value: new THREE.Vector2(1, 1) }, uMode: { value: new THREE.Vector4() },
    tStudies: { value: blank as THREE.Texture }, tLabels: { value: blank as THREE.Texture }, tWork: { value: blank as THREE.Texture },
    uShade: { value: new THREE.Vector4(-1, 0, 0, 0) },
  };
  load('/depot/air.webp', false, (t) => { uniforms.tAir.value = t; });
  load('/depot/light.webp', false, (t) => { uniforms.tLight.value = t; });

  // ── The room ────────────────────────────────────────────────────────────────────────────────
  const roomGeo = track(bakedBoxes(DEPOT_BRUSHES, charts.charts));
  const room = new THREE.Mesh(roomGeo, track(new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX,
    fragmentShader: /* glsl */ `${SHARED_GLSL}${HEAD}
      uniform sampler2D tLight; uniform vec4 uShade;
      void main() {
        int kind = int( vKind + 0.05 ); float dist = distance( cameraPosition, vP + vec3( ${f(DEPOT.x)}, ${f(DEPOT.y)}, ${f(DEPOT.z)} ) );
        vec3 n = normalize( vN ); vec2 fin, lean;
        vec3 l = texture2D( tLight, ( vTexel + 0.5 ) / vec2( ${f(charts.size)}, ${f(charts.high)} ) ).rgb;
        vec2 e = l.rg * l.rg * ${f(1 / charts.scale)};
        vec3 c = surface( kind, vKind - floor( vKind + 0.05 ), vTint, vP, n, vUv, dist, fin, lean );
        ${TILT}
        // The rack that is out shades the floor beneath it
        if ( kind == ${S.resin} && uShade.w > 0.0 ) { vec2 q = vec2( abs( vP.x - uShade.x ), max( uShade.y - vP.z, vP.z - uShade.z ) ); e *= 1.0 - 0.55 * uShade.w * exp( -q.x * 7.0 ) * smoothstep( 0.35, -0.2, q.y ); }
        e *= 1.0 + 0.8 * ( lean.x - lean.y );
        vec3 col = finish( c, e, N, fin, smoothstep( 0.02, 0.3, l.b ) );
        if ( kind == ${S.lamp} ) col = ( vP.x < ${f(PARTITION)} ? COOL * uLamps.y * 1.7 + vec3( 0.10, 0.04, 0.5 ) * uMode.y : WARM * uLamps.x * 1.7 );
        gl_FragColor = vec4( col, 1.0 );
      }`,
  })));

  // ── Everything that is not a box ────────────────────────────────────────────────────────────
  const m4 = new THREE.Matrix4(), color = new THREE.Color();
  const kit = () => {
    const parts: THREE.BufferGeometry[] = [];
    const put = (g: THREE.BufferGeometry, kind: number, tint: number | string = 0xffffff, m?: THREE.Matrix4) => {
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (m) g.applyMatrix4(m);
      const n = g.attributes.position.count;
      color.set(tint);
      const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) color.toArray(c, i * 3);
      g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
      g.setAttribute('aTint', new THREE.BufferAttribute(c, 3));
      g.setAttribute('aTexel', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      parts.push(g);
    };
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, kind: number, tint?: number | string, round = 0, ry = 0) =>
      put(round ? new RoundedBoxGeometry(w, h, d, 2, round) : new THREE.BoxGeometry(w, h, d), kind, tint, m4.makeRotationY(ry).setPosition(x, y, z));
    const rod = (r: number, h: number, x: number, y: number, z: number, kind: number, tint?: number | string, r2 = r, sides = 16) =>
      put(new THREE.CylinderGeometry(r2, r, h, sides).translate(x, y, z), kind, tint);
    const tube = (points: Array<[number, number, number]>, r: number, kind: number, tint?: number | string, smooth = true) => {
      const v = points.map((p) => new THREE.Vector3(...p));
      const curve = smooth && v.length > 2 ? new THREE.CatmullRomCurve3(v) : new THREE.LineCurve3(v[0], v[v.length - 1]);
      put(new THREE.TubeGeometry(curve, smooth && v.length > 2 ? 24 : 1, r, 10), kind, tint);
    };
    const lathe = (profile: Array<[number, number]>, x: number, y: number, z: number, kind: number, tint?: number | string, sides = 24) =>
      put(new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), sides).translate(x, y, z), kind, tint);
    return { parts, put, box, rod, tube, lathe, build: () => { const g = track(mergeGeometries(parts, false)!); parts.forEach((p) => p.dispose()); return g; } };
  };
  const thingMat = track(new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, side: THREE.DoubleSide,
    fragmentShader: /* glsl */ `${SHARED_GLSL}${HEAD}
      uniform sampler2D tLabels, tWork;
      void main() {
        int kind = int( vKind + 0.05 ); float dist = distance( cameraPosition, vP + vec3( ${f(DEPOT.x)}, ${f(DEPOT.y)}, ${f(DEPOT.z)} ) );
        vec3 n = normalize( gl_FrontFacing ? vN : -vN ); vec2 fin, lean;
        vec3 c = surface( kind, 0.1, vTint, vP, n, vUv, dist, fin, lean );
        if ( kind == ${EXTRA.label} ) c = texture2D( tLabels, vUv ).rgb;
        ${TILT}
        // Things stand on something: a little darker towards it
        vec3 col = finish( c, air( vP + n * 0.06, N ) * ( 0.75 + 0.25 * clamp( n.y + 1.0, 0.0, 1.0 ) ), N, fin, 0.8 );
        if ( kind == ${EXTRA.glow} ) {
          vec3 w = texture2D( tWork, vUv ).rgb; float g = dot( w, vec3( 0.45, 0.35, 0.2 ) );
          col = vTint.r > 0.5 ? vTint * mix( 0.10, 2.2, uMode.x ) : vec3( 0.86, 0.95, 1.0 ) * ( 0.08 + 0.75 * smoothstep( 0.05, 0.75, g ) );
        }
        gl_FragColor = vec4( col, 1.0 );
      }`,
  }));

  // One sheet for everything written
  const cell = (i: number): [number, number, number, number] => [(i % 8) / 8, 1 - (Math.floor(i / 8) + 1) / 4, 1 / 8, 1 / 4];
  const sheet = document.createElement('canvas');
  sheet.width = 1024; sheet.height = 512;
  {
    const c = sheet.getContext('2d')!;
    c.fillStyle = '#e9e4d8'; c.fillRect(0, 0, 1024, 512);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i < RACK.count; i++) {
      const x = (i % 8) * 128, y = Math.floor(i / 8) * 128;
      c.fillStyle = '#26343a'; c.fillRect(x, y, 128, 128);
      c.fillStyle = '#f1ece0'; c.font = '600 76px Arial, sans-serif'; c.fillText(String(i + 1), x + 64, y + 68);
    }
    c.textAlign = 'left';
    c.fillStyle = '#26343a'; c.fillRect(0, 256, 1024, 128);
    c.fillStyle = '#f1ece0'; c.font = '600 58px Georgia, serif'; c.fillText('Schaulager', 36, 308);
    c.font = '27px Arial, sans-serif'; c.fillStyle = '#c4a46a'; c.fillText('Studien, Kisten, Restaurierungsatelier', 38, 356);
    c.fillStyle = '#e9e4d8'; c.fillRect(0, 384, 1024, 128);
    c.fillStyle = '#26343a'; c.font = '600 58px Georgia, serif'; c.fillText('Lift', 36, 436); c.font = '27px Arial, sans-serif'; c.fillText('Eingangshalle', 38, 484);
    c.font = '600 58px Georgia, serif'; c.fillText('Atelier', 420, 436); c.font = '27px Arial, sans-serif'; c.fillText('Bitte nichts berühren', 422, 484);
  }
  const labels = track(new THREE.CanvasTexture(sheet));
  labels.colorSpace = THREE.SRGBColorSpace; labels.anisotropy = 8;
  uniforms.tLabels.value = labels;
  const card = (region: [number, number, number, number], w: number, h: number) => {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, region[0] + uv.getX(i) * region[2], region[1] + uv.getY(i) * region[3]);
    return g;
  };

  let seed = 77;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const k = kit();
  const X = EXTRA;
  const face = (ry: number, x: number, y: number, z: number) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  // Signs
  k.box(0.02, 0.36, 2.88, DEPOT.w - 0.01, 2.82, LIFT.z, X.matte, '#26343a');
  k.put(card([0, 0.25, 1, 0.25], 2.8, 0.35), X.label, 0xffffff, face(-Math.PI / 2, DEPOT.w - 0.022, 2.82, LIFT.z));
  k.put(card([0, 0, 0.39, 0.25], 0.5, 0.16), X.label, 0xffffff, face(-Math.PI / 2, DEPOT.w - 0.006, 1.62, LIFT.z - 1.15));
  k.put(card([0.4, 0, 0.39, 0.25], 0.5, 0.16), X.label, 0xffffff, face(Math.PI / 2, PARTITION + 0.012, 1.55, 3.6));
  k.box(0.03, 0.18, 0.1, DEPOT.w - 0.015, 1.12, LIFT.z - 0.95, S.steel, 0xc3beb3, 0.008);
  k.rod(0.018, 0.012, 0, 0, 0, X.gloss, 0xffd9a0);
  k.parts[k.parts.length - 1].rotateZ(Math.PI / 2).translate(DEPOT.w - 0.035, 1.12, LIFT.z - 0.95);

  // Busts, vases and rolls in the bays the boxes left free
  const bust = (x: number, y: number, z: number, tint: string, s = 1, wrapped = false) => {
    k.lathe([[0, 0], [0.085, 0], [0.085, 0.02], [0.055, 0.035], [0.05, 0.075], [0.065, 0.09], [0, 0.09]].map(([a, b]) => [a * s, b * s]), x, y, z, X.matte, '#3b3a38');
    const g = new THREE.SphereGeometry(1, 28, 22), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i), h = v.y;
      if (wrapped) { // under a cloth: folds towards the foot
        const a = Math.atan2(v.x, v.z), r = 0.12 + 0.05 * Math.max(0, -h) + 0.012 * Math.sin(a * 7 + h * 4) * (0.6 - h);
        p.setXYZ(i, Math.sin(a) * r * Math.sqrt(Math.max(0, 1 - Math.max(0, h) ** 2)), 0.28 + h * 0.21, Math.cos(a) * r * Math.sqrt(Math.max(0, 1 - Math.max(0, h) ** 2)));
        continue;
      }
      // head, neck and shoulders out of one ball
      const y1 = (h + 1) / 2;
      const r = y1 < 0.34 ? 0.15 * Math.sqrt(Math.max(0, 1 - ((0.30 - y1) / 0.34) ** 2)) * (1 - 0.35 * (y1 / 0.34)) : y1 < 0.5 ? 0.062 + 0.02 * Math.cos(((y1 - 0.34) / 0.16) * 6.28) : 0.088 * Math.sqrt(Math.max(0, 1 - ((y1 - 0.75) / 0.255) ** 2)) + 0.012;
      const a = Math.atan2(v.x, v.z), flat = y1 < 0.34 ? 1.35 : 0.86, edge = Math.abs(h) > 0.999 ? 0 : 1;
      const nose = y1 > 0.64 && y1 < 0.78 ? 0.022 * Math.exp(-(a * a) / 0.03) * Math.sin(((y1 - 0.64) / 0.14) * 3.14) : 0;
      const brow = y1 > 0.76 && y1 < 0.8 ? 0.006 * Math.exp(-(a * a) / 0.5) : 0, eye = y1 > 0.70 && y1 < 0.765 ? -0.01 * Math.exp(-((Math.abs(a) - 0.42) ** 2) / 0.03) : 0;
      p.setXYZ(i, Math.sin(a) * r * flat * edge, 0.085 + y1 * 0.40, Math.cos(a) * (r * (y1 < 0.34 ? 0.72 : 1.06) + nose + brow + eye) * edge);
    }
    g.computeVertexNormals();
    k.put(g, wrapped ? X.cloth : X.matte, tint, new THREE.Matrix4().makeRotationY(Math.PI + (rnd() - 0.5) * 1.2).scale(new THREE.Vector3(s, s, s)).setPosition(x, y + (wrapped ? 0 : 0.0), z));
  };
  const vase = (x: number, y: number, z: number, tint: string, s: number, belly: number) => k.lathe(Array.from({ length: 15 }, (_, i) => { const t = i / 14; return [s * (0.045 + belly * Math.sin(Math.min(1, t * 1.25) * Math.PI) ** 1.3 * (1 - t * 0.4) + 0.02 * Math.max(0, t - 0.85) * 6), t * s * 0.42] as [number, number]; }), x, y, z, X.gloss, tint, 28);
  const levels = [0.14, 0.95, 1.76, 2.57], bays = [8.2, 10.95, 13.7, 16.45];
  bays.forEach((bx, b) => levels.forEach((y, li) => {
    if ((b * 3 + li * 2) % 5 !== 2) return;
    if ((b + li) % 3 === 0) { // rolled canvases
      for (let i = 0; i < 9; i++) { const r = 0.05 + rnd() * 0.035, row = Math.floor(i / 5); k.put(new THREE.CylinderGeometry(r, r, 0.84, 18).rotateX(Math.PI / 2), X.cloth, ['#d9cfb8', '#c9bda4', '#e4dccb', '#b7ab93'][i % 4], new THREE.Matrix4().setPosition(bx + 0.35 + (i % 5) * 0.2 + row * 0.1, y + 0.08 + row * 0.15, 10.46)); }
      bust(bx + 1.75, y, 10.4, '#e6e1d6', 1.15, true);
      vase(bx + 2.3, y, 10.4, '#54727a', 1.1, 0.10);
    } else {
      bust(bx + 0.45, y, 10.4, '#e9e4d9', 1.2);
      bust(bx + 0.95, y, 10.5, '#8c6f55', 1.05);
      bust(bx + 1.4, y, 10.36, '#e0d9ca', 1.15, true);
      vase(bx + 1.85, y, 10.42, '#a5553a', 1.2, 0.09);
      vase(bx + 2.25, y, 10.5, '#d9d2bf', 0.95, 0.12);
    }
  }));
  // On the plan chests: sheets, a loupe, white gloves; a rolling ladder at the shelves
  for (const [x, z, r, w, h, t] of [[9.85, 8.4, 0.08, 0.62, 0.44, '#e8e0cc'], [10.2, 8.32, -0.16, 0.5, 0.36, '#d8c8a6'], [11.4, 8.42, 0.05, 0.84, 0.6, '#efe9db'], [11.55, 8.36, 0.2, 0.42, 0.3, '#e2d5b9']] as Array<[number, number, number, number, number, string]>) k.box(w, 0.002, h, x, 0.957 + rnd() * 0.004, z, X.matte, t, 0, r);
  k.lathe([[0.035, 0], [0.04, 0.03], [0.034, 0.045], [0.024, 0.045], [0.03, 0.0]], 10.55, 0.956, 8.12, X.gloss, '#1d1f22');
  for (const s of [0, 1]) k.box(0.1, 0.014, 0.2, 11.9, 0.966 + s * 0.006, 8.15 + s * 0.03, X.cloth, '#f0eee8', 0.006, 0.3 + s * 0.5);
  for (const s of [-1, 1]) k.tube([[17.6 + s * 0.23, 0.05, 9.2], [17.6 + s * 0.2, 2.5, 9.92]], 0.02, S.steel, 0xc3c5c4, false);
  for (let i = 0; i < 8; i++) { const t = (i + 0.7) / 8.6; k.box(0.42 - t * 0.04, 0.025, 0.09, 17.6, 0.05 + t * 2.45, 9.2 + t * 0.72, S.steel, 0xb8babb); }
  // Pallet truck by the crates
  for (const z of [8.52, 8.98]) k.box(1.1, 0.05, 0.15, 20.2, 0.045, z, S.steel, 0xc26a2c, 0.01);
  k.box(0.16, 0.3, 0.46, 19.55, 0.25, 8.75, S.steel, 0xc26a2c, 0.02);
  k.tube([[19.5, 0.35, 8.75], [19.32, 1.15, 8.75]], 0.018, S.dark, 0x2b2d30, false);
  k.tube([[19.31, 1.16, 8.6], [19.27, 1.24, 8.75], [19.31, 1.16, 8.9]], 0.015, S.dark, 0x2b2d30);
  k.put(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 20).rotateX(Math.PI / 2).translate(19.5, 0.09, 8.75), X.matte, '#2a2a2a');

  // ── Studio ──────────────────────────────────────────────────────────────────────────────────
  // Easel: two posts, a cross bar and a tray that carries the painting
  const E = EASEL;
  for (const s of [-1, 1]) { k.box(0.06, 2.55, 0.06, E.x - 0.16, 1.3, E.z + s * 0.36, S.wood); k.box(0.62, 0.07, 0.07, E.x + 0.06, 0.07, E.z + s * 0.36, S.wood); for (const a of [-0.24, 0.36]) k.rod(0.035, 0.05, E.x + a, 0.03, E.z + s * 0.36, X.matte, '#222222'); }
  for (const y of [0.35, 2.5]) k.box(0.05, 0.07, 0.8, E.x - 0.16, y, E.z, S.wood);
  k.box(0.16, 0.04, 1.2, E.x + 0.02, E.y - E.size / 2 - 0.03, E.z, S.wood);
  k.rod(0.02, 1.5, E.x - 0.1, 1.0, E.z, S.steel, 0xb9b4a8);
  // Articulated conservation raking lamp on weighted stand with yoke, rear cap, snoot rim & power cord
  k.rod(0.18, 0.028, 1.3, 0.014, E.z + 1.18, S.dark, 0x2a2d32, 0.145, 28);
  k.rod(0.014, 1.66, 1.3, 0.84, E.z + 1.18, S.dark, 0x2b2d30);
  k.rod(0.024, 0.075, 1.3, 1.05, E.z + 1.18, S.steel, 0x9aa0a6, 0.024, 16);
  k.box(0.022, 0.14, 0.022, 1.3, 1.63, E.z + 1.18, S.dark, 0x353940);
  k.box(0.18, 0.022, 0.022, 1.25, 1.56, E.z + 1.16, S.dark, 0x353940);
  k.put(new THREE.CylinderGeometry(0.054, 0.098, 0.22, 28, 1, false).rotateX(Math.PI / 2), S.dark, 0x32363c, new THREE.Matrix4().makeRotationY(0.22).setPosition(1.25, 1.66, E.z + 1.11));
  k.put(new THREE.TorusGeometry(0.098, 0.008, 8, 28), S.steel, 0x8f949a, new THREE.Matrix4().makeRotationY(0.22).setPosition(1.229, 1.66, E.z + 1.005));
  k.put(new THREE.CircleGeometry(0.088, 28).rotateY(Math.PI), X.glow, 0xff9d55, new THREE.Matrix4().makeRotationY(0.22).setPosition(1.228, 1.66, E.z + 1.008));
  k.tube([[1.27, 1.56, E.z + 1.20], [1.34, 1.18, E.z + 1.24], [1.33, 0.52, E.z + 1.22], [1.36, 0.014, E.z + 1.32], [1.15, 0.012, E.z + 1.56]], 0.007, S.dark, 0x1d1f22);
  // Work bench: microscope with arm, monitor, lamp, jars of brushes
  k.box(0.9, 0.5, 0.03, 2.35, 1.29, 0.28, S.dark, 0x1c1d1f, 0.01);
  k.put(new THREE.PlaneGeometry(0.44, 0.44), X.glow, 0x000000, face(0, 2.35, 1.3, 0.2965));
  k.rod(0.02, 0.16, 2.35, 0.98, 0.25, S.dark, 0x2b2d30); k.box(0.3, 0.015, 0.2, 2.35, 0.908, 0.28, S.dark, 0x2b2d30, 0.006);
  k.box(0.44, 0.02, 0.14, 2.35, 0.91, 0.56, X.matte, '#d8d5cc', 0.006);
  k.box(0.2, 0.03, 0.26, 4.75, 0.915, 0.4, S.steel, 0xe9e6de, 0.012);
  k.tube([[4.75, 0.93, 0.3], [4.75, 1.25, 0.27], [4.75, 1.38, 0.36]], 0.022, S.steel, 0xe9e6de);
  k.box(0.1, 0.12, 0.16, 4.75, 1.34, 0.42, S.steel, 0xe9e6de, 0.03);
  for (const s of [-1, 1]) k.put(new THREE.CylinderGeometry(0.016, 0.02, 0.1, 16).rotateX(0.9), S.dark, 0x1c1d1f, new THREE.Matrix4().setPosition(4.75 + s * 0.032, 1.42, 0.52));
  k.put(new THREE.CylinderGeometry(0.03, 0.022, 0.12, 20).translate(4.75, 1.22, 0.42), S.dark, 0x1c1d1f);
  k.tube([[3.6, 0.9, 0.14], [3.55, 1.35, 0.16], [3.75, 1.52, 0.4]], 0.01, S.dark, 0x2b2d30);
  k.put(new THREE.ConeGeometry(0.085, 0.13, 28, 1, true), S.dark, 0x35534f, new THREE.Matrix4().makeRotationX(-0.35).setPosition(3.77, 1.47, 0.43));
  const jar = (x: number, y: number, z: number, n: number, tint: string) => {
    k.lathe([[0, 0], [0.036, 0], [0.038, 0.09], [0.033, 0.09], [0.031, 0.01]], x, y, z, X.gloss, tint, 20);
    for (let i = 0; i < n; i++) { const a = rnd() * 6.28, l = 0.16 + rnd() * 0.1, dx = Math.cos(a) * 0.05, dz = Math.sin(a) * 0.05; k.tube([[x, y + 0.02, z], [x + dx, y + l, z + dz]], 0.0028, X.gloss, ['#8c2f22', '#caa766', '#23333c', '#6a4a30'][i % 4], false); k.tube([[x + dx, y + l, z + dz], [x + dx * 1.18, y + l + 0.032, z + dz * 1.18]], 0.0045, X.matte, '#5b4632', false); }
  };
  jar(5.3, 0.9, 0.3, 9, '#d8d0bd'); jar(5.42, 0.9, 0.38, 6, '#7d8f95'); jar(3.0, 0.9, 0.24, 7, '#b98a5a');
  for (let i = 0; i < 16; i++) { const x = [0.95, 1.03, 1.12, 1.3, 1.96, 2.05, 2.7, 2.78, 2.87, 2.95, 3.1, 4.05, 4.62, 4.71, 4.79, 5.9][i], h = 0.09 + rnd() * 0.11, r = 0.026 + rnd() * 0.013; k.lathe([[0, 0], [r, 0], [r, h * 0.7], [r * 0.45, h * 0.85], [r * 0.45, h], [0, h]], x, 1.58, 0.15, X.gloss, ['#5a3a1c', '#e4e0d4', '#7a4a1e', '#c8d2d0'][i % 4], 16); k.box(r * 1.3, h * 0.3, 0.001, x, 1.58 + h * 0.35, 0.15 + r + 0.0006, X.matte, '#eee8da'); }
  // Pigments: glass jars in the order of the rainbow, the reason one comes in here
  const PIGMENTS = ['#f2efe6', '#efe0a8', '#e8c23a', '#d99a1c', '#c9771f', '#b9532a', '#a83324', '#8d1f22', '#6f1b2c', '#7a2f5a', '#5a2f6b', '#3a3478', '#1f3f93', '#1f5fa8', '#2f86a8', '#2f8a86', '#2c7a58', '#4f8238', '#7f9238', '#8c7a3c', '#7a5a34', '#5e3c26', '#3f2c22', '#262322'];
  for (let row = 0; row < 5; row++) for (let i = 0; i < 28; i++) {
    const side = i < 14 ? 0 : 1, x = 0.75 + side * 2.88 + (i % 14) * 0.198 + (rnd() - 0.5) * 0.02;
    if (rnd() < 0.07) continue;
    const at = (row * 28 + i) / 140 * (PIGMENTS.length - 1), a = new THREE.Color(PIGMENTS[Math.floor(at)]), c = a.lerp(new THREE.Color(PIGMENTS[Math.min(PIGMENTS.length - 1, Math.floor(at) + 1)]), at % 1);
    c.offsetHSL(0, 0, (rnd() - 0.5) * 0.05);
    const y = 0.925 + row * 0.36, h = 0.15 + 0.035 * ((i * 7 + row) % 3) + rnd() * 0.02, fill = h * (0.25 + rnd() * 0.65);
    k.rod(0.074, fill, x, y + fill / 2, 10.87, X.gloss, `#${c.getHexString()}`, 0.074, compact ? 12 : 18);
    k.rod(0.075, h - fill, x, y + fill + (h - fill) / 2, 10.87, X.gloss, '#aeb6b2', 0.070, compact ? 12 : 18);
    k.rod(0.062, 0.026, x, y + h + 0.011, 10.87, X.matte, '#c9b48c', 0.06, compact ? 12 : 18);
    k.box(0.075, 0.045, 0.001, x, y + 0.07, 10.8705 - 0.0755, X.matte, '#efe9da');
  }
  // On the counter under them: mortar, slab with paint, bowls
  k.lathe([[0, 0], [0.05, 0], [0.09, 0.05], [0.1, 0.09], [0.09, 0.09], [0.07, 0.045], [0, 0.02]], 1.5, 0.88, 10.58, X.matte, '#e8e4da');
  k.tube([[1.5, 0.93, 10.58], [1.6, 1.06, 10.5]], 0.014, X.matte, '#e8e4da', false);
  k.box(0.5, 0.018, 0.34, 2.4, 0.889, 10.58, X.gloss, '#c9d2d0', 0.004);
  ([['#1f3f93', -0.12, 0.02], ['#d99a1c', 0.02, -0.05], ['#a83324', 0.13, 0.04]] as Array<[string, number, number]>).forEach(([c, x, z]) => k.put(new THREE.SphereGeometry(0.035, 16, 8).scale(1.2, 0.18, 0.9), X.gloss, c, new THREE.Matrix4().setPosition(2.4 + x, 0.9, 10.58 + z)));
  for (let i = 0; i < 5; i++) k.lathe([[0, 0], [0.03, 0], [0.05, 0.035], [0.046, 0.035], [0.027, 0.006], [0, 0.006]], 4.0 + i * 0.16, 0.88, 10.56 + (i % 2) * 0.09, X.gloss, ['#f1eee6', '#dfe6e4', '#f1eee6', '#c9b79a', '#f1eee6'][i], 20);
  // Big table: a painting face down with its stretcher, cushions, tools
  k.box(1.25, 0.035, 0.85, 3.55, 0.95, 7.35, X.cloth, '#cdbf9f', 0, 0.06);
  for (const [w, d, x, z] of [[1.25, 0.07, 0, -0.39], [1.25, 0.07, 0, 0.39], [0.07, 0.72, -0.59, 0], [0.07, 0.72, 0.59, 0], [0.06, 0.72, 0, 0]]) k.box(w, 0.03, d, 3.55 + x + z * 0.06, 0.982, 7.35 + z - x * 0.06, S.wood, 0xf0d9b4, 0.004, 0.06);
  for (const [x, z] of [[2.72, 6.95], [4.75, 7.7]]) k.box(0.24, 0.07, 0.24, x, 0.965, z, X.cloth, '#4c5f66', 0.03, x);
  k.box(0.34, 0.012, 0.2, 4.62, 0.937, 7.05, X.cloth, '#8f4a35', 0.004, 0.2);
  for (let i = 0; i < 6; i++) k.tube([[4.5 + i * 0.045, 0.947, 6.98 + i * 0.008], [4.53 + i * 0.045, 0.947, 7.13 + i * 0.008]], 0.004, i % 2 ? S.steel : S.wood, i % 2 ? 0xd4d4d0 : 0xc99a5c, false);
  // Someone was here a moment ago: notes half written, cotton wool, coffee kept well away from the picture
  k.box(0.40, 0.012, 0.28, 2.98, 0.937, 7.62, X.cloth, '#2f3d47', 0.004, -0.25);
  for (const s of [-1, 1]) k.box(0.185, 0.008, 0.262, 2.98 + s * 0.094, 0.946, 7.62 + s * 0.024, X.matte, '#efe9da', 0.003, -0.25);
  for (let i = 0; i < 9; i++) k.box(0.12 - (i % 4) * 0.018, 0.0006, 0.003, 2.885, 0.9505, 7.51 + i * 0.022, S.dark, 0x4a4f58, 0, -0.25);
  k.tube([[3.02, 0.955, 7.6], [3.13, 0.957, 7.68]], 0.004, X.gloss, '#a3392c', false);
  k.lathe([[0, 0], [0.032, 0], [0.04, 0.085], [0.036, 0.085], [0.03, 0.01], [0.034, 0.062], [0, 0.062]], 4.86, 0.93, 6.9, X.gloss, '#e9e4d8');
  k.tube([[4.898, 0.995, 6.9], [4.925, 0.985, 6.9], [4.92, 0.955, 6.9], [4.893, 0.95, 6.9]], 0.005, X.gloss, '#e9e4d8');
  k.lathe([[0, 0], [0.05, 0], [0.052, 0.1], [0.046, 0.105], [0, 0.08]], 4.35, 0.93, 7.78, X.gloss, '#c8d2d0');
  for (let i = 0; i < 9; i++) k.put(new THREE.SphereGeometry(0.022, 10, 8), X.cloth, '#f4f1ea', new THREE.Matrix4().setPosition(4.35 + Math.cos(i * 2.4) * 0.026, 1.03 + (i % 3) * 0.014, 7.78 + Math.sin(i * 2.4) * 0.026));
  for (let i = 0; i < 7; i++) k.tube([[4.12 + rnd() * 0.12, 0.934, 7.72 + rnd() * 0.12], [4.2 + rnd() * 0.12, 0.934, 7.6 + rnd() * 0.14]], 0.0022, S.wood, 0xe9d6b0, false);
  // Subtle dried paint smudges tucked cleanly under the easel tray
  for (let i = 0; i < 8; i++) { const r2 = 0.009 + rnd() * 0.018; k.put(new THREE.CircleGeometry(r2, 12).rotateX(-Math.PI / 2).scale(1.25, 1, 0.7 + rnd() * 0.45), X.matte, ['#6d6558', '#7a6848', '#5e564e', '#847b6c'][i % 4], new THREE.Matrix4().setPosition(0.92 + rnd() * 0.52, 0.0025, E.z - 0.52 + rnd() * 1.05)); }
  // On the plan chest a picture is being packed: tissue half folded over it, gloves on top, the condition report
  k.box(0.86, 0.035, 0.66, 11.4, 0.975, 8.38, S.wood, 0x9a6a3a, 0.004, 0.08);
  k.box(0.76, 0.004, 0.56, 11.4, 0.9935, 8.38, X.cloth, '#d8cdb6', 0, 0.08);
  {
    const g = new THREE.PlaneGeometry(0.62, 0.86, 22, 26).rotateX(-Math.PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), edge = Math.max(0, Math.abs(z) - 0.34); p.setY(i, 0.012 + 0.009 * Math.sin(x * 31 + z * 9) * Math.sin(z * 23 - x * 6) - edge * edge * 3.2 + 0.05 * Math.exp(-((x - 0.29) ** 2) * 900)); }
    g.computeVertexNormals();
    k.put(g, X.cloth, '#f2efe8', new THREE.Matrix4().makeRotationY(0.12).setPosition(11.14, 0.998, 8.4));
  }
  for (const [x, z, a] of [[11.62, 8.3, 0.5], [11.68, 8.44, 0.95]]) {
    const m = new THREE.Matrix4().makeRotationY(a).setPosition(x, 1.004, z);
    k.put(new RoundedBoxGeometry(0.1, 0.014, 0.085, 2, 0.006), X.cloth, '#f7f5f0', m);
    for (let f1 = 0; f1 < 4; f1++) k.put(new THREE.CapsuleGeometry(0.0095, 0.055 + (f1 % 3) * 0.008, 3, 8).rotateZ(Math.PI / 2).translate(0.078, 0, -0.031 + f1 * 0.0205), X.cloth, '#f7f5f0', m);
    k.put(new THREE.CapsuleGeometry(0.0095, 0.035, 3, 8).rotateZ(Math.PI / 2).rotateY(0.9).translate(0.02, 0, -0.056), X.cloth, '#f7f5f0', m);
  }
  k.box(0.24, 0.008, 0.33, 10.2, 0.96, 8.42, S.wood, 0x8a5f38, 0.003, -0.35);
  k.box(0.21, 0.003, 0.29, 10.2, 0.966, 8.425, X.matte, '#f1ede2', 0, -0.35);
  k.box(0.08, 0.014, 0.022, 10.25, 0.97, 8.29, S.steel, 0xb9bbbb, 0.004, -0.35);
  k.tube([[10.36, 0.963, 8.3], [10.4, 0.963, 8.43]], 0.004, X.gloss, '#23333c', false);
  // Trolley with solvents, stool, extraction arms from the ceiling
  for (const y of [0.18, 0.5, 0.8]) { k.box(0.6, 0.02, 0.4, 2.15, y, 7.4, S.steel, 0xe9e6de, 0.006); }
  for (const [x, z] of [[1.87, 7.22], [2.43, 7.22], [1.87, 7.58], [2.43, 7.58]]) { k.rod(0.012, 0.86, x, 0.47, z, S.steel, 0xc3c5c4); k.rod(0.03, 0.05, x, 0.03, z, X.matte, '#222222'); }
  for (let i = 0; i < 7; i++) { const x = 1.96 + (i % 4) * 0.125, z = 7.32 + Math.floor(i / 4) * 0.14, h = 0.14 + (i % 3) * 0.03; k.lathe([[0, 0], [0.034, 0], [0.034, h * 0.7], [0.014, h * 0.85], [0.014, h], [0, h]], x, 0.81, z, X.gloss, ['#6a3f1a', '#d9e2e0', '#6a3f1a', '#8fa8a4'][i % 4], 18); }
  k.lathe([[0, 0], [0.18, 0], [0.185, 0.03], [0.17, 0.06], [0, 0.065]], 1.95, 0.5, E.z - 0.95, X.gloss, '#2b2d30', 28);
  k.rod(0.022, 0.4, 1.95, 0.3, E.z - 0.95, S.steel, 0xb9bbbb);
  for (let i = 0; i < 5; i++) { const a = i * 1.2566; k.tube([[1.95, 0.12, E.z - 0.95], [1.95 + Math.cos(a) * 0.24, 0.06, E.z - 0.95 + Math.sin(a) * 0.24]], 0.014, S.steel, 0xb9bbbb, false); k.rod(0.024, 0.045, 1.95 + Math.cos(a) * 0.24, 0.024, E.z - 0.95 + Math.sin(a) * 0.24, X.matte, '#222222'); }
  for (const [x, z, tx, ty, tz] of [[3.4, 5.9, 2.0, 2.2, 6.0], [5.6, 6.4, 4.6, 1.75, 7.2]] as Array<[number, number, number, number, number]>) {
    k.rod(0.09, 0.3, x, 4.05, z, S.steel, 0xe9e6de);
    k.tube([[x, 3.95, z], [(x + tx) / 2 + 0.35, 3.1, (z + tz) / 2], [tx + 0.15, ty + 0.55, tz], [tx, ty + 0.12, tz]], 0.055, S.steel, 0xe9e6de);
    k.put(new THREE.CylinderGeometry(0.06, 0.17, 0.16, 28, 1, true), S.dark, 0x3a3e44, new THREE.Matrix4().setPosition(tx, ty + 0.05, tz));
    k.put(new THREE.TorusGeometry(0.17, 0.008, 8, 28).rotateX(Math.PI / 2), S.steel, 0x9aa0a6, new THREE.Matrix4().setPosition(tx, ty - 0.03, tz));
  }
  // An apron and a coat on hooks by the glass wall
  for (const [z, c] of [[1.75, '#e9e7e0'], [2.15, '#33454c']] as Array<[number, string]>) {
    const g = new THREE.PlaneGeometry(0.44, 1.05, 14, 18), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), t = 0.5 - y / 1.05, pinch = 0.18 + 0.82 * Math.min(1, t * 2.2); p.setXYZ(i, x * pinch, y, 0.03 + 0.03 * Math.sin(x * 38 + t * 3) * (0.3 + t) + 0.03 * t); }
    g.computeVertexNormals();
    k.put(g, X.cloth, c, face(-Math.PI / 2, PARTITION - 0.05, 1.28, z));
    k.rod(0.008, 0.06, PARTITION - 0.06, 1.82, z, S.steel, 0xb9bbbb);
  }
  // Fire extinguisher, bin, clock
  k.lathe([[0, 0], [0.075, 0], [0.08, 0.03], [0.08, 0.42], [0.05, 0.5], [0.02, 0.52], [0.02, 0.57], [0, 0.57]], 21.8, 0.12, 9.6, X.gloss, '#a9201c');
  k.lathe([[0, 0], [0.14, 0], [0.17, 0.36], [0.16, 0.36], [0.13, 0.02]], 5.2, 0, 1.05, S.dark, 0x35383b);
  const things = new THREE.Mesh(k.build(), thingMat);

  // ── Sliding racks with studies ──────────────────────────────────────────────────────────────
  const cols = 8, rows = 5, cellPx = compact ? 256 : 512;
  const works = Array.from({ length: cols * rows }, (_, i) => collection[(i * 37 + 9) % collection.length]);
  const board = document.createElement('canvas');
  board.width = cols * cellPx; board.height = rows * cellPx;
  const ink = board.getContext('2d')!;
  ink.fillStyle = '#b8ad98'; ink.fillRect(0, 0, board.width, board.height);
  const studyTex = track(new THREE.CanvasTexture(board));
  studyTex.colorSpace = THREE.SRGBColorSpace; studyTex.anisotropy = 4;
  uniforms.tStudies.value = studyTex;
  const pictures = works.map((art, i) => new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => { ink.drawImage(img, (i % cols) * cellPx, Math.floor(i / cols) * cellPx, cellPx, cellPx); resolve(); };
    img.onerror = () => resolve();
    img.src = assetUrl(art.thumb ?? art.src);
  }));
  waiting.push(Promise.all(pictures).then(() => { if (!gone) studyTex.needsUpdate = true; }));

  const studyMat = track(new THREE.ShaderMaterial({
    uniforms, vertexShader: `attribute vec4 aStudy; varying vec4 vStudy;\n${VERTEX.replace('void main() {', 'void main() { vStudy = aStudy;')}`,
    fragmentShader: /* glsl */ `${SHARED_GLSL}${HEAD}
      uniform sampler2D tStudies, tLabels; varying vec4 vStudy;
      const vec2 CELL = vec2( ${f(1 / cols)}, ${f(1 / rows)} );
      vec3 look( vec2 uv ) { vec2 q = clamp( uv, 0.012, 0.988 ); return texture2D( tStudies, ( vStudy.xy + q ) * CELL ).rgb; }
      float tone( vec2 uv ) { return sqrt( dot( look( uv ), vec3( 0.3, 0.59, 0.11 ) ) ); }
      void main() {
        int kind = int( vKind + 0.05 ); float dist = distance( cameraPosition, vP + vec3( ${f(DEPOT.x)}, ${f(DEPOT.y)}, ${f(DEPOT.z)} ) );
        vec3 n = normalize( vN ); vec2 fin, lean; vec3 c;
        if ( kind < 20 ) { c = surface( kind, 0.15, vTint, vP, n, vUv, dist, fin, lean ); if ( kind == ${EXTRA.label} ) c = texture2D( tLabels, vUv ).rgb; }
        else {
          // A study after the finished work: vStudy = cell, crop, sort
          fin = vec2( 0.0, 0.3 ); lean = vec2( 0.0 );
          vec2 size = vTint.xy, m = vUv * size; // metres on the sheet
          float sort = floor( vStudy.w ), rim = min( min( m.x, m.y ), min( size.x - m.x, size.y - m.y ) );
          float aspect = size.x / size.y; vec2 crop = aspect > 1.0 ? vec2( 1.0, 1.0 / aspect ) : vec2( aspect, 1.0 );
          vec2 uv = ( vUv - 0.5 ) * crop * vStudy.z + 0.5;
          vec2 wob = ( texture2D( tNoise, m * 1.9 + vStudy.xy ).rg - 0.5 ) * 0.014;
          float grain = texture2D( tNoise, m * 21.0 ).g, coarse = texture2D( tNoise, m * 6.0 ).r;
          float margin = smoothstep( 0.03, 0.036, rim + ( texture2D( tNoise, m * 3.0 ).b - 0.5 ) * 0.012 );
          if ( sort < 2.5 ) {
            vec3 paper = sort < 0.5 ? vec3( 0.64, 0.565, 0.44 ) : sort < 1.5 ? vec3( 0.80, 0.755, 0.66 ) : vec3( 0.47, 0.50, 0.50 );
            paper *= 0.94 + 0.10 * coarse;
            float e = 0.0035 * vStudy.z + 0.0015, t0 = tone( uv + wob );
            float gx = tone( uv + wob + vec2( e, 0.0 ) ) - tone( uv + wob - vec2( e, 0.0 ) ), gy = tone( uv + wob + vec2( 0.0, e ) ) - tone( uv + wob - vec2( 0.0, e ) );
            float line = smoothstep( 0.05, 0.26, length( vec2( gx, gy ) ) );
            // Hatching follows the hand: one slope, closer where it is darker
            float dark = 1.0 - smoothstep( 0.12, 0.62, t0 ), far = smoothstep( 1.5, 5.0, dist );
            // Each patch of shade is laid down in one go, at its own slope and pressure
            vec2 pid = floor( m * 5.5 + ( texture2D( tNoise, m * 1.1 ).rg - 0.5 ) * 3.0 );
            float turn = -0.95 + ( hash( pid + vStudy.xy ) - 0.5 ) * 0.9, press = 0.65 + 0.5 * hash( pid + 3.0 );
            float along = m.x * cos( turn ) + m.y * sin( turn ), across = -m.x * sin( turn ) + m.y * cos( turn );
            float hand = texture2D( tNoise, vec2( across * 3.0, along * 0.7 ) + pid * 0.37 ).r - 0.5;
            float stroke = abs( fract( across * 118.0 + hand * 2.2 ) - 0.5 ) * 2.0;
            float hatch = smoothstep( 1.0 - dark * 0.8, 1.25 - dark * 0.55, stroke * ( 0.75 + 0.5 * grain ) ) * press;
            hatch = mix( hatch, dark * 0.42 * press, max( far, smoothstep( 0.3, 0.8, fwidth( across * 118.0 ) ) ) );
            float smudge = dark * 0.26 * ( 0.6 + 0.8 * coarse ); // rubbed in with a finger
            float mark = clamp( line * ( 0.55 + 0.6 * grain ) + hatch * 0.6 + smudge, 0.0, 1.0 ) * margin;
            vec3 pen = sort < 0.5 ? vec3( 0.045, 0.04, 0.036 ) : sort < 1.5 ? vec3( 0.23, 0.095, 0.035 ) : vec3( 0.05, 0.055, 0.06 );
            c = mix( paper, pen, mark * 0.88 );
            if ( sort > 1.5 ) c = mix( c, vec3( 0.86, 0.85, 0.80 ), smoothstep( 0.62, 0.86, t0 ) * margin * ( 0.55 + 0.4 * grain ) ); // white chalk
            if ( sort > 0.5 && sort < 1.5 ) c = mix( c, c * vec3( 0.62, 0.42, 0.27 ), smoothstep( 0.55, 0.2, t0 + ( coarse - 0.5 ) * 0.2 ) * margin * 0.6 );
          } else if ( sort < 3.5 ) {
            // Colour sketch in broad dabs
            vec2 g = m * 38.0, id = floor( g + ( texture2D( tNoise, m * 3.0 ).rg - 0.5 ) * 2.4 );
            vec2 at = ( ( id + 0.5 ) / 38.0 / size - 0.5 ) * crop * vStudy.z + 0.5;
            vec3 dab = mix( look( at ), look( uv + wob * 1.6 ), 0.42 );
            c = mix( vec3( 0.60, 0.53, 0.42 ), dab * ( 0.86 + 0.3 * grain ), margin * step( 0.18, coarse + hash( id ) * 0.4 ) );
            lean = ( texture2D( tNoise, m * vec2( 9.0, 4.0 ) + hash( id ) ).rg - 0.5 ) * 0.35; fin = vec2( 0.4, 0.3 );
          } else c = mix( vec3( 0.74, 0.69, 0.58 ) * ( 0.9 + 0.1 * grain ), look( uv ), smoothstep( 0.0, 0.003, rim - 0.012 ) );
        }
        ${TILT}
        gl_FragColor = vec4( finish( c, air( vP + n * 0.12, N ) * ( 1.0 + lean.x - lean.y ), N, fin, 0.7 ), 1.0 );
      }`,
  }));
  const meshMat = track(new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    fragmentShader: /* glsl */ `${SHARED_GLSL}${HEAD}
      void main() {
        // Expanded metal, 40 mm; where a hole is smaller than a pixel only its share of the light is left
        vec2 q = vec2( vP.z + vP.y * 0.58, vP.z - vP.y * 0.58 ) / 0.056; vec2 e = abs( fract( q ) - 0.5 );
        float w = max( fwidth( q.x ), fwidth( q.y ) ), wire = smoothstep( 0.075 + w, 0.075 - w * 0.5, min( 0.5 - e.x, 0.5 - e.y ) );
        float a = mix( wire, 0.30, smoothstep( 0.25, 0.75, w ) );
        vec3 n = normalize( gl_FrontFacing ? vN : -vN );
        gl_FragColor = vec4( vec3( 0.66, 0.65, 0.61 ) * lamplight( air( vP, n ) ), a );
      }`,
  }));
  const racks: Array<{ root: THREE.Group; grid: THREE.Mesh; handle: THREE.Mesh; z: number }> = [];
  const studies: THREE.Mesh[] = [];
  const hidden = track(new THREE.MeshBasicMaterial({ visible: false }));
  const handleGeo = track(new THREE.BoxGeometry(0.46, 3.2, RACK.out + 0.65)), unit = track(new THREE.PlaneGeometry(1, 1));
  const depth = RACK.z1 - RACK.z0, tall = RACK.y1 - RACK.y0;
  const gridGeo = track(new THREE.PlaneGeometry(depth, tall).rotateY(Math.PI / 2));
  for (const [name, n] of [['aKind', 1], ['aTint', 3], ['aTexel', 2]] as Array<[string, number]>) gridGeo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(4 * n), n));
  // Four hangings, each filling a side of 3.4 by 3.15 m: middle along the rack, middle height, width, height
  const HANGS: Array<Array<[number, number, number, number]>> = [
    [[0.75, 2.35, 1.1, 1.1], [2.1, 2.45, 1.2, 0.86], [2.98, 2.3, 0.44, 0.62], [0.55, 0.98, 0.72, 0.96], [1.6, 1.0, 1.02, 1.02], [2.72, 1.08, 0.92, 1.2]],
    [[1.05, 2.0, 1.7, 1.7], [2.55, 2.5, 1.0, 0.8], [2.3, 1.5, 0.56, 0.76], [2.98, 1.5, 0.52, 0.7], [0.6, 0.62, 0.72, 0.56], [1.5, 0.64, 0.8, 0.6], [2.62, 0.62, 0.96, 0.6]],
    [[0.6, 2.4, 0.8, 1.06], [1.55, 2.4, 0.8, 1.06], [2.6, 2.4, 1.0, 1.0], [0.95, 1.05, 1.4, 1.1], [2.42, 1.02, 1.2, 1.2]],
    [[1.7, 2.32, 2.0, 1.2], [0.36, 2.32, 0.46, 0.64], [3.04, 2.32, 0.46, 0.64], [0.62, 1.0, 0.86, 0.86], [1.7, 1.0, 0.9, 1.16], [2.78, 1.0, 0.86, 0.86]],
  ];
  for (let i = 0; i < RACK.count; i++) {
    const root = new THREE.Group();
    root.position.set(RACK.x(i), 0, RACK.z0);
    const r = kit();
    const studyData: number[][] = [];
    const steel = (w: number, h: number, d: number, x: number, y: number, z: number) => { r.box(w, h, d, x, y, z, S.steel, 0xe4e2da); studyData.push([0, 0, 1, 0]); };
    for (const z of [0, depth]) steel(0.035, tall + 0.05, 0.035, 0, RACK.y0 + tall / 2, z);
    for (const y of [RACK.y0, RACK.y0 + tall / 2, RACK.y1]) steel(0.03, 0.035, depth, 0, y, depth / 2);
    for (const z of [0.3, depth - 0.3]) { steel(0.028, 0.14, 0.1, 0, 0.09, z); steel(0.02, 0.1, 0.06, 0, 3.39, z); }
    steel(0.02, 0.4, 0.03, 0, 1.1, depth + 0.06);
    r.put(card(cell(i), 0.15, 0.15), X.label, 0xffffff, face(0, 0, 1.62, depth + 0.021)); studyData.push([0, 0, 1, 0]);
    r.box(0.16, 0.16, 0.004, 0, 1.62, depth + 0.018, S.dark, 0x26343a); studyData.push([0, 0, 1, 0]);
    for (const side of [-1, 1]) {
      HANGS[(i + (side > 0 ? 2 : 0) + Math.floor(i / 4)) % 4].forEach(([z, y, w, h], q) => {
        const pick = (i * 5 + q * 3 + (side > 0 ? 17 : 0)) % works.length;
        const sort = [0, 3, 1, 4, 2, 0, 3][(q + i * 2 + (side > 0 ? 3 : 0)) % 7];
        // From behind one sees linen on its stretcher and the label of the inventory
        const piece = (depthX: number, bh: number, bw: number, off: number, by: number, bz: number, kind: number, c: number | string) => { r.box(depthX, bh, bw, side * off, by, bz, kind, c); studyData.push([0, 0, 1, 0]); };
        const bar = sort > 3.5 ? 0x9a6a3a : 0xcdb48c;
        piece(0.012, h, w, 0.037, y, z, X.cloth, ['#cbbfa6', '#b9ab8e', '#d6ccb6'][(i + q) % 3]);
        for (const e of [-1, 1]) { piece(0.014, h, 0.04, 0.025, y, z + e * (w / 2 - 0.02), S.wood, bar); piece(0.014, 0.04, w - 0.08, 0.025, y + e * (h / 2 - 0.02), z, S.wood, bar); }
        if (w > 0.85) piece(0.012, h - 0.08, 0.035, 0.026, y, z, S.wood, bar);
        piece(0.002, 0.055, 0.085, 0.03, y + h * 0.28, z - w * 0.22, X.matte, '#ece6d6');
        r.put(new THREE.PlaneGeometry(w, h), 20, 0xffffff, face(side * Math.PI / 2, side * 0.0445, y, z));
        // the tint carries the size of the sheet in metres
        const tint = r.parts[r.parts.length - 1].attributes.aTint as THREE.BufferAttribute;
        for (let v = 0; v < tint.count; v++) tint.setXYZ(v, w, h, 0);
        studyData.push([pick % cols, rows - 1 - Math.floor(pick / cols), sort > 3.5 ? 1 : 0.62 + 0.38 * (((i + q) * 7) % 5) / 4, sort + 0.02]);
        const target = new THREE.Mesh(unit, hidden);
        target.scale.set(w, h, 1); target.rotation.y = side * Math.PI / 2; target.position.set(side * 0.05, y, z);
        target.userData.art = works[pick]; target.userData.rack = i;
        root.add(target); studies.push(target);
      });
    }
    const counts = r.parts.map((p) => p.attributes.position.count), data = new Float32Array(counts.reduce((a, b) => a + b, 0) * 4);
    let at = 0;
    counts.forEach((n, q) => { for (let v = 0; v < n; v++) data.set(studyData[q], (at + v) * 4); at += n; });
    const g = r.build();
    g.setAttribute('aStudy', new THREE.BufferAttribute(data, 4));
    const hang = new THREE.Mesh(g, studyMat), grid = new THREE.Mesh(gridGeo, meshMat);
    grid.position.set(0, RACK.y0 + tall / 2, depth / 2);
    const handle = new THREE.Mesh(handleGeo, hidden);
    handle.position.set(0, 1.7, depth - RACK.out * 0.45);
    root.add(hang, grid, handle);
    group.add(root);
    racks.push({ root, grid, handle, z: 0 });
  }

  // ── The painting under examination ──────────────────────────────────────────────────────────
  const day = Math.floor(Date.now() / 864e5), subject = collection[(day * 73 + 111) % collection.length];
  load(subject.src, true, (t) => { uniforms.tWork.value = t; });
  const canvasGeo = track(new THREE.PlaneGeometry(E.size, E.size));
  for (const [name, n] of [['aKind', 1], ['aTint', 3], ['aTexel', 2]] as Array<[string, number]>) canvasGeo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(4 * n), n));
  const painting = new THREE.Mesh(canvasGeo, track(new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX,
    fragmentShader: /* glsl */ `${SHARED_GLSL}${HEAD}
      uniform sampler2D tWork;
      float grey( vec2 uv ) { return sqrt( dot( texture2D( tWork, uv ).rgb, vec3( 0.3, 0.59, 0.11 ) ) ); }
      // Paint lies thicker in the lights; under it the weave, over it the cracks of age
      float cracks( vec2 m ) {
        vec2 w = m * 17.0 + ( texture2D( tNoise, m * 2.1 ).rg - 0.5 ) * 1.6, id = floor( w ), best = vec2( 9.0 );
        for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) { vec2 g = id + vec2( i, j ); vec2 q = g + vec2( hash( g ), hash( g + 7.3 ) ) - w; float d = dot( q, q ); if ( d < best.x ) best = vec2( d, best.x ); else best.y = min( best.y, d ); }
        return smoothstep( 0.05, 0.0, sqrt( best.y ) - sqrt( best.x ) );
      }
      float relief( vec2 uv, float near ) {
        vec2 m = uv * ${f(E.size)};
        float h = grey( uv ) * 0.55 + textureLod( tWork, uv, 0.0 ).g * 0.35 + texture2D( tNoise, m * vec2( 7.0, 3.0 ) ).r * 0.28;
        h += ( sin( m.x * 2100.0 ) * sin( m.y * 2100.0 ) ) * 0.05 * near;
        return h - cracks( m ) * 0.35;
      }
      void main() {
        vec3 n = normalize( vN ); vec3 V = cameraPosition - vP - vec3( ${f(DEPOT.x)}, ${f(DEPOT.y)}, ${f(DEPOT.z)} ); float dist = length( V ); V /= dist;
        vec3 paint = texture2D( tWork, vUv ).rgb; vec2 m = vUv * ${f(E.size)};
        float near = 1.0 - smoothstep( 0.6, 1.6, dist ), e = max( 0.0009, dist * 0.0007 ), h = relief( vUv, near );
        vec2 slope = vec2( relief( vUv + vec2( e, 0.0 ), near ) - h, relief( vUv + vec2( 0.0, e ), near ) - h ) / e * 0.0040;
        vec2 light = air( vP + n * 0.1, n );
        vec3 col = paint * lamplight( light ) * ( 1.0 - 0.35 * clamp( slope.y - slope.x * 0.3, -1.0, 1.0 ) );
        // Raking lamp from the left: crisp grazing impasto ridges, canvas weave, craquelure & beam falloff
        float reach = pow( clamp( 1.12 - vUv.x * 0.78, 0.0, 1.0 ), 1.85 );
        float reliefSlope = slope.x * 5.2;
        float graze = clamp( 0.30 - reliefSlope * 0.78, 0.0, 1.45 ) * reach;
        float ridgeHighlight = smoothstep( 0.12, 0.80, -reliefSlope ) * reach;
        float troughShadow = smoothstep( 0.08, 0.76, reliefSlope ) * reach;
        vec3 flat3 = mix( paint, vec3( dot( paint, vec3( 0.3, 0.59, 0.11 ) ) + 0.03 ), 0.42 );
        vec3 raked = flat3 * ( 0.14 + 2.55 * graze ) * ( 1.0 - 0.58 * troughShadow ) + vec3( 0.17, 0.125, 0.072 ) * ridgeHighlight;
        col = mix( col, raked * vec3( 1.05, 0.91, 0.74 ), uMode.x );
        // Ultraviolet: old varnish glows, whatever was painted over it later stays dark
        float varnish = 0.55 + 0.45 * texture2D( tNoise, m * vec2( 0.5, 1.3 ) + 0.2 ).r, patches = 0.0;
        for ( int i = 0; i < 7; i ++ ) { // fills along an old tear, and a few spots
          float k = float( i ); vec2 at = i < 4 ? vec2( 0.86 + k * 0.085, 0.92 - k * 0.11 ) : vec2( 0.22 + 0.41 * ( k - 4.0 ), 0.35 + 0.30 * hash( vec2( k, 2.0 ) ) );
          float size = i < 4 ? 0.055 : 0.022 + 0.02 * hash( vec2( k, 5.0 ) );
          patches = max( patches, smoothstep( size, size * 0.55, length( ( m - at ) * vec2( 1.0, 0.8 ) ) + ( texture2D( tNoise, m * 2.6 ).r - 0.5 ) * 0.09 ) );
        }
        float tone = grey( vUv );
        vec3 glow = vec3( 0.13, 0.36, 0.25 ) * varnish * ( 0.22 + 1.05 * tone ) + vec3( 0.40, 0.42, 0.55 ) * tone * tone * tone * 0.6 + paint * vec3( 0.32, 0.10, 0.12 );
        glow = mix( glow, vec3( 0.035, 0.012, 0.10 ), patches * 0.88 ) * ( 1.0 - 0.45 * cracks( m ) );
        col = mix( col, glow * 0.85, uMode.y );
        // Infrared: the drawing under the paint, with a grid and lines the painter moved
        if ( uMode.z > 0.001 ) {
          vec2 w = ( texture2D( tNoise, m * 1.3 ).rg - 0.5 ) * 0.008; float d = 0.0032;
          float gx = grey( vUv + w + vec2( d, 0.0 ) ) - grey( vUv + w - vec2( d, 0.0 ) ), gy = grey( vUv + w + vec2( 0.0, d ) ) - grey( vUv + w - vec2( 0.0, d ) );
          vec2 w2 = w + vec2( 0.016, -0.011 ); float g2 = length( vec2( grey( vUv + w2 + vec2( d, 0.0 ) ) - grey( vUv + w2 - vec2( d, 0.0 ) ), grey( vUv + w2 + vec2( 0.0, d ) ) - grey( vUv + w2 - vec2( 0.0, d ) ) ) );
          float line = smoothstep( 0.06, 0.30, length( vec2( gx, gy ) ) ), moved = smoothstep( 0.16, 0.42, g2 ) * smoothstep( 0.5, 0.7, texture2D( tNoise, m * 0.8 + 0.5 ).r );
          vec2 sq = abs( fract( vUv * 6.0 ) - 0.5 ); float ruled = smoothstep( 0.4965, 0.4985, max( sq.x, sq.y ) );
          float ir = 0.24 + 0.58 * smoothstep( 0.10, 0.85, 0.7 * grey( vUv ) + 0.3 * dot( textureLod( tWork, vUv, 5.0 ).rgb, vec3( 0.7, 0.3, 0.0 ) ) ) + 0.07 * texture2D( tNoise, m * 11.0 ).r;
          ir *= 1.0 - 0.78 * clamp( line * ( 0.7 + 0.5 * texture2D( tNoise, m * 19.0 ).g ) + moved * 0.35 + ruled * 0.22, 0.0, 1.0 );
          col = mix( col, vec3( ir ) * vec3( 0.93, 0.98, 1.0 ) * 0.66, uMode.z );
        }
        vec3 R = reflect( -V, normalize( n + vec3( 0.0, slope.y, -slope.x ) * 0.03 ) );
        col += strips( vP, R, 0.12 ) * 0.03;
        gl_FragColor = vec4( col, 1.0 );
      }`,
  })));
  painting.rotation.set(0, Math.PI / 2, 0);
  const easelTop = new THREE.Group();
  easelTop.position.set(E.x, E.y, E.z);
  easelTop.rotation.z = E.lean * 0.6; // tips back towards the wall
  const back = kit();
  back.box(0.035, E.size, E.size, -0.019, 0, 0, S.wood, 0xe8cfa6);
  easelTop.add(painting, new THREE.Mesh(back.build(), thingMat));
  group.add(easelTop);

  // ── Glass of the studio wall ────────────────────────────────────────────────────────────────
  const panes: THREE.BufferGeometry[] = [];
  for (const [z0, z1] of [[0.05, 1.275], [1.325, 2.595], [2.645, 3.925], [6.475, 7.0], [7.4, 8.575], [8.625, 9.775], [9.825, 10.95]]) for (const [y0, y1] of [[0.07, 2.5], [2.55, 3.95]]) panes.push(new THREE.PlaneGeometry(z1 - z0, y1 - y0).rotateY(Math.PI / 2).translate(PARTITION, (y0 + y1) / 2, (z0 + z1) / 2));
  panes.push(new THREE.PlaneGeometry(2.45, 1.4).rotateY(Math.PI / 2).translate(PARTITION, 3.25, 5.2));
  const paneGeo = track(mergeGeometries(panes, false)!);
  panes.forEach((g) => g.dispose());
  const vertices = paneGeo.attributes.position.count;
  for (const [name, n] of [['aKind', 1], ['aTint', 3], ['aTexel', 2]] as Array<[string, number]>) paneGeo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(vertices * n), n));
  const glass = new THREE.Mesh(paneGeo, track(new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    fragmentShader: /* glsl */ `${SHARED_GLSL}${HEAD}
      void main() {
        vec3 V = normalize( cameraPosition - vP - vec3( ${f(DEPOT.x)}, ${f(DEPOT.y)}, ${f(DEPOT.z)} ) ), n = normalize( gl_FrontFacing ? vN : -vN ), R = reflect( -V, n );
        float F = 0.068 + 0.932 * pow( 1.0 - clamp( dot( n, V ), 0.0, 1.0 ), 5.0 ); F = 2.0 * F / ( 1.0 + F );
        vec3 p = vP + R * 2.5;
        vec3 tint = vec3( 0.74, 0.82, 0.85 ) * 0.045;
        gl_FragColor = vec4( F * ( lamplight( air( p, -R ) ) * 0.34 + strips( vP, R, 0.004 ) ) + tint, max( F, 0.055 ) );
      }`,
  })));
  glass.renderOrder = 6;
  group.add(room, things, glass);
  group.traverse((o) => { o.userData.skipGTAO = o.userData.skipLakeReflector = o.userData.skipReflector = o.userData.sorted = true; });

  // ── What one can do here ────────────────────────────────────────────────────────────────────
  let out = -1, mode = 0;
  const wanted = [1, 1, 0, 0, 0]; // storage lamps, studio lamps, raking, ultraviolet, infrared
  const interactables: InteractiveTarget[] = racks.map((r, i) => ({
    id: `rack-${i}`, mesh: r.handle, title: `Gemäldegitter ${i + 1}`, getLabel: () => (out === i ? 'Zurückschieben' : 'Herausziehen'), maxDist: 4.2,
    onInteract: () => { out = out === i ? -1 : i; onSfx('door'); },
  }));
  const hit = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), hidden);
    m.position.set(x, y, z); group.add(m); return m;
  };
  interactables.push(
    { id: 'studio-light', mesh: hit(0.2, E.size, E.size, E.x, E.y, E.z), title: subject.title, getLabel: () => MODES[mode].next, maxDist: 4.6, onInteract: () => {
      mode = (mode + 1) % MODES.length;
      const [lamps, studio] = [[1, 1], [0.16, 0.025], [0.12, 0.0], [0.5, 0.35]][mode];
      wanted.splice(0, 5, lamps, studio, mode === 1 ? 1 : 0, mode === 2 ? 1 : 0, mode === 3 ? 1 : 0);
      onSfx('switch'); onNote(MODES[mode].note);
    } },
    { id: 'lift-up', mesh: hit(0.3, LIFT.h, LIFT.w + 0.9, DEPOT.w - 0.05, LIFT.h / 2, LIFT.z - 0.2), title: 'Lift', getLabel: () => 'Hinauf in die Eingangshalle', maxDist: 4, onInteract: onLift },
  );
  group.updateMatrixWorld(true);

  return {
    group, interactables, studies,
    ready: Promise.race([Promise.all(waiting).then(() => {}), new Promise<void>((r) => { setTimeout(r, 9000); })]),
    pulled: () => out,
    nudgeVisitor: (wx, wz, radius, dt) => {
      if (out < 0) return [wx, wz];
      const rx = DEPOT.x + RACK.x(out);
      const rzEnd = DEPOT.z + RACK.z1 + racks[out].z;
      if (wz > DEPOT.z + 3.45 && wz < rzEnd + radius + 0.08 && Math.abs(wx - rx) < radius + 0.22) {
        if (wz > rzEnd - 0.45) {
          return [wx, THREE.MathUtils.lerp(wz, rzEnd + radius + 0.14, Math.min(1, dt * 10))];
        }
        const westMin = DEPOT.x + PARTITION + radius + 0.08;
        const westClear = rx - (radius + 0.24) >= westMin;
        const dir = wx >= rx || !westClear ? 1 : -1;
        const targetX = Math.max(westMin, Math.min(DEPOT.x + DEPOT.w - 0.65, rx + dir * (radius + 0.26)));
        return [THREE.MathUtils.lerp(wx, targetX, Math.min(1, dt * 10)), wz];
      }
      return [wx, wz];
    },
    update: (dt) => {
      const u = uniforms, k2 = 1 - Math.exp(-dt * 3.2);
      u.uLamps.value.x += (wanted[0] - u.uLamps.value.x) * k2; u.uLamps.value.y += (wanted[1] - u.uLamps.value.y) * k2;
      u.uMode.value.x += (wanted[2] - u.uMode.value.x) * k2; u.uMode.value.y += (wanted[3] - u.uMode.value.y) * k2; u.uMode.value.z += (wanted[4] - u.uMode.value.z) * k2;
      let far = -1;
      racks.forEach((r, i) => {
        r.z = THREE.MathUtils.damp(r.z, out === i ? RACK.out : 0, 2.6, dt);
        r.root.position.z = RACK.z0 + r.z;
        r.root.updateMatrixWorld(true);
        if (far < 0 || r.z > racks[far].z) far = i;
      });
      const r = racks[far];
      u.uShade.value.set(RACK.x(far), r.root.position.z, r.root.position.z + depth, Math.min(1, r.z / 1.2));
    },
    dispose: () => { gone = true; disposables.forEach((d) => d.dispose()); },
  };
}
