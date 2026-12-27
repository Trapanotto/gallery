import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { assetUrl } from '../assets.ts';
import { mitredFrame, type ArtItem } from './artworks.ts';
import { bakedBoxes } from './baked-boxes.ts';
import charts from './cabinet-charts.json';
import { CABINET, CABINET_BRUSHES, CGRID, CSURF, DOOR, HUNG, LAYLIGHT, PLACES, SPOTS } from './cabinet-spec.ts';
import { WALL_COLOURS, type CabinetState } from './cabinet-store.ts';
import type { InteractiveTarget } from './sanctuary.ts';

const f = (n: number) => n.toFixed(4);
const v3 = (a: readonly number[]) => `vec3( ${a.map(f).join(', ')} )`;
const S = CSURF, G = CGRID, ORIGIN = v3([CABINET.x, CABINET.y, CABINET.z]);
/** Materials only the hand-made things have. */
const EXTRA = { frame: 7, linen: 8, label: 9, tape: 10, chip: 11, title: 12, sign: 13 } as const;
const aim = SPOTS.map((s) => new THREE.Vector3(...s.to).sub(new THREE.Vector3(...s.at)).normalize());

const COMMON = /* glsl */ `
uniform sampler2D tNoise, tAir, tGlimpse;
uniform float uOn[8];
uniform vec3 uWall;
varying vec3 vP, vN, vTint; varying vec2 vUv, vTexel; varying float vKind;
const vec3 DAY = vec3( 0.95, 0.98, 1.0 ), WARM = vec3( 1.0, 0.88, 0.72 );

vec3 fabric() { return uWall * 0.9; }
vec2 airSide( vec3 g, float dir ) {
  float y0 = floor( g.y ), t = g.y - y0;
  vec2 uv = vec2( ( g.x + 0.5 ) / ${f(G.nx * G.ny)}, ( dir * ${f(G.nz)} + g.z + 0.5 ) / ${f(G.nz * 6)} );
  vec2 a = texture2D( tAir, uv + vec2( y0 * ${f(1 / G.ny)}, 0.0 ) ).rg, b = texture2D( tAir, uv + vec2( min( y0 + 1.0, ${f(G.ny - 1)} ) * ${f(1 / G.ny)}, 0.0 ) ).rg;
  return mix( a * a, b * b, t ) * ${f(1 / charts.scale)};
}
vec2 air( vec3 p, vec3 n ) {
  vec3 g = clamp( p / ${v3([CABINET.w, CABINET.h, CABINET.d])}, 0.0, 1.0 ) * ${v3([G.nx - 1, G.ny - 1, G.nz - 1])}, w = n * n;
  return airSide( g, n.x > 0.0 ? 0.0 : 1.0 ) * w.x + airSide( g, n.y > 0.0 ? 2.0 : 3.0 ) * w.y + airSide( g, n.z > 0.0 ? 4.0 : 5.0 ) * w.z;
}
/** One spotlight, if a picture hangs under it. */
vec3 beam( vec3 at, vec3 to, float on, vec3 p, vec3 n ) {
  vec3 d = at - p; float r = length( d ); d /= r;
  float c = dot( -d, to ), k = smoothstep( 0.86, 0.97, c );
  return WARM * on * k * max( dot( n, d ), 0.0 ) * 3.0 / ( r * r + 0.02 );
}
vec3 beams( vec3 p, vec3 n ) {
  vec3 s = vec3( 0.0 );
  ${SPOTS.map((s, i) => `if ( uOn[${i}] > 0.001 ) s += beam( ${v3(s.at)}, ${v3(aim[i].toArray())}, uOn[${i}], p, n );`).join('\n  ')}
  return s;
}
float hung() { return ( uOn[0] + uOn[1] + uOn[2] + uOn[3] + uOn[4] + uOn[5] + uOn[6] + uOn[7] ) / 8.0; }
vec3 roomlight( vec2 e ) { return ( DAY * e.x * 2.0 + WARM * e.y * hung() ) * 2.6 + 0.02; }
/** What a polished surface sees: walls with their pictures, the laylight above. */
vec3 mirrored( vec3 p, vec3 r, float blur ) {
  vec3 a = ( mix( vec3( 0.0 ), ${v3([CABINET.w, CABINET.h, CABINET.d])}, step( 0.0, r ) ) - p ) / ( r + step( abs( r ), vec3( 1e-4 ) ) * 1e-4 );
  float t = min( a.x, min( a.y, a.z ) ); vec3 q = p + r * t;
  vec3 n = t == a.x ? vec3( -sign( r.x ), 0.0, 0.0 ) : t == a.y ? vec3( 0.0, -sign( r.y ), 0.0 ) : vec3( 0.0, 0.0, -sign( r.z ) );
  vec3 c = fabric(); float b = 0.02 + blur * t;
  if ( n.y < -0.5 ) {
    vec2 s = abs( q.xz - ${`vec2( ${f((LAYLIGHT.x0 + LAYLIGHT.x1) / 2)}, ${f((LAYLIGHT.z0 + LAYLIGHT.z1) / 2)} )`} ) - ${`vec2( ${f((LAYLIGHT.x1 - LAYLIGHT.x0) / 2)}, ${f((LAYLIGHT.z1 - LAYLIGHT.z0) / 2)} )`};
    return mix( vec3( 0.8 ) * roomlight( air( q, n ) ), DAY * 1.5, smoothstep( b, -b, max( s.x, s.y ) ) );
  }
  if ( n.y < 0.5 && q.y < 2.4 ) {
    ${PLACES.map((p, i) => {
      const along = p.n[0] ? 'q.z' : 'q.x', c = p.n[0] ? p.z : p.x, turn = p.n[0] > 0 || p.n[1] < 0 ? -1 : 1, face = p.n[0] ? `n.x * ${f(p.n[0])}` : `n.z * ${f(p.n[1])}`;
      return `if ( ${face} > 0.5 && uOn[${i}] > 0.001 ) { vec2 s = vec2( ( ${along} - ${f(c)} ) * ${f(turn)}, q.y - ${f(HUNG.y)} ) / ${f(HUNG.size)}; vec2 e = abs( s ) - 0.5; vec3 pic = texture2D( tGlimpse, ( vec2( ${f(i % 4)}, ${f(Math.floor(i / 4))} ) + clamp( s + 0.5, 0.03, 0.97 ) ) / vec2( 4.0, 2.0 ) ).rgb; c = mix( c, pic, smoothstep( b, -b, max( e.x, e.y ) ) * uOn[${i}] ); }`;
    }).join('\n    ')}
  }
  return c * ( roomlight( air( q + n * 0.1, n ) ) + beams( q, n ) );
}
float weave( vec2 m, float px ) { // threads, as long as they are wider than a pixel
  vec2 q = m * 620.0; float near = smoothstep( 0.0011, 0.0003, px );
  return 1.0 + near * 0.16 * ( sin( q.x + sin( q.y * 0.5 ) * 0.6 ) * sin( q.y ) );
}
vec3 surface( int kind, float along, vec3 p, vec3 n, float px, out vec2 fin, out vec2 lean ) {
  vec3 an = abs( n ), c = vTint; fin = vec2( 0.0, 0.5 ); lean = vec2( 0.0 );
  vec2 wall = an.x > 0.5 ? p.zy : an.z > 0.5 ? p.xy : p.xz;
  float cloudy = texture2D( tNoise, wall * 0.13 + 0.3 ).r, fine = texture2D( tNoise, wall * 1.9 ).g;
  if ( kind == ${S.oak} ) { // boards, 14 cm wide, laid towards the far wall
    float row = floor( p.x / 0.14 ), shift = fract( sin( row * 71.7 ) * 437.5 ) * 2.1, board = floor( ( p.z + shift ) / 2.1 ), id = fract( sin( row * 12.9 + board * 78.2 ) * 4375.8 );
    vec2 q = vec2( p.x + id * 7.0, p.z + id * 13.0 );
    float warp = texture2D( tNoise, q * vec2( 0.8, 0.12 ) ).g, g = texture2D( tNoise, vec2( q.x * 4.6 + warp * 0.35, q.y * 0.21 ) ).r, pores = texture2D( tNoise, vec2( q.x * 21.0, q.y * 0.9 ) ).b;
    c = mix( vec3( 0.150, 0.088, 0.047 ), vec3( 0.300, 0.192, 0.108 ), g * 0.75 + id * 0.35 ) * ( 0.86 + 0.24 * pores );
    vec2 e = vec2( abs( fract( p.x / 0.14 ) - 0.5 ) * 0.14, abs( fract( ( p.z + shift ) / 2.1 ) - 0.5 ) * 2.1 );
    c *= 1.0 - 0.62 * max( smoothstep( 0.0016 + px, 0.0006, 0.07 - e.x ), smoothstep( 0.0016 + px, 0.0006, 1.05 - e.y ) );
    fin = vec2( 1.0, 0.045 + 0.03 * pores ); lean = ( vec2( id, fract( id * 7.3 ) ) - 0.5 ) * 0.005 + ( texture2D( tNoise, wall * 0.5 ).rg - 0.5 ) * 0.006;
  } else if ( kind == ${S.wall} ) {
    float drop = floor( ( an.x > 0.5 ? p.z : p.x ) / 1.4 + 0.35 );
    c = fabric() * ( 0.93 + 0.10 * cloudy + 0.07 * ( fine - 0.5 ) ) * ( 0.985 + 0.03 * fract( sin( drop * 91.7 ) * 53.3 ) ) * weave( wall, px );
    c *= 1.0 - 0.22 * smoothstep( 0.0016 + px, 0.0004, abs( fract( ( an.x > 0.5 ? p.z : p.x ) / 1.4 + 0.35 ) - 0.5 ) * -1.4 + 0.7 ); // seams of the cloth
  } else if ( kind == ${S.white} ) c = vec3( 0.80, 0.785, 0.755 ) * ( 0.97 + 0.04 * cloudy );
  else if ( kind == ${S.timber} || kind == ${EXTRA.frame} ) {
    vec2 q = kind == ${EXTRA.frame} ? vUv * 0.6 : along < 0.1 ? vec2( p.y + p.z, p.x ) : along < 0.2 ? vec2( p.x + p.z, p.y ) : vec2( p.x + p.y, p.z );
    float g = texture2D( tNoise, vec2( q.x * 5.0, q.y * 0.3 ) ).r;
    c *= mix( vec3( 0.075, 0.047, 0.031 ), vec3( 0.165, 0.104, 0.064 ), g ); fin = vec2( 0.9, 0.09 );
  } else if ( kind == ${S.brass} ) { c = vec3( 0.55, 0.40, 0.20 ); fin = vec2( 3.0, 0.12 ); }
  else if ( kind == ${S.cloth} || kind == ${EXTRA.linen} ) { c *= ( 0.90 + 0.2 * fine ) * weave( vUv, px ); lean = ( texture2D( tNoise, wall * 1.6 ).rg - 0.5 ) * 0.10; }
  else if ( kind == ${EXTRA.tape} ) c = vec3( 0.55, 0.50, 0.40 ) * ( 0.92 + 0.12 * fine );
  return c;
}
vec3 finish( vec3 c, vec3 L, vec3 N, vec2 fin ) {
  vec3 col = c * L;
  if ( fin.x > 0.0 && vP.z < ${f(CABINET.d + 0.02)} ) { // the passage lies outside the room that is mirrored
    vec3 V = normalize( cameraPosition - ${ORIGIN} - vP ), R = reflect( -V, N );
    float F = fin.x > 2.0 ? 0.5 : fin.x * ( 0.04 + 0.96 * pow( 1.0 - clamp( dot( N, V ), 0.0, 1.0 ), 5.0 ) );
    col = mix( col, mirrored( clamp( vP, vec3( 0.02 ), ${v3([CABINET.w - 0.02, CABINET.h - 0.02, CABINET.d - 0.02])} ), R, fin.y ) * ( fin.x > 2.0 ? vec3( 1.0, 0.76, 0.42 ) : vec3( 1.0 ) ), F );
  }
  return col;
}`;
const VERTEX = /* glsl */ `
attribute float aKind; attribute vec3 aTint; attribute vec2 aTexel;
varying vec3 vP, vN, vTint; varying vec2 vUv, vTexel; varying float vKind;
void main() {
  vUv = uv; vKind = aKind; vTint = aTint; vTexel = aTexel;
  vec4 wp = modelMatrix * vec4( position, 1.0 );
  vP = wp.xyz - ${ORIGIN};
  vN = mat3( modelMatrix ) * normal;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const TILT = /* glsl */ `
  vec3 t = abs( n.y ) > 0.4 ? vec3( 1.0, 0.0, 0.0 ) : normalize( vec3( n.z, 0.0, -n.x ) );
  vec3 N = normalize( n + t * lean.x + cross( n, t ) * lean.y );`;

export interface Cabinet {
  group: THREE.Group;
  interactables: InteractiveTarget[];
  /** Pictures on the walls, for looking at them closely. */
  pictures: THREE.Mesh[];
  ready: Promise<void>;
  show: (state: CabinetState, visiting: boolean) => void;
  update: (dt: number) => void;
  dispose: () => void;
}
interface Options {
  noise: THREE.Texture;
  collection: ArtItem[];
  compact: boolean;
  onColour: () => void;
  onEdit: () => void;
}

export function createCabinet({ noise, collection, compact, onColour, onEdit }: Options): Cabinet {
  const group = new THREE.Group();
  group.position.set(CABINET.x, CABINET.y + 0.002, CABINET.z);
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T): T => { disposables.push(o); return o; };
  const byId = new Map(collection.map((a) => [a.id, a]));
  let gone = false;
  const loader = new THREE.TextureLoader();
  const blank = track(new THREE.DataTexture(new Uint8Array([60, 60, 200, 255]), 1, 1));
  blank.needsUpdate = true;
  const sheet = (w: number, h: number) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const t = track(new THREE.CanvasTexture(c));
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return { t, ink: c.getContext('2d')! };
  };
  const labels = sheet(1024, 512), title = sheet(1024, 512), glimpse = sheet(256, 128);
  const uniforms = {
    tNoise: { value: noise }, tAir: { value: blank as THREE.Texture }, tLight: { value: blank as THREE.Texture },
    tGlimpse: { value: glimpse.t }, tLabels: { value: labels.t }, tTitle: { value: title.t },
    uOn: { value: new Float32Array(8) }, uWall: { value: new THREE.Color(WALL_COLOURS[0].hex) },
  };
  const fetchData = (name: string, slot: { value: THREE.Texture }) => loader.loadAsync(assetUrl(`/cabinet/${name}.webp`)).then((t) => {
    if (gone) { t.dispose(); return; }
    t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.flipY = false;
    slot.value = track(t);
  }).catch(() => {});
  const waiting = [fetchData('air', uniforms.tAir), fetchData('light', uniforms.tLight)];

  // ── The room ────────────────────────────────────────────────────────────────────────────────
  const shade = (own: string, body: string, side: THREE.Side = THREE.FrontSide) => track(new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: `${COMMON}\n${own}\nvoid main() {${body}}`, side }));
  const START = `int kind = int( vKind + 0.05 ); float px = distance( cameraPosition, vP + ${ORIGIN} ) * 0.0011;
    vec3 n = normalize( gl_FrontFacing ? vN : -vN ); vec2 fin, lean;
    vec3 c = surface( kind, vKind - floor( vKind + 0.05 ), vP, n, px, fin, lean );${TILT}`;
  const roomMat = shade('uniform sampler2D tLight;', `${START}
    vec3 l = texture2D( tLight, ( vTexel + 0.5 ) / vec2( ${f(charts.size)}, ${f(charts.high)} ) ).rgb;
    vec2 e = l.rg * l.rg * ${f(1 / charts.scale)};
    if ( kind == ${S.wall} ) { // each frame lies on the wall and shades it below
      ${PLACES.map((p, i) => `if ( ${p.n[0] ? `n.x * ${f(p.n[0])}` : `n.z * ${f(p.n[1])}`} > 0.5 && uOn[${i}] > 0.001 ) { vec2 s = abs( vec2( ${p.n[0] ? `vP.z - ${f(p.z)}` : `vP.x - ${f(p.x)}`}, vP.y - ${f(HUNG.y - 0.05)} ) ) - ${f(HUNG.size / 2 + 0.05)}; float o = length( max( s, 0.0 ) ); c *= 1.0 - 0.62 * uOn[${i}] * exp( -o * o * 260.0 ); }`).join('\n      ')}
    }
    if ( kind == ${S.oak} ) { vec2 s = max( abs( vP.xz - vec2( 4.0, 3.5 ) ) - vec2( 0.92, 0.36 ), 0.0 ); e *= 1.0 - 0.7 * exp( -dot( s, s ) * 34.0 ); }
    // The passage also has light from the storage
    vec3 L = roomlight( e ) + beams( vP, N ) + vec3( 0.40, 0.37, 0.33 ) * smoothstep( ${f(CABINET.d - 0.02)}, ${f(CABINET.d + DOOR.deep)}, vP.z );
    vec3 col = finish( c, L, N, fin );
    if ( kind == ${S.lamp} ) col = DAY * ( 1.0 + 0.12 * texture2D( tNoise, vP.xz * 0.12 ).r );
    gl_FragColor = vec4( col, 1.0 );`);
  roomMat.polygonOffset = true;
  roomMat.polygonOffsetFactor = -1;
  roomMat.polygonOffsetUnits = -1;
  group.add(new THREE.Mesh(track(bakedBoxes(CABINET_BRUSHES, charts.charts)), roomMat));

  // ── Things ──────────────────────────────────────────────────────────────────────────────────
  const thingMat = shade('uniform sampler2D tLabels, tTitle;', `${START}
    if ( kind == ${EXTRA.label} || kind == ${EXTRA.sign} ) c = texture2D( tLabels, vUv ).rgb;
    float ink = kind == ${EXTRA.title} ? texture2D( tTitle, vUv ).r : 1.0;
    if ( ink < 0.4 ) discard;
    if ( kind == ${EXTRA.title} ) { c = mix( vec3( 0.62, 0.47, 0.25 ), vec3( 0.045, 0.036, 0.028 ), smoothstep( 0.2, 0.35, uWall.g ) ); fin = vec2( 0.0 ); }
    vec3 at = clamp( vP + n * 0.08, vec3( 0.0 ), ${v3([CABINET.w, CABINET.h, CABINET.d])} );
    vec3 light = kind == ${EXTRA.sign} ? vec3( 0.42, 0.38, 0.32 ) : roomlight( air( at, N ) ) + beams( vP, N );
    gl_FragColor = vec4( finish( c, light, N, fin ), 1.0 );`, THREE.DoubleSide);
  const color = new THREE.Color();
  const kit = () => {
    const parts: THREE.BufferGeometry[] = [];
    const put = (g: THREE.BufferGeometry, kind: number, tint: number | string = 0xffffff, m?: THREE.Matrix4) => {
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
      if (m) g.applyMatrix4(m);
      const n = g.attributes.position.count, c = new Float32Array(n * 3);
      color.set(tint); for (let i = 0; i < n; i++) color.toArray(c, i * 3);
      g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
      g.setAttribute('aTint', new THREE.BufferAttribute(c, 3));
      g.setAttribute('aTexel', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      parts.push(g);
    };
    return { put, mesh: () => { const g = track(mergeGeometries(parts, false)!); parts.forEach((p) => p.dispose()); return new THREE.Mesh(g, thingMat); } };
  };
  const cellUv = (g: THREE.BufferGeometry, x: number, y: number, w: number, h: number) => {
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, x + uv.getX(i) * w, y + uv.getY(i) * h);
    return g;
  };
  const k = kit(), move = (x: number, y: number, z: number, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  // Woven wool rug grounding the upholstered bench + brushed-brass doorway threshold strip
  k.put(new RoundedBoxGeometry(2.36, 0.014, 1.26, 2, 0.004), S.cloth, '#5d5548', move(4, 0.006, 3.5));
  k.put(new THREE.BoxGeometry(DOOR.x1 - DOOR.x0, 0.006, 0.07), S.brass, 0xffffff, move((DOOR.x0 + DOOR.x1) / 2, 0.003, CABINET.d + DOOR.deep));
  // Bench: two cushions on a dark frame, buttons along the middle
  k.put(new THREE.BoxGeometry(1.84, 0.07, 0.74), S.timber, 0xffffff, move(4, 0.2, 3.5));
  for (const x of [-0.84, 0.84]) for (const z of [-0.3, 0.3]) k.put(new THREE.CylinderGeometry(0.022, 0.016, 0.17, 14), S.brass, 0xffffff, move(4 + x, 0.085, 3.5 + z));
  for (const x of [-0.5, 0.5]) {
    const g = new RoundedBoxGeometry(0.985, 0.2, 0.88, 5, 0.055), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 0.4925, w = p.getZ(i) / 0.44; if (p.getY(i) > 0.02) p.setY(i, p.getY(i) + 0.026 * (1 - u * u) * (1 - w * w)); }
    g.computeVertexNormals();
    k.put(g, S.cloth, '#8a7a62', move(4 + x, 0.335, 3.5));
  }
  // Spots on their track
  SPOTS.forEach((s, i) => {
    const d = aim[i], m = new THREE.Matrix4().lookAt(new THREE.Vector3(), d.clone().negate(), new THREE.Vector3(0, 1, 0)).setPosition(...s.at);
    k.put(new THREE.CylinderGeometry(0.036, 0.036, 0.15, 22).rotateX(Math.PI / 2), S.timber, 0x9a9a9a, m);
    k.put(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 8), S.timber, 0x9a9a9a, move(s.at[0], s.at[1] + 0.11, s.at[2]));
  });
  // Lettering over the console
  k.put(new THREE.PlaneGeometry(1.8, 0.9), EXTRA.title, 0xffffff, move(4.4, 1.86, CABINET.d - 0.008, Math.PI));
  // On the console: a fan of cloth samples, a card, a pencil
  WALL_COLOURS.forEach((c, i) => {
    const a = -0.5 + i * 0.3, m = move(4.86, 0.853 + i * 0.004, CABINET.d - 0.14, Math.PI + a);
    k.put(new THREE.BoxGeometry(0.11, 0.0035, 0.24).translate(0, 0, 0.12), EXTRA.linen, c.hex, m);
  });
  k.put(new THREE.CylinderGeometry(0.009, 0.009, 0.022, 16), S.brass, 0xffffff, move(4.86, 0.862, CABINET.d - 0.13));
  k.put(cellUv(new THREE.PlaneGeometry(0.3, 0.2).rotateX(-Math.PI / 2), 0.5, 0, 0.5, 0.25), EXTRA.label, 0xffffff, move(4.05, 0.853, CABINET.d - 0.225, Math.PI + 0.12));
  k.put(new THREE.CylinderGeometry(0.0038, 0.0038, 0.17, 8).rotateZ(Math.PI / 2), S.timber, 0xffffff, move(3.8, 0.856, CABINET.d - 0.2, 1.1));
  // Name over the door, on the side of the storage
  k.put(cellUv(new THREE.PlaneGeometry(1.1, 0.275), 0, 0, 0.5, 0.25), EXTRA.sign, 0xffffff, move((DOOR.x0 + DOOR.x1) / 2, DOOR.h + 0.32, CABINET.d + DOOR.deep + 0.012));
  group.add(k.mesh());

  // ── Eight places ────────────────────────────────────────────────────────────────────────────
  const hidden = track(new THREE.MeshBasicMaterial({ visible: false }));
  const pictureGeo = track(new THREE.PlaneGeometry(HUNG.size, HUNG.size));
  for (const [name, n] of [['aKind', 1], ['aTint', 3], ['aTexel', 2]] as Array<[string, number]>) pictureGeo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(4 * n), n));
  const places = PLACES.map((p, i) => {
    const root = new THREE.Group(), full = new THREE.Group(), empty = new THREE.Group();
    root.position.set(p.x, HUNG.y, p.z);
    root.rotation.y = Math.atan2(p.n[0], p.n[1]);
    const own = { ...uniforms, tPic: { value: blank as THREE.Texture }, uShown: { value: 0 }, uAspect: { value: new THREE.Vector2(1, 1) } };
    const mat = track(new THREE.ShaderMaterial({ uniforms: own, vertexShader: VERTEX, fragmentShader: `${COMMON}
      uniform sampler2D tPic; uniform float uShown; uniform vec2 uAspect;
      void main() {
        vec3 n = normalize( vN ); vec3 at = clamp( vP + n * 0.1, vec3( 0.0 ), ${v3([CABINET.w, CABINET.h, CABINET.d])} );
        vec2 pUv = ( vUv - 0.5 ) * uAspect + 0.5;
        bool inPic = pUv.x >= 0.0 && pUv.x <= 1.0 && pUv.y >= 0.0 && pUv.y <= 1.0;
        vec3 matCol = vec3( 0.90, 0.88, 0.83 );
        vec2 dEdge = min( pUv, 1.0 - pUv );
        float bevel = smoothstep( 0.0, 0.014, min( dEdge.x, dEdge.y ) );
        vec3 artCol = inPic ? texture2D( tPic, clamp( pUv, 0.001, 0.999 ) ).rgb * ( 0.84 + 0.16 * bevel ) : matCol;
        vec3 c = mix( vec3( 0.36, 0.32, 0.26 ), artCol, uShown );
        vec2 e = min( vUv, 1.0 - vUv ) * ${f(HUNG.size)};
        vec3 L = roomlight( air( at, n ) ) + beams( vP, n );
        L = mix( vec3( dot( L, vec3( 0.3, 0.59, 0.11 ) ) ), L, 0.35 ); // colours are judged under neutral light
        vec3 V = normalize( cameraPosition - ${ORIGIN} - vP ); vec2 weft = ( texture2D( tNoise, vUv * 5.0 ).rg - 0.5 ) * 0.05;
        vec3 N = normalize( n + vec3( n.z, 0.0, -n.x ) * weft.x + vec3( 0.0, weft.y, 0.0 ) );
        float F = 0.35 * ( 0.04 + 0.96 * pow( 1.0 - clamp( dot( N, V ), 0.0, 1.0 ), 5.0 ) );
        vec3 col = c * L * ( 0.55 + 0.45 * smoothstep( 0.0, 0.03, min( e.x, e.y ) ) );
        gl_FragColor = vec4( mix( col, mirrored( clamp( vP, vec3( 0.03 ), ${v3([CABINET.w - 0.03, CABINET.h, CABINET.d - 0.03])} ), reflect( -V, N ), 0.2 ), F ), 1.0 );
      }` }));
    const picture = new THREE.Mesh(pictureGeo, mat);
    picture.position.z = 0.05;
    picture.raycast = () => {};
    const hang = kit();
    hang.put(mitredFrame(HUNG.size / 2 - 0.004, HUNG.size / 2 - 0.004), EXTRA.frame, i % 3 === 1 ? 0xd8b98c : 0xffffff, move(0, 0, 0.055));
    for (const s of [-1, 1]) hang.put(new THREE.CylinderGeometry(0.0019, 0.0019, 3.12 - HUNG.y - HUNG.size / 2, 6), EXTRA.linen, 0xffffff, move(s * 0.42, (3.12 - HUNG.y + HUNG.size / 2) / 2, 0.02));
    const card = cellUv(new THREE.PlaneGeometry(0.26, 0.13), (i % 4) / 4, 1 - (Math.floor(i / 4) + 1) / 4, 0.25, 0.25);
    hang.put(card, EXTRA.label, 0xffffff, move(HUNG.size / 2 + 0.24, -0.42, 0.006));
    full.add(picture, hang.mesh());
    // Nothing yet: the place is marked on the wall with paper tape
    const mark = kit(), h = HUNG.size / 2;
    for (const x of [-1, 1]) for (const y of [-1, 1]) { mark.put(new THREE.PlaneGeometry(0.17, 0.022), EXTRA.tape, 0xffffff, move(x * (h - 0.085), y * h, 0.004)); mark.put(new THREE.PlaneGeometry(0.022, 0.17), EXTRA.tape, 0xffffff, move(x * h, y * (h - 0.085), 0.005)); }
    mark.put(cellUv(new THREE.PlaneGeometry(0.3, 0.15), 0, 0.25, 0.25, 0.25), EXTRA.label, 0xffffff, new THREE.Matrix4().makeRotationZ(0.03).setPosition(0, 0, 0.004));
    empty.add(mark.mesh());
    full.visible = false;
    root.add(full, empty);
    group.add(root);
    return { root, full, empty, picture, own, art: null as ArtItem | null, texture: null as THREE.Texture | null, on: 0, shown: 0 };
  });
  const lettering = (state: CabinetState, visiting: boolean) => {
    const c = labels.ink;
    c.fillStyle = '#efe9dc'; c.fillRect(0, 0, 1024, 512);
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    places.forEach((p, i) => {
      if (!p.art) return;
      const x = (i % 4) * 256 + 18, y = Math.floor(i / 4) * 128;
      c.fillStyle = '#26231e'; c.font = '600 25px Georgia, serif'; c.fillText(p.art.title, x, y + 54, 222);
      c.fillStyle = '#6d6557'; c.font = '18px Arial, sans-serif'; c.fillText(`Platz ${i + 1}`, x, y + 88, 222);
    });
    c.fillStyle = '#26231e'; c.font = 'italic 30px Georgia, serif'; c.textAlign = 'center'; c.fillText('Platz frei', 128, 328);
    // Sign over the door and the card on the console
    c.textAlign = 'left';
    c.fillStyle = '#26343a'; c.fillRect(0, 384, 512, 128);
    c.fillStyle = '#f1ece0'; c.font = '600 54px Georgia, serif'; c.fillText('Kabinett', 34, 446);
    c.fillStyle = '#c4a46a'; c.font = '26px Arial, sans-serif'; c.fillText('Acht Bilder nach eigener Wahl', 36, 488);
    c.fillStyle = '#26231e'; c.font = '600 28px Georgia, serif'; c.fillText('Werkliste', 540, 420);
    c.fillStyle = '#5c5548'; c.font = '14px Arial, sans-serif';
    places.forEach((p, i) => c.fillText(`${i + 1}  ${p.art?.title ?? '–'}`, 540 + (i > 3 ? 236 : 0), 444 + (i % 4) * 18, 226));
    labels.t.needsUpdate = true;
    const t = title.ink, name = state.title || (visiting ? 'Ein geteiltes Kabinett' : 'Mein Kabinett'), n = state.works.filter(Boolean).length;
    t.fillStyle = '#000'; t.fillRect(0, 0, 1024, 512); t.fillStyle = '#fff'; t.textAlign = 'center';
    let size = 112;
    do { t.font = `600 ${size}px Georgia, serif`; size -= 4; } while (size > 40 && t.measureText(name).width > 960);
    t.fillText(name, 512, 230); t.fillRect(462, 282, 100, 4);
    t.font = '40px Georgia, serif'; t.fillText(n ? `${['', 'Ein Werk', 'Zwei Werke', 'Drei Werke', 'Vier Werke', 'Fünf Werke', 'Sechs Werke', 'Sieben Werke', 'Acht Werke'][n]} aus der Sammlung` : 'Acht Plätze warten auf Bilder', 512, 360);
    title.t.needsUpdate = true;
  };
  const wall = new THREE.Color(WALL_COLOURS[0].hex);
  let fresh = true;
  const show = (state: CabinetState, visiting: boolean) => {
    wall.set(WALL_COLOURS[state.colour].hex);
    if (fresh) { uniforms.uWall.value.copy(wall); fresh = false; }
    places.forEach((p, i) => {
      const art = byId.get(state.works[i] ?? '') ?? null;
      if (art === p.art) return;
      p.art = art;
      p.full.visible = !!art; p.empty.visible = !art;
      p.picture.userData.art = art ?? undefined;
      p.picture.raycast = art ? THREE.Mesh.prototype.raycast : () => {};
      p.shown = p.own.uShown.value = 0;
      p.texture?.dispose(); p.texture = null; p.own.tPic.value = blank;
      if (!art) return;
      const take = (url: string) => loader.loadAsync(assetUrl(url)).then((t) => {
        if (gone || p.art !== art) { t.dispose(); return; }
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
        const img = t.image as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number } | undefined;
        const iw = img?.naturalWidth || img?.width || 1;
        const ih = img?.naturalHeight || img?.height || 1;
        const aspect = iw / Math.max(1, ih);
        p.own.uAspect.value.set(aspect < 1 ? 1 / aspect : 1, aspect > 1 ? aspect : 1);
        p.texture?.dispose(); p.texture = p.own.tPic.value = t; p.shown = 1;
      });
      // The small one first; it also supplies what the floor shows of it
      const first = take(art.thumb ?? art.src).then(() => {
        const img = p.texture?.image as CanvasImageSource | undefined;
        if (!img || p.art !== art) return;
        glimpse.ink.drawImage(img, (i % 4) * 64, 64 - Math.floor(i / 4) * 64, 64, 64);
        glimpse.t.needsUpdate = true;
      }).catch(() => {});
      waiting.push(first);
      if (art.thumb && !compact) void first.then(() => take(art.src)).catch(() => {});
      else if (art.thumb) void first.then(() => new Promise((r) => { setTimeout(r, 1500); })).then(() => (p.art === art ? take(art.src) : undefined)).catch(() => {});
    });
    lettering(state, visiting);
  };

  const hit = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), hidden);
    m.position.set(x, y, z); group.add(m); return m;
  };
  const interactables: InteractiveTarget[] = [
    { id: 'cabinet-colour', mesh: hit(0.75, 0.3, 0.42, 4.88, 0.95, CABINET.d - 0.22), title: 'Stoffmuster', getLabel: () => 'Andere Wandfarbe', maxDist: 3, onInteract: onColour },
    { id: 'cabinet-list', mesh: hit(0.85, 0.3, 0.42, 3.98, 0.95, CABINET.d - 0.22), title: 'Werkliste', getLabel: () => 'Kabinett einrichten', maxDist: 3, onInteract: onEdit },
  ];
  group.traverse((o) => { o.userData.skipGTAO = o.userData.skipLakeReflector = o.userData.skipReflector = o.userData.sorted = true; });
  group.updateMatrixWorld(true);

  return {
    group, interactables, pictures: places.map((p) => p.picture), show,
    get ready() { return Promise.race([Promise.all(waiting).then(() => {}), new Promise<void>((r) => { setTimeout(r, 8000); })]); },
    update: (dt) => {
      const slow = 1 - Math.exp(-dt * 2.4);
      uniforms.uWall.value.lerp(wall, slow);
      places.forEach((p, i) => {
        p.on += ((p.art ? 1 : 0) - p.on) * slow; uniforms.uOn.value[i] = p.on < 0.002 ? 0 : p.on;
        p.own.uShown.value += (p.shown - p.own.uShown.value) * slow;
      });
    },
    dispose: () => { gone = true; places.forEach((p) => p.texture?.dispose()); disposables.forEach((d) => d.dispose()); },
  };
}
