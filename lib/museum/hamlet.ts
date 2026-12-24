import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HeightField } from './landscape.ts';
import { OUTDOOR_GLSL, TERRAIN, outdoorMaterial, type OutdoorUniforms } from './outdoor-shading.ts';

/** What a face is made of; windows glow in the evening. */
const M = { plaster: 0, timber: 1, slate: 2, window: 3, stone: 4, gilt: 5 } as const;

/** A handful of houses on the far shore with a chapel and a boathouse, so that someone lives by the lake. */
export function createHamlet(field: HeightField, outdoor: OutdoorUniforms) {
  const parts: THREE.BufferGeometry[] = [], sites: Array<[number, number, number]> = [];
  let frame = new THREE.Matrix4(), seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const put = (g: THREE.BufferGeometry, mat: number, tone = 1) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.applyMatrix4(frame);
    flat.computeVertexNormals();
    flat.deleteAttribute('uv');
    const n = flat.attributes.position.count, a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { a[i * 2] = mat; a[i * 2 + 1] = tone; }
    flat.setAttribute('aMat', new THREE.BufferAttribute(a, 2));
    parts.push(flat);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: number, tone?: number) => put(new THREE.BoxGeometry(w, h, d).translate(x, y, z), mat, tone);
  /** Pitched roof with its gable towards z. */
  const roof = (w: number, d: number, y: number, rise: number, over: number, mat: number, wall: number) => {
    const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, rise)]);
    put(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, y, -d / 2), wall);
    const half = w / 2 + over, slope = rise / (w / 2), len = Math.hypot(half, half * slope), a = Math.atan(slope);
    for (const k of [-1, 1]) put(new THREE.BoxGeometry(len, 0.2, d + over * 2).rotateZ(-k * a).translate((k * half) / 2, y + rise - (half * slope) / 2 + 0.12, 0), mat);
  };
  const site = (x: number, inland: number, turn: number) => {
    let z = -150;
    while (z > -420 && field.at(x, z) < TERRAIN.lakeY + 0.35) z -= 1;
    z -= inland;
    let low = Infinity;
    for (const dx of [-4, 0, 4]) for (const dz of [-4, 0, 4]) low = Math.min(low, field.at(x + dx, z + dz));
    frame = new THREE.Matrix4().makeRotationY(turn).setPosition(x, low, z);
    sites.push([x, z, 9]);
  };
  const windows = (w: number, y: number, z: number, n: number, h = 1.15) => {
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * w * 0.86;
      box(0.95, h, 0.08, x, y, z, M.window, rnd() < 0.62 ? 1 : 0.12);
      for (const s of [-1, 1]) box(0.42, h + 0.1, 0.12, x + s * 0.74, y, z, M.timber, 0.55);
    }
  };
  // Chalets: rendered ground floor, timber above, balcony towards the lake
  for (const [x, inland, turn, w, d] of [[-46, 13, 0.25, 9, 10], [-63, 20, -0.2, 8, 9], [-31, 22, 0.1, 8.5, 9], [-82, 14, 0.35, 9.5, 11]]) {
    site(x, inland, turn);
    box(w, 5.0, d, 0, 0.8, 0, M.plaster); box(w + 0.1, 2.6, d + 0.1, 0, 4.6, 0, M.timber, 0.8 + rnd() * 0.4);
    roof(w + 0.1, d + 0.1, 5.9, w * 0.29, 1.15, M.slate, M.timber);
    for (const s of [-1, 1]) { windows(w, 2.0, s * (d / 2 + 0.02), 3); windows(w, 4.75, s * (d / 2 + 0.08), 3); box(0.9, 1.1, 0.08, 0, 6.9, s * (d / 2 + 0.08), M.window, 1); }
    box(w + 0.9, 0.16, 1.3, 0, 3.35, d / 2 + 0.6, M.timber, 0.7); box(w + 0.9, 0.85, 0.08, 0, 3.85, d / 2 + 1.2, M.timber, 0.9);
    box(0.8, 2.6, 0.8, w * 0.2, 8.2, -d * 0.2, M.plaster);
  }
  // Chapel: white, a slim tower with a pointed roof
  site(-54, 38, 0.1);
  box(6, 7, 11, 0, 2.2, 0, M.plaster); roof(6, 11, 5.7, 3.4, 0.45, M.slate, M.plaster);
  box(3.2, 14.5, 3.2, 0, 6.2, 6.4, M.plaster); box(3.5, 0.3, 3.5, 0, 13.5, 6.4, M.stone);
  put(new THREE.ConeGeometry(2.45, 7.2, 4).rotateY(Math.PI / 4).translate(0, 17.2, 6.4), M.slate);
  put(new THREE.SphereGeometry(0.26, 10, 8).translate(0, 20.9, 6.4), M.gilt); box(0.08, 1.2, 0.08, 0, 21.5, 6.4, M.gilt); box(0.6, 0.08, 0.08, 0, 21.7, 6.4, M.gilt);
  put(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 24).rotateX(Math.PI / 2).translate(0, 11.4, 8.04), M.gilt, 0.8);
  box(0.8, 1.5, 0.08, 0, 8.6, 8.02, M.window, 0.1); box(1.2, 2.2, 0.1, 0, 0.9 + 0.2, 8.03, M.timber, 0.6);
  for (const s of [-1, 1]) for (const z of [-3.4, -0.4, 2.6]) box(0.08, 2.4, 0.8, s * 3.02, 3.2, z, M.window, 0.9);
  // Boathouse on posts over the water, doors towards the lake
  site(-38, -3.4, 0.05);
  frame.elements[13] = TERRAIN.lakeY;
  for (const px of [-2.4, 2.4]) for (const pz of [-3.6, 0, 3.6]) box(0.24, 2.4, 0.24, px, -0.4, pz, M.timber, 0.45);
  box(5.2, 2.7, 7.6, 0, 2.05, 0, M.timber, 0.75); roof(5.2, 7.6, 3.4, 1.7, 0.6, M.slate, M.timber);
  box(3.2, 1.9, 0.1, 0, 1.6, 3.82, M.timber, 0.35);
  box(1.6, 0.14, 13, 4.2, 0.75, 4.4, M.timber, 0.9); for (const pz of [0, 5, 10.4]) box(0.2, 2.4, 0.2, 4.9, -0.2, pz, M.timber, 0.5);
  // Hay barns out on the meadows
  for (const [x, inland, turn] of [[-108, 17, 0.5], [74, 16, -0.4], [98, 24, 0.2], [-20, 34, -0.3]]) {
    site(x, inland, turn);
    box(5.6, 0.9, 6.6, 0, 0.1, 0, M.stone); box(5.4, 3, 6.4, 0, 1.9, 0, M.timber, 0.6 + rnd() * 0.3); roof(5.4, 6.4, 3.4, 1.7, 0.7, M.slate, M.timber);
    box(1.5, 1.9, 0.08, 0, 1.5, 3.24, M.timber, 0.3);
  }
  const geometry = mergeGeometries(parts, false)!;
  parts.forEach((g) => g.dispose());
  const material = outdoorMaterial(outdoor, {}, {
    vertexShader: /* glsl */ `attribute vec2 aMat; varying vec3 vWp, vN; varying vec2 vMat;
      void main() { vWp = position; vN = normal; vMat = aMat; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */ `${OUTDOOR_GLSL}
      varying vec3 vWp, vN; varying vec2 vMat;
      void main() {
        vec3 n = normalize( vN ); int kind = int( vMat.x + 0.5 );
        vec2 wall = vec2( dot( vWp, normalize( vec3( n.z, 0.0, -n.x ) + 1e-4 ) ), vWp.y );
        float cloudy = texture2D( tNoise, wall * 0.11 ).r, near = 1.0 - smoothstep( 90.0, 210.0, distance( cameraPosition, vWp ) );
        vec3 c;
        if ( kind == ${M.plaster} ) c = vec3( 0.62, 0.59, 0.53 ) * ( 0.88 + 0.2 * cloudy );
        else if ( kind == ${M.timber} ) c = mix( vec3( 0.100, 0.060, 0.036 ), vec3( 0.215, 0.140, 0.086 ), cloudy ) * vMat.y * ( 1.0 - 0.35 * near * smoothstep( 0.42, 0.5, abs( fract( vWp.y * 4.0 ) - 0.5 ) ) );
        else if ( kind == ${M.slate} ) c = mix( vec3( 0.115, 0.110, 0.108 ), vec3( 0.185, 0.165, 0.150 ), texture2D( tNoise, vWp.xz * 0.23 ).g );
        else if ( kind == ${M.stone} ) c = vec3( 0.32, 0.31, 0.29 );
        else if ( kind == ${M.gilt} ) c = vec3( 0.65, 0.46, 0.16 );
        else c = vec3( 0.035, 0.045, 0.055 );
        c = mix( c, vec3( 0.80, 0.83, 0.87 ), uSnow * smoothstep( 0.4, 0.7, n.y ) );
        float vis = smoothstep( 0.05, 0.9, dot( texture2D( tLight, terrainUv( vWp.xz ) ).rgb, uMood ) );
        vec3 col = c * ( uSun * vis * max( dot( n, uSunDir ), 0.0 ) + skyAmbient( n ) * 1.1 );
        if ( kind == ${M.window} ) col += vec3( 1.0, 0.56, 0.20 ) * vMat.y * ( uMood.z * 1.5 + uMood.y * 0.12 ) + skyAmbient( n ) * 0.22;
        gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  return { mesh, sites, dispose: () => { geometry.dispose(); material.dispose(); } };
}
