import { heightDecoder, ENTRY_SIZE, expandEntryHeights } from './height-codec.ts';
import * as THREE from 'three';
import type { DetailWork } from './detail-work.ts';
import { raiseIsland, fillTerrainPositions, terrainGeometry } from './terrain-grid.ts';
import { assetUrl } from '../assets.ts';
import type { LightingMood, QualityPreset, WeatherMode } from './architecture-spec.ts';
import {
  OUTDOOR_GLSL, SHADOW_FRAGMENT_PARS, SHADOW_VERTEX_PARS, TERRAIN,
  applyOutdoorMood, createOutdoorUniforms, outdoorMaterial, type OutdoorUniforms,
} from './outdoor-shading.ts';
import { trimFir } from './fir.ts';
import { FIR, firSeason } from './fir-spec.ts';
import { createHamlet } from './hamlet.ts';
import { ISLAND, ISLAND_TREES, islandHeight, toLocal, toWorld } from './pavilion-spec.ts';
import { textures } from './texture-stream.ts';
import { FAR_VIEWS, TREE_KINDS, buildSpruce, seeded } from './tree-geometry.ts';

const { size: SIZE, x0: X0, z0: Z0, lakeY: LAKE_Y } = TERRAIN;
const HEIGHT_PX = 512;

export interface HeightField {
  data: Float32Array;
  at: (x: number, z: number) => number;
}

async function pixels(url: string, size: number): Promise<Uint8ClampedArray> {
  const res = await fetch(assetUrl(url));
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try { return readPixels(bitmap, size); } finally { bitmap.close(); }
}

function readPixels(bitmap: ImageBitmap, size: number): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

/** 16-bit height differences packed into the red and green channel of a lossless image. */
export function loadHeightField(work?: DetailWork): Promise<HeightField> {
  const size = work ? HEIGHT_PX : ENTRY_SIZE;
  return pixels(work ? '/landscape/height-delta.webp' : '/landscape/height-entry.webp', size).then(async (px) => {
    const n = HEIGHT_PX;
    const decoder = heightDecoder(px, size);
    if (work) {
      if (!await work.chunks(size, 8, decoder.rows)) throw new Error('Scene disposed');
    } else decoder.rows(0, size);
    const data = work ? decoder.data : expandEntryHeights(decoder.data);
    raiseIsland(data, n);
    const at = (x: number, z: number) => {
      const fx = Math.min(n - 1.001, Math.max(0, ((x - X0) / SIZE) * n - 0.5));
      const fz = Math.min(n - 1.001, Math.max(0, ((z - Z0) / SIZE) * n - 0.5));
      const i = Math.floor(fz) * n + Math.floor(fx);
      const u = fx % 1;
      const v = fz % 1;
      return (data[i] * (1 - u) + data[i + 1] * u) * (1 - v) + (data[i + n] * (1 - u) + data[i + n + 1] * u) * v;
    };
    return { data, at };
  });
}

/** Meadow colour is shared by the ground and the blades standing on it. */
const MEADOW_GLSL = /* glsl */ `
vec3 meadowTint( vec2 xz ) {
  vec3 a = textureLod( tNoise, xz * 0.0065, 1.0 ).rgb, b = textureLod( tNoise, xz * 0.047 + 0.37, 1.0 ).rgb;
  float dry = clamp( ( a.r - 0.5 ) * 1.5 + ( b.g - 0.5 ) * 0.8 + 0.42, 0.0, 1.0 );
  return mix( vec3( 0.058, 0.098, 0.022 ), vec3( 0.150, 0.150, 0.046 ), dry ) * ( 0.80 + 0.42 * b.b );
}`;

function terrainMaterial(outdoor: OutdoorUniforms): THREE.ShaderMaterial {
  const flat = { flipY: false } as const;
  const clamp = { flipY: false, wrap: false, anisotropy: 4, priority: 1 } as const;
  return outdoorMaterial(outdoor, {
    tNormal: { value: textures.get('/landscape/normal.webp', { ...clamp, fill: [128, 128, 250] }) },
    tCover: { value: textures.get('/landscape/cover.webp', { ...clamp, priority: 0.5, fill: [0, 120, 220] }) },
    tRock: { value: textures.get('/landscape/rock.webp', { ...flat, fill: [128, 128, 128] }) },
    tGrass: { value: textures.get('leaf_grass_albedo', { srgb: true, fill: [84, 104, 48] }) },
    tGrassData: { value: textures.get('leaf_grass_data', { fill: [128, 128, 255] }) },
    tPebbles: { value: textures.get('pebbles_albedo', { srgb: true }) },
  }, {
    shadows: true,
    vertexShader: `${SHADOW_VERTEX_PARS}
      varying vec3 vWp;
      void main() {
        vec4 worldPosition = vec4( position, 1.0 );
        vWp = position;
        vec3 transformedNormal = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );
        #include <shadowmap_vertex>
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }`,
    fragmentShader: `${SHADOW_FRAGMENT_PARS}${OUTDOOR_GLSL}${MEADOW_GLSL}
      uniform sampler2D tNormal, tCover, tRock, tGrass, tGrassData, tPebbles;
      varying vec3 vWp;
      vec3 rockAt( vec3 p, vec3 w ) {
        return texture2D( tRock, p.zy ).rgb * w.x + texture2D( tRock, p.xz ).rgb * w.y + texture2D( tRock, p.xy ).rgb * w.z;
      }
      void main() {
        vec2 uv = terrainUv( vWp.xz );
        vec3 nt = texture2D( tNormal, uv ).rgb;
        vec3 N = vec3( nt.r * 2.0 - 1.0, nt.b, nt.g * 2.0 - 1.0 );
        N = normalize( N );
        vec3 cover = texture2D( tCover, uv ).rgb;
        float dist = distance( cameraPosition, vWp );
        float near = 1.0 - smoothstep( 25.0, 90.0, dist );
        vec3 n1 = texture2D( tNoise, vWp.xz * 0.021 ).rgb;
        vec3 n2 = texture2D( tNoise, vWp.xz * 0.19 ).rgb;

        // Rock: large broken faces, fine joints up close
        vec3 w = pow( abs( N ), vec3( 5.0 ) ); w /= w.x + w.y + w.z;
        vec3 tilt = vec3( vWp.x, vWp.y * 1.15 + vWp.x * 0.16 + vWp.z * 0.07, vWp.z );
        // Seen across the lake one scale would repeat like cloth: bend the lookup, lay a
        // turned and a much larger copy over it, and let the finest joints go
        float wide = smoothstep( 120.0, 380.0, dist );
        vec3 bend = texture2D( tNoise, vWp.xz * 0.0052 + vWp.y * 0.0031 ).rgb - 0.5;
        tilt += bend * 11.0; // more than this folds the strata into marbling
        vec3 turned = vec3( tilt.x * 0.80 - tilt.y * 0.60, tilt.x * 0.60 + tilt.y * 0.80, tilt.z * 0.86 + tilt.y * 0.51 );
        vec3 rA = rockAt( tilt / 74.0, w ), rB = rockAt( tilt / 12.0, w ), rC = rockAt( turned / 213.0, w );
        float tone = mix( rA.b * 0.62 + rB.b * 0.38, rC.b * 0.62 + rA.b * 0.30 + rB.b * 0.08, wide );
        vec2 bump = ( rA.rg - 0.5 ) * mix( 1.6, 1.05, wide ) + ( rB.rg - 0.5 ) * mix( 1.25, 0.25, wide ) + ( rC.rg - 0.5 ) * 1.5 * wide;
        vec3 T = normalize( cross( vec3( 0.0, 1.0, 0.0 ), N ) + vec3( 1e-4, 0.0, 0.0 ) ), B = cross( N, T );
        vec3 rockN = normalize( N + T * bump.x + B * bump.y );
        vec3 rock = mix( vec3( 0.088, 0.090, 0.094 ), vec3( 0.385, 0.378, 0.362 ), smoothstep( 0.27, 0.74, tone ) );
        // Water runs darker down the fall line; far faces keep to a narrower range
        float gully = texture2D( tNoise, vec2( dot( vWp.xz, normalize( vec2( -N.z, N.x ) + 1e-4 ) ) * 0.0085, vWp.y * 0.0016 ) ).r;
        float streak = texture2D( tNoise, vec2( dot( vWp.xz, normalize( vec2( -N.z, N.x ) + 1e-4 ) ) * 0.021, vWp.y * 0.0036 ) ).g;
        rock = mix( rock, mix( vec3( 0.168, 0.170, 0.174 ), vec3( 0.330, 0.324, 0.312 ), smoothstep( 0.30, 0.70, tone * 0.52 + streak * 0.28 + gully * 0.20 ) ), wide );
        rock = mix( rock, rock * vec3( 1.12, 0.99, 0.84 ), smoothstep( 0.45, 0.75, n1.g ) * 0.55 );

        // Meadow up close is a carpet of blades, further away only its colour
        vec3 tint = meadowTint( vWp.xz );
        vec3 g1 = texture2D( tGrass, vWp.xz / 1.9 ).rgb, g2 = texture2D( tGrass, vWp.zx / 6.7 ).rgb;
        vec3 blades = mix( g2, g1, near * 0.75 );
        vec3 grass = tint * mix( 1.0, dot( blades, vec3( 0.34, 0.5, 0.16 ) ) / 0.105, 0.30 + 0.55 * near );
        float alp = smoothstep( 60.0, 150.0, vWp.y );
        grass = mix( grass, vec3( 0.135, 0.122, 0.060 ) * ( 0.7 + 0.6 * n2.g ), alp * 0.85 );
        grass = mix( grass, dot( grass, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 0.80, 1.0, 1.05 ), uStars * 0.7 ); // moonlight has no green
        vec3 gd = texture2D( tGrassData, vWp.xz / 1.9 ).rgb;
        vec3 grassN = normalize( N + vec3( gd.r - 0.5, 0.0, 0.5 - gd.g ) * 0.9 * near );

        float litter = smoothstep( 0.25, 0.75, cover.g + ( n2.r - 0.5 ) * 0.5 );
        vec3 ground = mix( grass, vec3( 0.034, 0.034, 0.018 ) * ( 0.7 + 0.7 * n2.b ), litter * 0.88 );

        // Pebble beach with a wet edge
        float beach = 1.0 - smoothstep( -1.46, -1.22, vWp.y + ( n2.g - 0.5 ) * 0.30 );
        vec3 stones = texture2D( tPebbles, vWp.xz / 2.6 ).rgb * mix( vec3( 0.86, 0.90, 0.92 ), vec3( 1.1 ), n1.b );
        stones *= mix( 0.42, 1.0, smoothstep( -1.60, -1.44, vWp.y ) );
        ground = mix( ground, stones, beach );

        // A drip strip of round pebbles runs round the wings behind a steel edge, the lawn
        // beyond it is damp; beside the walks the gravel has strayed into the grass
        float steel = 0.0;
        if ( dist < 90.0 && vWp.y > -1.5 && vWp.y < 0.6 ) {
          vec2 q = abs( vec2( abs( vWp.x ) - 36.05, vWp.z + 7.0 ) ) - vec2( 18.72, 21.80 );
          float wall = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 );
          float strip = 1.0 - smoothstep( 0.640, 0.655, wall );
          vec3 round1 = texture2D( tPebbles, vWp.xz / 1.7 ).rgb;
          ground = mix( ground, ground * vec3( 0.62, 0.70, 0.60 ), 1.0 - smoothstep( 0.6, 2.4, wall + ( n2.g - 0.5 ) * 1.6 ) );
          ground = mix( ground, round1 * mix( 0.62, 1.25, smoothstep( 0.0, 0.5, wall ) ) * vec3( 1.08, 1.04, 0.98 ), strip );
          steel = smoothstep( 0.625, 0.640, wall ) * ( 1.0 - smoothstep( 0.665, 0.680, wall ) ) * ( 1.0 - smoothstep( 25.0, 50.0, dist ) );
          vec2 g = abs( vec2( abs( vWp.x ) - 25.0, vWp.z - 32.4 ) ) - vec2( 1.6, 16.6 );
          float walk = length( max( g, 0.0 ) );
          if ( vWp.z > 49.0 ) { float s = max( 0.0, vWp.z - 62.0 ); walk = min( walk, max( 0.0, abs( vWp.x + 0.011 * s * s ) - 1.75 ) ); }
          float stray = 1.0 - smoothstep( 0.05, 0.62, walk + ( n2.r - 0.5 ) * 0.7 + ( round1.g - 0.35 ) * 0.5 );
          ground = mix( ground, mix( vec3( 0.075, 0.062, 0.040 ), round1 * 0.95, 0.55 ), stray * 0.85 );
        }

        float slope = 1.0 - N.y;
        float scree = smoothstep( 95.0, 150.0, vWp.y + ( n1.r - 0.5 ) * 90.0 ) * 0.75;
        ground = mix( ground, mix( rock, vec3( 0.235, 0.225, 0.205 ), 0.65 ) * ( 0.75 + 0.5 * n2.r ), scree );
        float rocky = smoothstep( 0.17, 0.30, slope + ( tone - 0.5 ) * 0.28 + ( n1.g - 0.5 ) * 0.10 );
        vec3 albedo = mix( ground, rock, rocky );
        albedo = mix( albedo, vec3( 0.045, 0.032, 0.024 ), steel );
        vec3 n = normalize( mix( grassN, rockN, max( rocky, scree * 0.6 ) ) );

        // Snow lies on ledges first and leaves the steep joints open
        float ledge = smoothstep( 0.30, 0.62, n.y + ( tone - 0.5 ) * 0.3 );
        float snow = smoothstep( 0.28, 0.62, cover.r + ( n2.g - 0.5 ) * 0.30 + ( tone - 0.5 ) * 0.5 ) * ledge;
        float fresh = uSnow * smoothstep( 0.56, 0.80, n.y + ( n2.r - 0.5 ) * 0.25 + ( tone - 0.5 ) * 0.3 ) * ( 1.0 - beach * 0.8 ) * ( 1.0 - litter * 0.55 );
        snow = max( snow, fresh );
        // Wind-packed crust and softer drifts, so that a white meadow still has a surface
        vec3 white = vec3( 0.80, 0.83, 0.87 ) * mix( 1.0, 0.30 + 0.34 * n1.r + 0.30 * n2.g, ( 1.0 - wide ) * uSnow );
        albedo = mix( albedo, white, snow );
        n = normalize( mix( n, N, snow * 0.65 ) );

        float vis = dot( texture2D( tLight, uv ).rgb, uMood );
        vis = smoothstep( 0.02, 0.98, vis );
        if ( dist < 220.0 ) vis *= getShadowMask();
        float ao = mix( 0.35, 1.0, cover.b * cover.b ) * mix( 1.0, 0.45, litter );
        ao *= mix( 1.0, 0.55 + 0.75 * tone, rocky * ( 1.0 - snow ) * ( 1.0 - wide ) );
        vec3 col = albedo * ( uSun * vis * max( dot( n, uSunDir ), 0.0 ) * mix( 1.0, 0.6, litter ) + skyAmbient( n ) * ao * 1.3 );
        col += albedo * uSun * vis * 0.05 * ( 1.0 - rocky );
        gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
      }`,
  });
}

// ---------------------------------------------------------------- vegetation

const FAR_VERTEX = /* glsl */ `
  attribute vec4 iPos; attribute vec4 iVar;
  uniform vec2 uDims[ ${TREE_KINDS.length} ];
  uniform float uRise;
  varying vec2 vUv, vCell, vAo; varying vec3 vWp, vRight, vTo; varying float vBlend, vVis; varying vec3 vTint;
  void main() {
    int kind = int( iVar.x + 0.5 );
    vec2 dims = uDims[ kind ] * iPos.w;
    vec3 to = cameraPosition - iPos.xyz; to.y = 0.0; to = normalize( to );
    vec3 right = vec3( to.z, 0.0, -to.x );
    float a = ( atan( to.x, to.z ) - iVar.y ) / 6.2831853 * ${FAR_VIEWS}.0;
    a = mod( a, ${FAR_VIEWS}.0 );
    vCell = vec2( floor( a ), mod( floor( a ) + 1.0, ${FAR_VIEWS}.0 ) );
    vBlend = smoothstep( 0.2, 0.8, fract( a ) );
    vUv = vec2( position.x * 0.494 + 0.5, float( kind ) );
    vAo = vec2( position.y, 0.0 );
    vec3 wp = iPos.xyz + right * position.x * dims.x + vec3( 0.0, position.y * dims.y, 0.0 );
    wp += right * position.y * position.y * sin( uTime * 0.7 + iPos.x * 0.21 + iPos.z * 0.17 ) * 0.012 * dims.y;
    vWp = wp; vRight = right; vTo = to;
    vVis = smoothstep( 0.05, 0.9, dot( textureLod( tLight, terrainUv( iPos.xz ), 0.0 ).rgb, uMood ) );
    vTint = vec3( iVar.z, iVar.w, 1.0 );
    gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
  }`;

const FAR_FRAGMENT = /* glsl */ `
  uniform sampler2D tFar, tFarData;
  varying vec2 vUv, vCell, vAo; varying vec3 vWp, vRight, vTo; varying float vBlend, vVis; varying vec3 vTint;
  void main() {
    vec2 grid = vec2( ${FAR_VIEWS}.0, ${TREE_KINDS.length}.0 );
    float y = 1.0 - clamp( vAo.x, 0.004, 0.996 );
    vec2 a = vec2( vCell.x + vUv.x, vUv.y + y ) / grid, b = vec2( vCell.y + vUv.x, vUv.y + y ) / grid;
    // Explicit gradients: the cell index jumps between neighbouring pixels
    vec2 gx = dFdx( vec2( vUv.x, y ) ) / grid, gy = dFdy( vec2( vUv.x, y ) ) / grid;
    vec3 da = textureGrad( tFarData, a, gx, gy ).rgb, db = textureGrad( tFarData, b, gx, gy ).rgb;
    vec3 d = mix( da, db, vBlend );
    float lod = log2( max( length( gx ), length( gy ) ) * 1536.0 );
    // No two crowns share an outline: boughs are missing here and there
    float torn = ( texture2D( tNoise, vec2( vUv.x * 0.55, y * 1.5 ) + vTint.xy * 13.0 ).r - 0.5 ) * smoothstep( 0.10, 0.42, abs( vUv.x - 0.5 ) * 2.0 + 0.08 );
    if ( d.b - max( torn, 0.0 ) * ( vUv.y > 3.5 ? 0.25 : 1.5 ) < mix( 0.46, 0.27, clamp( lod * 0.4, 0.0, 1.0 ) ) ) discard;
    vec3 albedo = mix( textureGrad( tFar, a, gx, gy ).rgb, textureGrad( tFar, b, gx, gy ).rgb, vBlend );
    vec3 nv = vec3( d.rg * 2.0 - 1.0, 0.0 ); nv.z = sqrt( max( 0.0, 1.0 - dot( nv.xy, nv.xy ) ) );
    vec3 n = normalize( vRight * nv.x + vec3( 0.0, nv.y, 0.0 ) + vTo * nv.z );
    albedo *= vTint.x * mix( vec3( 1.0 ), vec3( 1.22, 1.02, 0.72 ), vTint.y );
    // Conifers: less teal, darker skirts, no two quite the same green
    if ( vUv.y < 3.5 ) albedo = mix( vec3( dot( albedo, vec3( 0.3, 0.6, 0.1 ) ) ), albedo, 0.80 ) * mix( vec3( 1.16, 0.98, 0.78 ), vec3( 0.96, 0.95, 0.92 ), vTint.y * 2.2 );
    // Broadleaf crowns towards olive, so they sit in the forest instead of glowing in front of it
    if ( vUv.y > 3.5 ) albedo = mix( vec3( dot( albedo, vec3( 0.3, 0.6, 0.1 ) ) ), albedo, 0.70 ) * vec3( 0.86, 0.76, 0.80 );
    if ( uSnow > 0.0 ) {
      vec2 at = vec2( vUv.x, vAo.x * 2.0 ) + vTint.xy * 9.0;
      float clump = texture2D( tNoise, at * 0.9 ).g, fine = texture2D( tNoise, at * 2.6 ).r;
      if ( vUv.y > 3.5 ) {
        // Birch and maple have shed: a few rusty leaves and rimed twigs
        if ( albedo.g > albedo.r * 1.12 && fine > 0.47 ) discard;
        albedo = mix( vec3( 0.105, 0.080, 0.058 ), vec3( 0.46, 0.50, 0.55 ), smoothstep( 0.40, 0.62, clump ) );
      } else {
        // Snow lies in pads on the boughs; the needles between them stay dark
        float hold = 0.30 + 0.50 * fract( vTint.x * 57.0 );
        albedo *= vec3( 0.62, 0.60, 0.72 );
        vec2 bough = vec2( at.x * 1.6, at.y * 5.2 );
        float lay = texture2D( tNoise, bough ).b * 0.5 + texture2D( tNoise, bough * 2.3 ).r * 0.5;
        float pad = smoothstep( 0.63, 0.77, lay + ( n.y - 0.42 ) * 0.40 + ( vAo.x - 0.5 ) * 0.10 );
        albedo = mix( albedo, vec3( 0.66, 0.71, 0.78 ), pad * hold );
      }
    }
    float ao = mix( mix( 0.28, 0.24, uSnow ), 0.95, smoothstep( 0.0, 0.8, vAo.x ) );
    vec3 v = normalize( cameraPosition - vWp );
    vec3 col = leafLight( albedo, n, v, vVis * mix( 0.45, 1.0, smoothstep( 0.05, 0.6, vAo.x ) ), ao );
    gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
  }`;

const SWAY_GLSL = /* glsl */ `
  vec3 sway( vec3 p, vec3 root, float weight, float height ) {
    float h = p.y / height, ph = root.x * 0.21 + root.z * 0.17;
    float gust = sin( uTime * 0.7 + ph ) * 0.6 + sin( uTime * 1.63 + ph * 2.1 ) * 0.4;
    p.xz += vec2( 0.8, 0.45 ) * gust * h * h * height * 0.009;
    p += vec3( 0.35, 0.5, 0.3 ) * sin( uTime * 2.6 + p.x * 2.3 + p.z * 1.9 + p.y * 1.3 + ph ) * weight * 0.028;
    return p;
  }`;

const LEAF_VERTEX = `${SHADOW_VERTEX_PARS}${OUTDOOR_GLSL}${SWAY_GLSL}
  uniform float uHeight;
  varying vec2 vUv; varying vec3 vWp, vN, vTint; varying float vAo, vVis;
  void main() {
    vUv = uv; vAo = color.r; vTint = instanceColor;
    vec3 root = instanceMatrix[ 3 ].xyz;
    vec3 p = sway( position, root, color.g, uHeight );
    vec4 worldPosition = instanceMatrix * vec4( p, 1.0 );
    vWp = worldPosition.xyz;
    vN = normalize( mat3( instanceMatrix ) * normal );
    vVis = smoothstep( 0.05, 0.9, dot( textureLod( tLight, terrainUv( root.xz ), 0.0 ).rgb, uMood ) );
    vec3 transformedNormal = mat3( viewMatrix ) * vN;
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }`;

const LEAF_FRAGMENT = `${SHADOW_FRAGMENT_PARS}${OUTDOOR_GLSL}
  uniform sampler2D tLeaf, tLeafData; uniform float uPx, uSheds; uniform vec3 uString;
  varying vec2 vUv; varying vec3 vWp, vN, vTint; varying float vAo, vVis;
  void main() {
    vec3 d = texture2D( tLeafData, vUv ).rgb;
    float lod = log2( max( length( dFdx( vUv ) ), length( dFdy( vUv ) ) ) * uPx );
    if ( d.b < mix( 0.48, mix( 0.30, 0.24, uSheds ), clamp( lod * 0.28, 0.0, 1.0 ) ) ) discard;
    // One twig in five keeps its withered leaves through the winter
    if ( uSnow * uSheds > 0.5 && fract( vAo * 313.7 ) > 0.20 ) discard;
    vec3 albedo = texture2D( tLeaf, vUv ).rgb * vTint;
    albedo = mix( albedo, mix( albedo * 0.62, dot( albedo, vec3( 0.5 ) ) * vec3( 0.54, 0.45, 0.37 ), uSheds ), uSnow );
    vec3 px = dFdx( vWp ), py = dFdy( vWp ); vec2 ux = dFdx( vUv ), uy = dFdy( vUv );
    vec3 T = normalize( px * uy.y - py * ux.y + 1e-6 ), B = normalize( py * ux.x - px * uy.x + 1e-6 );
    vec2 t = ( d.rg * 2.0 - 1.0 ) * ( 1.0 - clamp( lod * 0.2, 0.0, 0.8 ) );
    vec3 n = normalize( normalize( vN ) + ( T * t.x + B * t.y ) * 0.55 );
    albedo = mix( albedo, vec3( 0.76, 0.80, 0.85 ), uSnow * smoothstep( 0.52, 0.82, n.y ) * smoothstep( 0.35, 0.8, vAo ) * mix( 0.85, 0.58, uSheds ) );
    float vis = vVis * getShadowMask();
    vec3 col = leafLight( albedo, n, normalize( cameraPosition - vWp ), vis, vAo ) + albedo * dot( uString, uMood ) * vec3( 1.0, 0.56, 0.24 ) * vAo * vAo;
    gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
  }`;

const WOOD_FRAGMENT = `${SHADOW_FRAGMENT_PARS}${OUTDOOR_GLSL}
  uniform sampler2D tBark, tBarkNormal; uniform vec3 uBark;
  varying vec2 vUv; varying vec3 vWp, vN, vTint; varying float vAo, vVis;
  void main() {
    vec3 n = normalize( vN );
    vec2 t = texture2D( tBarkNormal, vUv ).rg * 2.0 - 1.0;
    vec3 T = normalize( cross( vec3( 0.0, 1.0, 0.0 ), n ) + 1e-5 );
    n = normalize( n + T * t.x * 0.9 + vec3( 0.0, t.y * 0.6, 0.0 ) );
    vec3 albedo = texture2D( tBark, vUv ).rgb * uBark;
    vec3 col = albedo * ( uSun * vVis * getShadowMask() * max( dot( n, uSunDir ), 0.0 ) + skyAmbient( n ) * 0.8 );
    gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
  }`;

const GRASS_VERTEX = `${SHADOW_VERTEX_PARS}${OUTDOOR_GLSL}${MEADOW_GLSL}
  attribute vec4 iPos; attribute vec4 iVar;
  uniform float uReach;
  varying vec3 vWp, vN, vCol; varying float vH;
  void main() {
    float d = distance( cameraPosition.xz, iPos.xz );
    float keep = 1.0 - smoothstep( uReach * 0.6, uReach, d + iVar.z * uReach * 0.3 );
    keep *= 1.0 - uSnow * step( 0.26, iVar.z ); // under snow only the strongest stalks show
    float c = cos( iVar.x ), s = sin( iVar.x );
    vec3 p = position * vec3( iPos.w, iPos.w * iVar.y * keep, iPos.w );
    p.xz = mat2( c, -s, s, c ) * p.xz;
    float gust = textureLod( tNoise, iPos.xz * 0.02 + uTime * vec2( 0.018, 0.011 ), 0.0 ).r - 0.4;
    p.xz += vec2( 0.8, 0.5 ) * uv.y * uv.y * ( gust * 0.34 + sin( uTime * 2.4 + iPos.x * 3.1 ) * 0.03 ) * iPos.w * iVar.y;
    vec4 worldPosition = vec4( iPos.xyz + p, 1.0 );
    vWp = worldPosition.xyz; vH = uv.y;
    vN = normalize( vec3( c * normal.x + s * normal.z, 1.3, -s * normal.x + c * normal.z ) );
    vec3 tint = meadowTint( iPos.xz );
    vCol = mix( tint * 1.25, vec3( 0.23, 0.19, 0.085 ), iVar.w * 0.65 );
    vCol = mix( vCol, vec3( 0.72, 0.75, 0.80 ), uSnow * 0.55 );
    vec3 transformedNormal = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }`;
const GRASS_FRAGMENT = `${SHADOW_FRAGMENT_PARS}${OUTDOOR_GLSL}
  varying vec3 vWp, vN, vCol; varying float vH;
  void main() {
    vec3 albedo = vCol * mix( 0.62, 1.25, vH );
    vec3 col = leafLight( albedo, normalize( vN ), normalize( cameraPosition - vWp ), getShadowMask(), mix( 0.6, 1.0, vH ) );
    gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
  }`;

const ROCK_VERTEX = `${SHADOW_VERTEX_PARS}
  varying vec3 vWp, vN, vLp;
  #ifdef PEBBLE
    varying float vOwn;
  #endif
  void main() {
    vec4 worldPosition = instanceMatrix * vec4( position, 1.0 );
    vWp = worldPosition.xyz; vLp = position;
    #ifdef PEBBLE
      vOwn = fract( sin( dot( instanceMatrix[3].xz, vec2( 12.99, 78.23 ) ) ) * 437.58 );
    #endif
    vN = normalize( mat3( instanceMatrix ) * normal );
    vec3 transformedNormal = mat3( viewMatrix ) * vN;
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }`;
const ROCK_FRAGMENT = `${SHADOW_FRAGMENT_PARS}${OUTDOOR_GLSL}
  uniform sampler2D tRock;
  varying vec3 vWp, vN, vLp;
  #ifdef PEBBLE
    varying float vOwn;
  #endif
  void main() {
    vec3 N = normalize( vN ), w = pow( abs( N ), vec3( 4.0 ) ); w /= w.x + w.y + w.z;
    vec3 p = vWp / 3.4;
    vec3 r = texture2D( tRock, p.zy ).rgb * w.x + texture2D( tRock, p.xz ).rgb * w.y + texture2D( tRock, p.xy ).rgb * w.z;
    vec3 fine = texture2D( tNoise, vWp.xz * 1.7 + vWp.y ).rgb;
    vec3 T = normalize( cross( vec3( 0.0, 1.0, 0.01 ), N ) + 1e-5 ), B = cross( N, T );
    vec3 n = normalize( N + T * ( r.r - 0.5 ) * 1.3 + B * ( r.g - 0.5 ) * 1.3 );
    vec3 albedo = mix( vec3( 0.12, 0.118, 0.112 ), vec3( 0.36, 0.345, 0.315 ), smoothstep( 0.25, 0.75, r.b ) ) * ( 0.8 + 0.4 * fine.g );
    albedo *= vec3( 1.10, 1.04, 0.94 ); // the sky already makes the shaded sides blue
    float moss = smoothstep( 0.45, 0.8, n.y ) * smoothstep( 0.48, 0.66, fine.r ) * smoothstep( -1.3, -0.8, vWp.y );
    albedo = mix( albedo, vec3( 0.060, 0.080, 0.022 ), moss * 0.8 );
    #ifdef PEBBLE
      // The lake brings limestone, granite, a little red radiolarite
      vec3 own = vOwn < 0.45 ? vec3( 0.40, 0.385, 0.35 ) : vOwn < 0.72 ? vec3( 0.27, 0.27, 0.265 ) : vOwn < 0.88 ? vec3( 0.42, 0.35, 0.27 ) : vOwn < 0.95 ? vec3( 0.29, 0.19, 0.155 ) : vec3( 0.58, 0.56, 0.52 );
      albedo = own * ( 0.78 + 0.3 * fine.g + 0.2 * r.b ) * ( 0.62 + 0.38 * smoothstep( -0.5, 0.3, vLp.y ) );
    #endif
    albedo *= mix( 0.38, 1.0, smoothstep( -1.58, -1.38, vWp.y + ( fine.b - 0.5 ) * 0.12 ) );
    albedo = mix( albedo, vec3( 0.80, 0.83, 0.87 ), uSnow * smoothstep( 0.55, 0.8, n.y ) );
    float vis = smoothstep( 0.05, 0.9, dot( texture2D( tLight, terrainUv( vWp.xz ) ).rgb, uMood ) ) * getShadowMask();
    vec3 col = albedo * ( uSun * vis * max( dot( n, uSunDir ), 0.0 ) + skyAmbient( n ) * 1.1 );
    gl_FragColor = vec4( aerial( col, vWp ), 1.0 );
  }`;

const rectDistance = (x: number, z: number, x0: number, x1: number, z0: number, z1: number) =>
  Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
/** Distance to anywhere a visitor can stand or row. */
const zoneDistance = (x: number, z: number) => Math.min(
  rectDistance(x, z, -22, 22, 25, 48),
  rectDistance(x, z, -18, 18, -49, -37),
  rectDistance(x, z, -36, 36, -112, -52) + 8,
);
const onBuilding = (x: number, z: number, margin: number) =>
  rectDistance(x, z, -57, 57, -37, 17) < margin || rectDistance(x, z, -24, 24, 14, 49.5) < margin || rectDistance(x, z, -19, 19, -50, -36) < margin;

/** The walls themselves; trees keep the wider distance above, grass grows right up. */
const onHouse = (x: number, z: number, margin: number) =>
  rectDistance(Math.abs(x), z, 15, 54.77, -28.8, 14.8) < margin || rectDistance(x, z, -24, 24, 14, 49.5) < margin || rectDistance(x, z, -19, 19, -50, -28) < margin;

export interface LandscapeOptions {
  field: HeightField;
  compact: boolean;
  /** Small spruces standing in planters: x, y, z, scale. */
  potted: Array<[number, number, number, number]>;
}

export interface Landscape {
  group: THREE.Group;
  uniforms: OutdoorUniforms;
  field: HeightField;
  heightTexture: THREE.DataTexture;
  setMood: (mood: LightingMood) => void;
  setWeather: (mode: WeatherMode) => void;
  setQualityTier: (preset: QualityPreset) => void;
  /** The gallery wings only see the sky, so everything below it can rest. */
  setGroundVisible: (visible: boolean) => void;
  update: (time: number) => void;
  /** Called once the forest has been planted, so shadows can be redrawn. */
  onPlanted: (cb: () => void) => void;
  refineTerrain: (work: DetailWork) => Promise<void>;
  /** World-space positions of far-shore hamlet buildings (chalets, chapel, boathouse, barns). */
  sites: Array<[number, number, number]>;
  dispose: () => void;
}

const DENSITY: Record<QualityPreset, { far: number; grass: number; reach: number }> = {
  ultra: { far: 1, grass: 1, reach: 46 },
  high: { far: 1, grass: 0.8, reach: 40 },
  standard: { far: 0.7, grass: 0.4, reach: 30 },
  mobile: { far: 0.45, grass: 0.2, reach: 21 },
};

export function createLandscape({ field, compact, potted }: LandscapeOptions): Landscape {
  const group = new THREE.Group();
  const outdoor = createOutdoorUniforms();
  applyOutdoorMood(outdoor, 'morning');
  outdoor.tLight.value = textures.get('/landscape/light.webp', { flipY: false, wrap: false, anisotropy: 4, priority: 1, fill: [255, 255, 255] });
  outdoor.tNoise.value = textures.get('/landscape/noise.webp', { flipY: false, priority: 1 });
  for (const [slot, name, fill] of [['tCloudLight', 'clouds_light', [150, 150, 150]], ['tCloudCover', 'clouds_cover', [0, 200, 200]]] as const) {
    const t = textures.get(name, { anisotropy: 1, priority: 1, fill: [...fill] });
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    outdoor[slot].value = t;
  }
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T): T => { disposables.push(o); return o; };
  const plain = (o: THREE.Object3D) => {
    o.userData.skipGTAO = true;
    o.userData.skipReflector = true;
    o.frustumCulled = false;
    group.add(o);
    return o;
  };

  // Sky: drawn after everything opaque, on the far plane
  const skyMat = track(outdoorMaterial(outdoor, {}, {
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); gl_Position = p.xyww; gl_Position.z *= 0.999999; }',
    fragmentShader: `${OUTDOOR_GLSL} varying vec3 vDir;
      void main() {
        vec3 d = normalize( vDir );
        vec3 col = skyColor( normalize( vec3( d.x, max( d.y, 0.0 ), d.z ) ), 1.0 );
        float m = pow( max( dot( d, uSunDir ), 0.0 ), 6.0 );
        col = mix( col, mix( uHazeCol, uHazeSun, m * 0.6 ), ( 1.0 - exp( -uHaze * 160.0 ) ) * exp( -max( d.y, 0.0 ) * 9.0 ) * 0.9 );
        gl_FragColor = vec4( col, 1.0 );
      }`,
  }));
  const sky = new THREE.Mesh(track(new THREE.SphereGeometry(10, 32, 16)), skyMat);
  sky.renderOrder = 5;
  plain(sky);

  const ground = new THREE.Mesh(track(terrainGeometry(field, compact ? 200 : 340)), track(terrainMaterial(outdoor)));
  ground.receiveShadow = true;
  plain(ground);

  // The lake reads its depth from the same heights
  const half = new Uint16Array(field.data.length);
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(field.data[i]);
  const heightTexture = track(new THREE.DataTexture(half, HEIGHT_PX, HEIGHT_PX, THREE.RedFormat, THREE.HalfFloatType));
  heightTexture.minFilter = heightTexture.magFilter = THREE.LinearFilter;
  heightTexture.needsUpdate = true;

  // Trees: full geometry near the paths, view-dependent impostors beyond
  const nearCap = compact ? 26 : 70;
  const trees = TREE_KINDS.map((k) => k.build(compact ? 5 : 8)); // finer boughs than the photographed far trees
  trees.forEach((t) => { track(t.foliage); track(t.wood); });
  let potMaterials: { leaf: THREE.Material; lit: () => THREE.Material; wood: THREE.Material; depth: THREE.Material } | undefined;
  const sides = [0, 1, 2, 3, 4, 5]; // one set per side of the house, so that only those in view are drawn
  const near = TREE_KINDS.map((kind, i) => {
    const px = kind.card === 'spruce' ? 1024 : 512;
    const leafMaps = {
      tLeaf: { value: textures.get(`leaf_${kind.card === 'spruce' ? 'twig' : kind.card}_albedo`, { srgb: true, priority: 1, wrap: false }) },
      tLeafData: { value: textures.get(`leaf_${kind.card === 'spruce' ? 'twig' : kind.card}_data`, { priority: 1, wrap: false, fill: [128, 128, 60] }) },
    };
    const leafMaterial = (string: number[]) => track(outdoorMaterial(outdoor, { ...leafMaps, uString: { value: new THREE.Vector3(...string) }, uPx: { value: px }, uSheds: { value: kind.card === 'spruce' ? 0 : 1 }, uHeight: { value: trees[i].height } }, {
      shadows: true, vertexColors: true, side: THREE.DoubleSide, vertexShader: LEAF_VERTEX, fragmentShader: LEAF_FRAGMENT,
    }));
    const leaf = leafMaterial([0, 0, 0]);
    const wood = track(outdoorMaterial(outdoor, {
      tBark: { value: textures.get(kind.bark === 'birch' ? 'birch_albedo' : 'bark_albedo', { srgb: true }) },
      tBarkNormal: { value: textures.get(kind.bark === 'birch' ? 'birch_normal' : 'bark_normal') },
      uBark: { value: kind.bark === 'birch' ? new THREE.Vector3(0.85, 0.83, 0.78) : new THREE.Vector3(0.62, 0.54, 0.48) },
      uHeight: { value: trees[i].height },
    }, { shadows: true, vertexColors: true, vertexShader: LEAF_VERTEX, fragmentShader: WOOD_FRAGMENT }));
    const depth = track(new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { tLeafData: leafMaps.tLeafData, uSnow: outdoor.uSnow, uSheds: { value: kind.card === 'spruce' ? 0 : 1 } },
      vertexShader: 'attribute vec3 color; varying vec2 vUv; varying float vAo; void main() { vUv = uv; vAo = color.r; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform sampler2D tLeafData; uniform float uSnow, uSheds; varying vec2 vUv; varying float vAo; void main() { if ( texture2D( tLeafData, vUv ).b < 0.4 || ( uSnow * uSheds > 0.5 && fract( vAo * 313.7 ) > 0.20 ) ) discard; gl_FragColor = vec4( 1.0 ); }',
    }));
    const make = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = track(new THREE.InstancedMesh(g, m, nearCap));
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(nearCap * 3).fill(1), 3);
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = true;
      plain(mesh);
      return mesh;
    };
    if (i === 1) potMaterials = { leaf, lit: () => leafMaterial([0, 0.2, 1.9]), wood, depth };
    return sides.map(() => {
      const foliage = make(trees[i].foliage, leaf);
      foliage.customDepthMaterial = depth;
      return [foliage, make(trees[i].wood, wood)];
    });
  });

  // Planter spruces are grown at their real size: many short sprays, not a shrunken forest tree
  if (potMaterials) {
    const dwarf = buildSpruce({ seed: 301, height: 2.0, radius: 0.60, whorl: compact ? 0.13 : 0.085, bare: 0.17, dense: true, fine: compact ? 3 : 5 });
    const o = new THREE.Object3D();
    const tint = new THREE.Color();
    for (const [g, m] of [[track(dwarf.foliage), potMaterials.leaf], [track(dwarf.wood), potMaterials.wood]] as const) {
      const mesh = track(new THREE.InstancedMesh(g, m, potted.length));
      potted.forEach(([x, y, z, s], i) => {
        o.position.set(x, y, z);
        o.rotation.set(0, x + z, 0);
        o.scale.set(s, s * (i % 2 ? 0.94 : 1.05), s);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        mesh.setColorAt(i, tint.setRGB(0.96 + (i % 3) * 0.05, 0.90 + (i % 2) * 0.05, 0.74));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      if (m === potMaterials.leaf) mesh.customDepthMaterial = potMaterials.depth;
      plain(mesh);
    }
  }

  if (potMaterials && firSeason(new Date())) {
    const fir = buildSpruce({ seed: 24, height: FIR.height, radius: FIR.radius, whorl: compact ? 0.30 : 0.22, bare: 0.98, fine: compact ? 5 : 7 });
    const at = new THREE.Matrix4().setPosition(FIR.x, FIR.y + FIR.tub - 0.08, FIR.z);
    for (const [g, m] of [[track(fir.foliage), potMaterials.lit()], [track(fir.wood), potMaterials.wood]] as const) {
      const mesh = track(new THREE.InstancedMesh(g, m, 1));
      mesh.setMatrixAt(0, at);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([0.92, 0.95, 0.90]), 3);
      mesh.castShadow = mesh.receiveShadow = true;
      if (m !== potMaterials.wood) mesh.customDepthMaterial = potMaterials.depth;
      plain(mesh);
    }
    const trim = track(trimFir(outdoor, SWAY_GLSL));
    for (const mesh of trim.meshes) plain(mesh);
  }

  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  quad.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
  quad.setAttribute('iVar', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
  quad.instanceCount = 0;
  const farMat = track(outdoorMaterial(outdoor, {
    tFar: { value: textures.get('leaf_trees_far_albedo', { srgb: true, flipY: false, wrap: false, priority: 1 }) },
    tFarData: { value: textures.get('leaf_trees_far_data', { flipY: false, wrap: false, priority: 1, fill: [128, 128, 0] }) },
    uDims: { value: trees.map((t) => new THREE.Vector2((t.height / 4) * Math.max(1, t.radius / (t.height / 4)), t.height)) },
  }, { vertexShader: `${OUTDOOR_GLSL}${FAR_VERTEX}`, fragmentShader: `${OUTDOOR_GLSL}${FAR_FRAGMENT}`, side: THREE.DoubleSide }));
  const far = plain(new THREE.Mesh(quad, farMat)) as THREE.Mesh;
  disposables.push(quad);

  // Meadow blades around the plaza and the terrace
  const blade = grassClump();
  const grassMat = track(outdoorMaterial(outdoor, { uReach: { value: 40 } }, { shadows: true, side: THREE.DoubleSide, vertexShader: GRASS_VERTEX, fragmentShader: GRASS_FRAGMENT }));
  const patches: Array<{ geo: THREE.InstancedBufferGeometry; total: number }> = [];
  const rand = seeded(911);
  const plant = (x0: number, x1: number, z0: number, z1: number, count: number, tall: number) => {
    const pos: number[] = [];
    const vary: number[] = [];
    for (let tries = 0; pos.length < count * 4 && tries < count * 6; tries++) {
      const x = x0 + rand() * (x1 - x0);
      const z = z0 + rand() * (z1 - z0);
      const y = field.at(x, z);
      if (onHouse(x, z, 0.72) || y < -1.3) continue;
      if (Math.abs(Math.abs(x) - 25) < 1.64 + rand() * 0.3 && z < 49.1 && z > 14) continue;
      if (Math.abs(Math.abs(x) - 27.5) < 0.35 && z > 30.5 && z < 46.5) continue;
      if (rand() > 1.1 - zoneDistance(x, z) / 42) continue;
      if (Math.abs(x) < 1.95 && z > 49) continue; // the walk on the axis
      // Thin out towards the edge of the planted area instead of ending in a line
      if (rand() > Math.min(44 - Math.abs(x), z > 0 ? 66 - z : z + 53) / 7) continue;
      pos.push(x, y - 0.03, z, 0.8 + rand() * 0.55);
      vary.push(rand() * 6.28, tall * (0.45 + rand() * rand() * 1.0), rand(), rand() < 0.16 ? 0.5 + rand() * 0.5 : rand() * 0.25);
    }
    const geo = track(new THREE.InstancedBufferGeometry());
    geo.index = blade.index;
    for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, blade.getAttribute(k));
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 4));
    geo.setAttribute('iVar', new THREE.InstancedBufferAttribute(new Float32Array(vary), 4));
    geo.instanceCount = pos.length / 4;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, -1, (z0 + z1) / 2), Math.hypot(x1 - x0, z1 - z0) / 2 + 1);
    const mesh = new THREE.Mesh(geo, grassMat);
    mesh.receiveShadow = true;
    plain(mesh).frustumCulled = true;
    mesh.userData.skipLakeReflector = true;
    patches.push({ geo, total: pos.length / 4 });
  };
  const k = compact ? 0.4 : 1;
  for (const side of [-1, 1]) {
    const span = (a: number, b: number): [number, number] => (side < 0 ? [-b, -a] : [a, b]);
    plant(...span(23, 44), 17, 38, 8200 * k, 0.8);
    plant(...span(23, 44), 38, 62, 8200 * k, 0.8);
    plant(...span(18, 44), -52, -36, 4200 * k, 1);
  }
  plant(-24, 24, 49, 66, 6400 * k, 0.8);
  {
    // No mower reaches these last inches: taller tufts along the steel edge, the low walls and the walks
    const pos: number[] = [], vary: number[] = [];
    const line = (x0: number, z0: number, x1: number, z1: number, tall: number) => {
      const n = Math.round(Math.hypot(x1 - x0, z1 - z0) * (compact ? 3.5 : 9));
      for (let i = 0; i < n; i++) {
        const t = (i + rand()) / n, off = (rand() - 0.5) * 0.16, dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz);
        const x = x0 + dx * t + (dz / d) * off, z = z0 + dz * t - (dx / d) * off, y = field.at(x, z);
        if (y < -1.45 || Math.sin(x * 1.3 + z * 0.9) + Math.sin(x * 0.37 - z * 0.61) < -0.9 + rand() * 0.8) continue;
        pos.push(x, y - 0.03, z, 0.55 + rand() * 0.5);
        vary.push(rand() * 6.28, tall * (0.6 + rand() * rand() * 1.5), rand() * 0.6, rand() * 0.45);
      }
    };
    for (const s of [-1, 1]) {
      line(s * 26.5, 15.52, s * 55.4, 15.52, 0.8);
      line(s * 55.5, 15.4, s * 55.5, -29.4, 0.8);
      line(s * 55.4, -29.55, s * 19.5, -29.55, 0.9);
      line(s * 23.3, 16, s * 23.3, 49, 0.55);
      line(s * 26.7, 16, s * 26.7, 49, 0.55);
      line(s * 27.8, 31, s * 27.8, 46, 1.1);
      line(s * 24.2, 28, s * 24.2, 0.1 + 14.9, 0.9);
    }
    for (let i = pos.length / 4 - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      for (let c = 0; c < 4; c++) { [pos[i * 4 + c], pos[j * 4 + c]] = [pos[j * 4 + c], pos[i * 4 + c]]; [vary[i * 4 + c], vary[j * 4 + c]] = [vary[j * 4 + c], vary[i * 4 + c]]; }
    }
    const geo = track(new THREE.InstancedBufferGeometry());
    geo.index = blade.index;
    for (const name of ['position', 'normal', 'uv']) geo.setAttribute(name, blade.getAttribute(name));
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 4));
    geo.setAttribute('iVar', new THREE.InstancedBufferAttribute(new Float32Array(vary), 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -1, 9), 72);
    const mesh = new THREE.Mesh(geo, grassMat);
    mesh.receiveShadow = true;
    plain(mesh).frustumCulled = true;
    mesh.userData.skipLakeReflector = true;
    patches.push({ geo, total: pos.length / 4 });
  }
  {
    // Reeds in the shallows on both sides of the terrace
    const pos: number[] = [], vary: number[] = [];
    for (let tries = 0; pos.length < 1500 * k * 4 && tries < 40000; tries++) {
      const x = (rand() < 0.5 ? -1 : 1) * (24 + rand() * 38), z = -33 - rand() * 26, y = field.at(x, z);
      if (y > -1.58 || y < -2.15 || Math.sin(x * 0.42 + 1.1) + Math.sin(x * 0.17) * 0.7 < 0.55 + rand() * 0.3) continue;
      pos.push(x, y - 0.04, z, 0.9 + rand() * 0.5);
      vary.push(rand() * 6.28, 3.0 + rand() * 2.4, rand(), 0.35 + rand() * 0.5);
    }
    const geo = track(new THREE.InstancedBufferGeometry());
    geo.index = blade.index;
    for (const name of ['position', 'normal', 'uv']) geo.setAttribute(name, blade.getAttribute(name));
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 4));
    geo.setAttribute('iVar', new THREE.InstancedBufferAttribute(new Float32Array(vary), 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -1, -42), 68);
    const mesh = new THREE.Mesh(geo, grassMat);
    mesh.receiveShadow = true;
    plain(mesh).frustumCulled = true;
    patches.push({ geo, total: pos.length / 4 });
  }
  disposables.push(blade);
  {
    // Meadow on the island, reeds in its shallows
    const pos: number[] = [], vary: number[] = [];
    const sow = (count: number, wet: boolean) => {
      for (let tries = 0, got = 0; got < count && tries < count * 14; tries++) {
        const x = (rand() - 0.5) * 27, z = (rand() - 0.5) * 29, h = islandHeight(x, z), y = h + ISLAND.floorY;
        if (wet) {
          const a = Math.atan2(x, z);
          if (y > -1.62 || y < -2.15 || Math.sin(a * 5 + 1) + Math.sin(a * 11) * 0.5 < 0.35 || Math.abs(a) < 0.42) continue;
        } else if (h < -0.88 || (Math.abs(x) < 3.75 + rand() * 0.5 && z > -4.8 - rand() * 0.4 && z < 5.2) || (z > 4 && Math.abs(x - 1.2) < 1.35 + rand() * 0.6)) continue;
        pos.push(...((w) => [w[0], y - 0.04, w[1]])(toWorld(x, z)), wet ? 0.9 + rand() * 0.5 : 0.75 + rand() * 0.5);
        vary.push(rand() * 6.28, wet ? 3.2 + rand() * 2.2 : 0.4 + rand() * rand() * 0.8, rand(), wet ? 0.35 + rand() * 0.5 : rand() * 0.3);
        got++;
      }
    };
    sow(3600 * k, false);
    sow(900 * k, true);
    for (let i = pos.length / 4 - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      for (let c = 0; c < 4; c++) { [pos[i * 4 + c], pos[j * 4 + c]] = [pos[j * 4 + c], pos[i * 4 + c]]; [vary[i * 4 + c], vary[j * 4 + c]] = [vary[j * 4 + c], vary[i * 4 + c]]; }
    }
    const geo = track(new THREE.InstancedBufferGeometry());
    geo.index = blade.index;
    for (const name of ['position', 'normal', 'uv']) geo.setAttribute(name, blade.getAttribute(name));
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 4));
    geo.setAttribute('iVar', new THREE.InstancedBufferAttribute(new Float32Array(vary), 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(ISLAND.x, -0.5, ISLAND.z), 17);
    const mesh = new THREE.Mesh(geo, grassMat);
    mesh.receiveShadow = true;
    plain(mesh).frustumCulled = true;
    mesh.userData.skipLakeReflector = true;
    patches.push({ geo, total: pos.length / 4 });
  }

  const hamlet = createHamlet(field, outdoor);
  track(hamlet);
  plain(hamlet.mesh).frustumCulled = true;

  // Boulders along the real waterline
  const stones = [track(boulder(compact ? 5 : 7)), track(boulder(3))]; // the coarse one for small or distant stones
  const rockMat = track(outdoorMaterial(outdoor, { tRock: { value: textures.get('/landscape/rock.webp', { flipY: false }) } }, { shadows: true, vertexShader: ROCK_VERTEX, fragmentShader: ROCK_FRAGMENT }));
  const spots: THREE.Matrix4[] = [];
  const o = new THREE.Object3D();
  const put = (x: number, z: number, s: number) => {
    o.position.set(x, field.at(x, z) - s * 0.18, z);
    o.rotation.set((rand() - 0.5) * 0.5, rand() * 6.28, (rand() - 0.5) * 0.5);
    o.scale.set(s * (0.8 + rand() * 0.7), s * (0.5 + rand() * 0.45), s * (0.8 + rand() * 0.6));
    o.updateMatrix();
    spots.push(o.matrix.clone());
  };
  for (let tries = 0; spots.length < 210 && tries < 60000; tries++) {
    const x = -190 + rand() * 380;
    const z = -340 + rand() * 296;
    if (rectDistance(x, z, -19, 19, -66, -36) < 3) continue;
    const y = field.at(x, z);
    if (y < -2.3 || y > -1.05 || field.at(x, z - 6) > -1.0 && field.at(x, z + 6) > -1.0) continue;
    const big = rand();
    put(x, z, 0.25 + big * big * big * 2.4);
    for (let c = 0; c < 2; c++) put(x + (rand() - 0.5) * 4, z + (rand() - 0.5) * 4, 0.15 + rand() * 0.45);
  }
  for (let i = 0; i < 46; i++) {
    // Boulders ring the island, but leave the quay and the path free
    const a = 0.5 + rand() * 5.28, [x, z] = toWorld(Math.sin(a) * (9.6 + rand() * 2), Math.cos(a) * (9.8 + rand() * 2.2));
    const size = 0.2 + rand() * rand() * 1.1;
    put(x, z, size);
    if (size > 0.6) put(x + (rand() - 0.5) * 2, z + (rand() - 0.5) * 2, 0.2 + rand() * 0.25);
  }
  for (let i = 0; i < 16; i++) {
    const x = (i % 2 ? 1 : -1) * (28.6 + rand() * 9);
    put(x, 27 + rand() * 30, 0.2 + rand() * 0.5);
  }
  // The graded bank beside the terrace runs dead straight; stones in loose groups break its waterline
  for (let i = 0; i < 64; i++) {
    const group = Math.floor(rand() * 7);
    const x = (i % 2 ? 1 : -1) * (20.4 + group * 3.4 + (rand() - 0.5) * 2.6 + rand() * rand() * 2);
    let z = -34;
    while (z > -56 && field.at(x, z) > TERRAIN.lakeY + 0.02) z -= 0.15;
    const size = 0.14 + rand() * rand() * 0.8;
    if (Math.abs(x) < 19.6 + size) continue;
    put(x, z + (rand() - 0.55) * 2.4, size);
  }
  for (const [detail, south] of [[0, false], [0, true], [1, false], [1, true]] as Array<[number, boolean]>) {
    const set = spots.filter(({ elements: e }) => {
      const large = Math.hypot(e[0], e[1], e[2]) > 0.55 && Math.hypot(e[12], e[14] + 45) < 90;
      return large === (detail === 0) && e[14] > 0 === south;
    });
    if (!set.length) continue;
    const rocks = track(new THREE.InstancedMesh(stones[detail], rockMat, set.length));
    set.forEach((m, i) => rocks.setMatrixAt(i, m));
    rocks.receiveShadow = true;
    plain(rocks).frustumCulled = true;
  }

  {
    // Loose pebbles, thickest where the waves sort them; three sizes, none of them alike
    const pebble = track(boulder(1));
    const pebbleMat = track(outdoorMaterial(outdoor, { tRock: rockMat.uniforms.tRock }, { shadows: true, defines: { PEBBLE: '' }, vertexShader: ROCK_VERTEX, fragmentShader: ROCK_FRAGMENT }));
    const at: THREE.Matrix4[] = [];
    const want = compact ? 1300 : 4200;
    for (let tries = 0; at.length < want && tries < want * 40; tries++) {
      const island = tries % 4 === 3;
      let x: number, z: number;
      if (island) { const a = rand() * 6.283; [x, z] = toWorld(Math.sin(a) * (8.4 + rand() * 4), Math.cos(a) * (8.4 + rand() * 4.4)); }
      else { x = (rand() < 0.5 ? -1 : 1) * (18.4 + rand() * rand() * 44); z = -30 - rand() * 26; }
      const y = island ? ISLAND.floorY + islandHeight(...toLocal(x, z)) : field.at(x, z), off = Math.abs(y + 1.5);
      if (y < -1.86 || y > -1.14 || rand() < off * 3.4) continue;
      if (Math.sin(x * 0.9 + z * 0.4) + Math.sin(x * 2.3 - z * 1.7) * 0.6 < -0.9 + rand() * 1.1) continue; // they lie in drifts
      const s = 0.018 + rand() * 0.032 + (rand() < 0.14 ? rand() * 0.09 : 0);
      o.position.set(x, y + s * 0.05, z);
      o.rotation.set((rand() - 0.5) * 0.5, rand() * 6.28, (rand() - 0.5) * 0.5);
      o.scale.set(s * (0.9 + rand() * 0.8), s * (0.45 + rand() * 0.3), s * (0.9 + rand() * 0.5));
      o.updateMatrix();
      at.push(o.matrix.clone());
    }
    const drift = track(new THREE.InstancedMesh(pebble, pebbleMat, at.length));
    at.forEach((m, i) => drift.setMatrixAt(i, m));
    drift.receiveShadow = true;
    drift.userData.skipLakeReflector = true;
    plain(drift).frustumCulled = true;
  }

  // Bare, shaded earth where trunks and boulders meet the meadow
  const footGeo = track(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2));
  const footMat = track(outdoorMaterial(outdoor, {}, {
    shadows: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: ROCK_VERTEX,
    fragmentShader: `${SHADOW_FRAGMENT_PARS}${OUTDOOR_GLSL}
      varying vec3 vWp, vN, vLp;
      void main() {
        float r = length( vLp.xz ), n = texture2D( tNoise, vWp.xz * 0.6 ).r;
        float a = ( 1.0 - smoothstep( 0.25, 1.0, r + ( n - 0.5 ) * 0.8 ) ) * ( 1.0 - uSnow * 0.75 );
        vec3 earth = mix( vec3( 0.030, 0.024, 0.014 ), vec3( 0.066, 0.052, 0.028 ), n );
        vec3 col = earth * ( uSun * getShadowMask() * uSunDir.y + uSky ) * mix( 0.45, 1.0, r );
        gl_FragColor = vec4( aerial( col, vWp ), a * 0.9 * ( 1.0 - smoothstep( 40.0, 80.0, distance( cameraPosition, vWp ) ) ) );
      }`,
  }));
  const layFeet = (feet: Array<[number, number, number]>) => {
    const mesh = track(new THREE.InstancedMesh(footGeo, footMat, feet.length));
    const up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3();
    feet.forEach(([x, z, s], i) => {
      n.set(field.at(x - 1, z) - field.at(x + 1, z), 2, field.at(x, z - 1) - field.at(x, z + 1)).normalize();
      o.position.set(x, field.at(x, z) + 0.035, z);
      o.quaternion.setFromUnitVectors(up, n);
      o.scale.set(s, 1, s);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.renderOrder = 6;
    mesh.visible = groundVisible;
    plain(mesh);
    o.quaternion.identity();
  };

  // The forest follows the baked cover mask, which arrives after the first frame
  let disposed = false;
  let planted = false;
  let groundVisible = true;
  let farTotal = 0;
  let density = DENSITY.high;
  const listeners: Array<() => void> = [];
  const applyDensity = () => {
    quad.instanceCount = Math.floor(farTotal * density.far);
    patches.forEach((p) => { p.geo.instanceCount = Math.floor(p.total * density.grass); });
    grassMat.uniforms.uReach.value = density.reach;
  };
  const plantForest = async (work: DetailWork) => {
    const n = 512;
    const cover = await textures.ready('/landscape/cover.webp', false);
    if (disposed || !await work.next()) return;
    const mask = readPixels(cover, n);
    interface Tree { x: number; y: number; z: number; s: number; kind: number; rot: number; shade: number; warm: number; d: number }
    const r = seeded(4021);
    const list: Tree[] = [];
    const add = (x: number, z: number, kind: number, s: number, y = field.at(x, z) - 0.12, d = zoneDistance(x, z)) =>
      list.push({ x, y, z, s, kind, rot: r() * 6.28, shade: 0.78 + r() * 0.42, warm: kind < 4 ? r() * 0.35 : r() * r(), d });
    // Specimen trees that frame the park without hiding the façade
    for (const [x, z, kind, s] of [
      [-33, 31, 5, 1.05], [-41, 44, 4, 1.0], [-36, 56, 5, 1.15], [-47, 27, 0, 1.0], [-52, 38, 1, 1.05], [-31, 66, 4, 0.95], [-55, 55, 2, 1.0],
      [34, 29, 4, 1.0], [38, 41, 5, 1.1], [33, 59, 4, 1.05], [46, 33, 1, 1.0], [50, 48, 2, 0.95], [43, 63, 5, 1.0], [56, 60, 1, 1.2],
      [-29, -44, 4, 0.9], [-38, -41, 1, 0.85], [30, -43, 1, 0.8], [40, -45, 4, 0.95], [52, -42, 0, 0.95], [-51, -43, 0, 1.0],
      [-12, 74, 5, 1.1], [14, 78, 4, 1.05], [2, 88, 1, 1.1],
    ] as Array<[number, number, number, number]>) add(x, z, kind, s);
    for (const t of ISLAND_TREES) add(...toWorld(t.x, t.z), t.kind, t.s, ISLAND.floorY + islandHeight(t.x, t.z) - 0.1, 0);
    const step = compact ? 6.6 : 5.0;
    for (let gz = Z0 + 20; gz < Z0 + SIZE - 20; gz += step) {
      if (work.exhausted && !await work.next()) return;
      for (let gx = X0 + 20; gx < X0 + SIZE - 20; gx += step) {
        const x = gx + (r() - 0.5) * step * 1.3;
        const z = gz + (r() - 0.5) * step * 1.3;
        const away = Math.hypot(x, z + 60);
        if (away > 430 && r() < 0.5) continue;
        const i = (Math.min(n - 1, Math.floor(((z - Z0) / SIZE) * n)) * n + Math.min(n - 1, Math.floor(((x - X0) / SIZE) * n))) * 4 + 1;
        if (r() * 225 + 12 > mask[i] || zoneDistance(x, z) < 11 || onBuilding(x, z, 8)) continue;
        const y = field.at(x, z);
        if (y < -1.05 || hamlet.sites.some(([hx, hz, hr]) => Math.abs(x - hx) < hr && z - hz > -hr && z - hz < hr * 3)) continue; // the houses keep their view
        const leafy = y < 26 ? 0.34 * (1 - y / 26) : 0;
        // Stands of similar age, broken by clearings and old giants
        const stand = Math.sin(x * 0.031 + Math.sin(z * 0.023) * 2.1) * Math.sin(z * 0.037 + Math.sin(x * 0.019) * 1.7);
        if (stand < -0.60 && r() < 0.88) continue;
        // The wood thins out and breaks into groups towards the treeline
        if (y > 70 && Math.sin(x * 0.083 + z * 0.041) + Math.sin(z * 0.097 - x * 0.036) < (y - 98) / 20) continue;
        // No lone, perfect spruces on the cliffs: they make the mountain look like a model
        if (y > 118) continue;
        if (y > 45 && Math.hypot(field.at(x + 4, z) - field.at(x - 4, z), field.at(x, z + 4) - field.at(x, z - 4)) / 8 > 1.25 - (y - 45) * 0.006) continue;
        const pickOf = r() + stand * 0.25;
        const kind = r() < leafy * (stand > 0.3 ? 1.7 : 0.6) ? 4 + (r() < 0.5 ? 1 : 0) : pickOf < 0.26 ? 3 : pickOf < 0.52 ? 0 : pickOf < 0.78 ? 2 : 1;
        const old = r();
        const grown = 0.40 + 0.24 * (stand + 1) + old * old * old * 1.05;
        add(x, z, kind, grown * (away > 430 ? 1.2 : 1) * THREE.MathUtils.lerp(1, 0.38, THREE.MathUtils.smoothstep(y, 58, 116)));
      }
    }
    // Closest trees get geometry; the rest keep a random order so any prefix is an even thinning.
    const taken = new Set<Tree>();
    const feet: Array<[number, number, number]> = spots.map((m) => [m.elements[12], m.elements[14], Math.hypot(m.elements[0], m.elements[2]) * 1.35]);
    const color = new THREE.Color();
    for (let kind = 0; kind < TREE_KINDS.length; kind++) {
      if (work.exhausted && !await work.next()) return;
      const all = list.filter((t) => t.kind === kind && t.d < (compact ? 24 : 40)).sort((a, b) => a.d - b.d).slice(0, nearCap);
      for (const side of sides) {
        const pick = all.filter((t) => (t.z < 0 ? 0 : 3) + (t.x < -20 ? 0 : t.x > 20 ? 2 : 1) === side);
        pick.forEach((t, i) => {
          taken.add(t);
          feet.push([t.x, t.z, (kind < 4 ? 1.9 : 1.15) * t.s]);
          o.position.set(t.x, t.y, t.z);
          o.rotation.set(0, t.rot, 0);
          o.scale.setScalar(t.s);
          o.updateMatrix();
          color.setRGB(t.shade * (1 + t.warm * 0.22), t.shade * (1 + t.warm * 0.02), t.shade * (1 - t.warm * 0.28));
          for (const m of near[kind][side]) { m.setMatrixAt(i, o.matrix); m.setColorAt(i, color); }
        });
        for (const m of near[kind][side]) {
          m.count = pick.length;
          m.instanceMatrix.needsUpdate = true;
          m.instanceColor!.needsUpdate = true;
          m.boundingSphere = null;
          m.frustumCulled = pick.length > 0;
        }
      }
    }
    if (!await work.next()) return;
    layFeet(feet);
    const rest = list.filter((t) => !taken.has(t));
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    const iPos = new Float32Array(rest.length * 4);
    const iVar = new Float32Array(rest.length * 4);
    if (!await work.chunks(rest.length, 512, (start, end) => {
      for (let i = start; i < end; i++) {
        const t = rest[i], k = i * 4;
        iPos[k] = t.x; iPos[k+1] = t.y; iPos[k+2] = t.z; iPos[k+3] = t.s;
        iVar[k] = t.kind; iVar[k+1] = t.rot; iVar[k+2] = t.shade; iVar[k+3] = t.warm;
      }
    })) return;
    quad.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 4));
    quad.setAttribute('iVar', new THREE.InstancedBufferAttribute(iVar, 4));
    (quad as THREE.InstancedBufferGeometry & { _maxInstanceCount?: number })._maxInstanceCount = undefined;
    farTotal = rest.length;
    planted = true;
    performance.mark('gallery:forest-ready');
    applyDensity();
    listeners.forEach((cb) => cb());
  };
  // Upgrade the actual terrain in place. The navigation closure, lake texture
  // and ground mesh keep their identities, including during an active walk.
  const refineTerrain = async (work: DetailWork) => {
    const full = await loadHeightField(work).catch(() => null);
    if (disposed) return;
    if (full) {
      const position = ground.geometry.getAttribute('position') as THREE.BufferAttribute;
      const n = compact ? 200 : 340;
      const positions = new Float32Array(position.array.length);
      const depth = new Uint16Array(half.length);
      if (!await work.chunks(n + 1, 8, (a, b) => fillTerrainPositions(full, n, positions, a, b))) return;
      if (!await work.chunks(depth.length, 4096, (a, b) => {
        for (let i = a; i < b; i++) depth[i] = THREE.DataUtils.toHalfFloat(full.data[i]);
      })) return;
      // Commit all three buffers together, never walk on a half-updated grid.
      if (!await work.next()) return;
      field.data.set(full.data);
      position.array.set(positions);
      half.set(depth);
      position.needsUpdate = true;
      ground.geometry.boundingSphere = null;
      heightTexture.needsUpdate = true;
      performance.mark('gallery:terrain-refined');
    }
    // A missing mountain tile must never block the tour or the trees.
    plantForest(work).catch((e) => console.warn('forest unavailable', e));
  };

  return {
    group,
    uniforms: outdoor,
    field,
    heightTexture,
    setMood: (mood) => applyOutdoorMood(outdoor, mood),
    setWeather: (mode) => {
      outdoor.uSnow.value = mode === 'snow' ? 1 : 0;
      outdoor.uHaze.value = mode === 'mist' ? 0.0085 : mode === 'snow' ? 0.0008 : 0.00055;
    },
    setGroundVisible: (visible) => {
      if (groundVisible === visible) return;
      groundVisible = visible;
      for (const child of group.children) if (child !== sky) child.visible = visible;
    },
    setQualityTier: (preset) => { density = DENSITY[preset]; applyDensity(); },
    update: (time) => { outdoor.uTime.value = time; },
    refineTerrain,
    onPlanted: (cb) => { if (planted) cb(); else listeners.push(cb); },
    sites: hamlet.sites,
    dispose: () => {
      disposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };
}

function grassClump(): THREE.BufferGeometry {
  const r = seeded(37);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let b = 0; b < 8; b++) {
    const a = r() * 6.28;
    const d = r() * 0.16;
    const x = Math.cos(b * 2.4) * d;
    const z = Math.sin(b * 2.4) * d;
    const h = 0.16 + r() * 0.17;
    const w = 0.0055 + r() * 0.004;
    const lean = 0.05 + r() * 0.13;
    const base = pos.length / 3;
    for (const [t, half] of [[0, 1], [0.55, 0.8], [1, 0]] as const) {
      const cx = x + Math.cos(a) * lean * t * t;
      const cz = z + Math.sin(a) * lean * t * t;
      for (const s of half ? [-1, 1] : [0]) {
        pos.push(cx - Math.sin(a) * w * half * s, h * t, cz + Math.cos(a) * w * half * s);
        nor.push(Math.cos(a) * 0.8, 0.6, Math.sin(a) * 0.8);
        uv.push(s * 0.5 + 0.5, t);
      }
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A sphere cut by random planes: flat broken faces like real scree. */
function boulder(detail: number): THREE.BufferGeometry {
  const r = seeded(58);
  const planes = Array.from({ length: 13 }, () => {
    const n = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    return { n, d: 0.62 + r() * 0.26 };
  });
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let s = 1;
    for (const { n, d } of planes) { const c = v.dot(n); if (c > 0) { const m = d / c; s = Math.min(s, m); } }
    v.multiplyScalar(s);
    const e = 0.02;
    v.addScaledVector(v.clone().normalize(), Math.sin(v.x * 9 + v.y * 4) * Math.sin(v.z * 8 + v.y * 7) * e);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // Icosahedron faces are unshared, so average the normals by position
  const sum = new Map<string, THREE.Vector3>();
  g.computeVertexNormals();
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const key = (i: number) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  for (let i = 0; i < p.count; i++) { const s = sum.get(key(i)) ?? new THREE.Vector3(); s.add(v.fromBufferAttribute(nrm, i)); sum.set(key(i), s); }
  for (let i = 0; i < p.count; i++) { v.copy(sum.get(key(i))!).normalize(); nrm.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

export { LAKE_Y };
