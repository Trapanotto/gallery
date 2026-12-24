import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FIR } from './fir-spec.ts';
import { OUTDOOR_GLSL, outdoorMaterial, type OutdoorUniforms } from './outdoor-shading.ts';
import { seeded } from './tree-geometry.ts';

const K = { bulb: 0, bauble: 1, straw: 2, timber: 3, iron: 4, earth: 5 } as const;

/** Lights, glass balls and straw stars; the boughs themselves come from the landscape's spruces. */
export function trimFir(outdoor: OutdoorUniforms, swayGlsl: string) {
  const rand = seeded(1224), parts: THREE.BufferGeometry[] = [], glow: number[] = [];
  const put = (g: THREE.BufferGeometry, kind: number, tint: THREE.ColorRepresentation) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    const n = flat.attributes.position.count, c = new THREE.Color(tint), a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b, kind], i * 4);
    flat.setAttribute('aLook', new THREE.BufferAttribute(a, 4));
    parts.push(flat);
  };
  const { height, radius, tub } = FIR;
  // The surface of the crown, measured from the top of the tub
  const skin = (t: number, a: number, out: number) => { const r = radius * Math.pow(1 - t, 0.86) * (0.74 + 0.26 * THREE.MathUtils.smoothstep(t, 0, 0.22)) * out + 0.04; return new THREE.Vector3(Math.cos(a) * r, tub + 0.62 + t * (height - 0.75), Math.sin(a) * r); };
  const bulbs = 210;
  for (let i = 0; i < bulbs; i++) {
    const t = 1 - Math.sqrt(1 - (i + 0.5) / bulbs) * 0.98; // evenly over a cone
    const p = skin(t, i * 2.39996 + rand() * 0.3, 0.80 + rand() * 0.16);
    p.y -= (1 - t) * 0.22;
    put(new THREE.OctahedronGeometry(0.021, 1).scale(1, 1.5, 1).translate(p.x, p.y, p.z), K.bulb, '#ffc07a');
    glow.push(p.x, p.y, p.z);
  }
  for (let i = 0; i < 54; i++) {
    const t = 0.03 + 0.86 * (1 - Math.sqrt(1 - (i + 0.5) / 54)), p = skin(t, i * 2.39996 + 1.1 + rand() * 0.4, 0.86), r = 0.062 + rand() * 0.024 * (1 - t);
    p.y -= (1 - t) * 0.30 + 0.05;
    if (i % 3 === 1) {
      // Straw star: eight flat stalks
      for (let k = 0; k < 4; k++) put(new THREE.BoxGeometry(0.25, 0.012, 0.006).rotateZ((k * Math.PI) / 4).rotateY(Math.PI / 2 - Math.atan2(p.z, p.x)).translate(p.x * 1.05, p.y, p.z * 1.05), K.straw, '#d9b56a');
      continue;
    }
    put(new THREE.SphereGeometry(r, 18, 12).translate(p.x, p.y, p.z), K.bauble, i % 3 ? '#8e1518' : '#b98a35');
    put(new THREE.CylinderGeometry(0.014, 0.014, 0.022, 8).translate(p.x, p.y + r + 0.006, p.z), K.iron, '#b9975a');
  }
  for (let k = 0; k < 4; k++) put(new THREE.BoxGeometry(k % 2 ? 0.46 : 0.62, 0.022, 0.012).rotateZ((k * Math.PI) / 4).translate(0, tub + height + 0.22, 0), K.straw, '#e6c173');
  // Half barrel with two hoops
  put(new THREE.CylinderGeometry(0.62, 0.52, tub, 32, 1, true).translate(0, tub / 2, 0), K.timber, '#ffffff');
  put(new THREE.CylinderGeometry(0.60, 0.57, 0.05, 32).translate(0, tub - 0.07, 0), K.earth, '#2a2018');
  for (const y of [0.12, 0.42]) put(new THREE.CylinderGeometry(0.545 + y * 0.15, 0.54 + y * 0.15 - 0.006, 0.045, 32, 1, true).translate(0, y, 0), K.iron, '#35322f');
  const geometry = mergeGeometries(parts, false)!;
  parts.forEach((g) => g.dispose());
  geometry.computeBoundingSphere();

  const own = { uRoot: { value: new THREE.Vector3(FIR.x, FIR.y, FIR.z) } };
  const place = `uniform vec3 uRoot; ${swayGlsl}
    vec3 onFir( vec3 p ) { return uRoot + ( p.y > ${(tub + 0.2).toFixed(2)} ? sway( p, uRoot, 0.0, ${(height + tub).toFixed(2)} ) : p ); }`;
  const material = outdoorMaterial(outdoor, own, {
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `${OUTDOOR_GLSL}${place}
      attribute vec4 aLook; varying vec3 vWp, vN, vLp; varying vec4 vLook;
      void main() { vLook = aLook; vN = normal; vLp = position; vWp = onFir( position ); gl_Position = projectionMatrix * viewMatrix * vec4( vWp, 1.0 ); }`,
    fragmentShader: /* glsl */ `${OUTDOOR_GLSL}
      varying vec3 vWp, vN, vLp; varying vec4 vLook;
      void main() {
        vec3 v = normalize( cameraPosition - vWp ), n = normalize( vN ); if ( dot( n, v ) < 0.0 ) n = -n;
        int kind = int( vLook.a + 0.5 ); vec3 c = vLook.rgb;
        float night = uMood.z;
        if ( kind == ${K.bulb} ) { gl_FragColor = vec4( aerial( vec3( 1.0, 0.60, 0.26 ) * ( 1.3 + uMood.y * 1.2 + night * 3.2 ), vWp ), 1.0 ); return; }
        float vis = smoothstep( 0.05, 0.9, dot( texture2D( tLight, terrainUv( vWp.xz ) ).rgb, uMood ) );
        if ( kind == ${K.timber} ) {
          float stave = atan( vLp.z, vLp.x ) * 4.456, gap = smoothstep( 0.46, 0.5, abs( fract( stave ) - 0.5 ) );
          c = mix( vec3( 0.20, 0.115, 0.058 ), vec3( 0.30, 0.19, 0.10 ), texture2D( tNoise, vec2( stave * 0.4, vLp.y * 0.12 ) ).r ) * ( 0.8 + 0.3 * fract( floor( stave ) * 0.618 ) ) * ( 1.0 - 0.7 * gap );
        }
        vec3 col = c * ( uSun * vis * max( dot( n, uSunDir ), 0.0 ) + skyAmbient( n ) * 1.1 + vec3( 1.0, 0.55, 0.22 ) * ( night * 0.55 + uMood.y * 0.08 ) );
        if ( kind == ${K.bauble} ) {
          vec3 r = reflect( -v, n ); float f = 0.35 + 0.65 * pow( 1.0 - max( dot( n, v ), 0.0 ), 4.0 );
          vec3 around = mix( vec3( 0.10, 0.12, 0.07 ) * dot( uSky, vec3( 0.6 ) ), mix( uHorizon, uZenith, clamp( r.y, 0.0, 1.0 ) ), smoothstep( -0.12, 0.10, r.y ) );
          col = col * 0.5 + around * f * mix( c * 1.6, vec3( 1.0 ), 0.25 ) + uSun * vis * pow( max( dot( r, uSunDir ), 0.0 ), 260.0 ) * 3.0
            + vec3( 1.0, 0.6, 0.27 ) * night * f * 0.45 * pow( 0.5 + 0.5 * sin( r.x * 23.0 ) * sin( r.y * 21.0 + 1.0 ), 9.0 );
        }
        gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
      }`,
  });
  // A soft halo round every light, and their shine on the paving
  const halo = new THREE.BufferGeometry();
  const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]], pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i < bulbs; i++) { for (const [a, b] of quad) { pos.push(...glow.slice(i * 3, i * 3 + 3)); uv.push(a, b); } idx.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)); }
  for (const [a, b] of quad) { pos.push(a * 4.4, 0.014, b * 4.4); uv.push(a + 4, b); }
  idx.push(...[0, 2, 1, 0, 3, 2].map((k) => bulbs * 4 + k));
  halo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  halo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  halo.setIndex(idx);
  const haloMaterial = outdoorMaterial(outdoor, own, {
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `${OUTDOOR_GLSL}${place}
      varying vec2 vQ; varying float vFloor;
      void main() {
        vFloor = step( 2.0, uv.x ); vQ = uv - vec2( 4.0 * vFloor, 0.0 );
        vec4 mv = viewMatrix * vec4( onFir( position ), 1.0 );
        mv.xy += vQ * 0.17 * ( 1.0 - vFloor ); mv.z += 0.10 * ( 1.0 - vFloor );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `${OUTDOOR_GLSL}
      varying vec2 vQ; varying float vFloor;
      void main() {
        float d = max( 1.0 - length( vQ ), 0.0 );
        float a = mix( d * d * d * 0.42, d * d * 0.20, vFloor ) * ( uMood.z + uMood.y * 0.22 );
        gl_FragColor = vec4( vec3( 1.0, 0.56, 0.22 ) * a, 1.0 );
      }`,
  });
  const lights = new THREE.Mesh(halo, haloMaterial);
  lights.renderOrder = 7;
  return { meshes: [new THREE.Mesh(geometry, material), lights], dispose: () => { geometry.dispose(); material.dispose(); halo.dispose(); haloMaterial.dispose(); } };
}
