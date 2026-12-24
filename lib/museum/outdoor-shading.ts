import * as THREE from 'three';
import type { LightingMood } from './architecture-spec.ts';

/** Sun and moon directions match tools/bake/terrain.mjs and tools/bake/sky.ts. */
export const SUN_DIRECTIONS: Record<LightingMood, [number, number, number]> = {
  morning: [0.50, 0.72, 0.71], // through the oculus on to the west stairs
  golden: [-0.80, 0.33, 0.46],
  evening: [-0.35, 0.34, -0.80],
};

export const TERRAIN = { size: 1400, x0: -700, z0: -900, lakeY: -1.6, padY: -1.14 } as const;

type RGB = [number, number, number];
const LOOK: Record<LightingMood, { sun: RGB; sky: RGB; bounce: RGB; zenith: RGB; horizon: RGB; horizonSun: RGB; haze: RGB; hazeSun: RGB; mask: RGB; stars: number }> = {
  morning: {
    sun: [2.35, 2.05, 1.62], sky: [0.27, 0.38, 0.56], bounce: [0.15, 0.15, 0.10],
    zenith: [0.085, 0.22, 0.56], horizon: [0.50, 0.68, 0.92], horizonSun: [0.92, 0.90, 0.84],
    haze: [0.40, 0.56, 0.80], hazeSun: [1.0, 0.92, 0.78], mask: [1, 0, 0], stars: 0,
  },
  golden: {
    sun: [2.5, 1.16, 0.42], sky: [0.22, 0.27, 0.42], bounce: [0.16, 0.10, 0.06],
    zenith: [0.10, 0.19, 0.42], horizon: [0.62, 0.50, 0.52], horizonSun: [1.7, 0.80, 0.30],
    haze: [0.46, 0.38, 0.43], hazeSun: [1.5, 0.75, 0.32], mask: [0, 1, 0], stars: 0,
  },
  evening: {
    sun: [0.24, 0.30, 0.42], sky: [0.046, 0.064, 0.105], bounce: [0.018, 0.020, 0.025],
    zenith: [0.006, 0.014, 0.048], horizon: [0.050, 0.085, 0.18], horizonSun: [0.10, 0.14, 0.24],
    haze: [0.050, 0.074, 0.130], hazeSun: [0.10, 0.14, 0.24], mask: [0, 0, 1], stars: 1,
  },
};

/** One set of uniforms drives sky, terrain, trees and water, so they always agree. */
export function createOutdoorUniforms() {
  return {
    uSunDir: { value: new THREE.Vector3(...SUN_DIRECTIONS.morning).normalize() },
    uSun: { value: new THREE.Vector3() },
    uSky: { value: new THREE.Vector3() },
    uBounce: { value: new THREE.Vector3() },
    uZenith: { value: new THREE.Vector3() },
    uHorizon: { value: new THREE.Vector3() },
    uHorizonSun: { value: new THREE.Vector3() },
    uHazeCol: { value: new THREE.Vector3() },
    uHazeSun: { value: new THREE.Vector3() },
    uMood: { value: new THREE.Vector3(1, 0, 0) },
    uHaze: { value: 0.00055 },
    uSnow: { value: 0 },
    uStars: { value: 0 },
    uTime: { value: 0 },
    tLight: { value: null as THREE.Texture | null },
    tNoise: { value: null as THREE.Texture | null },
    tCloudLight: { value: null as THREE.Texture | null },
    tCloudCover: { value: null as THREE.Texture | null },
  };
}
export type OutdoorUniforms = ReturnType<typeof createOutdoorUniforms>;

export function applyOutdoorMood(u: OutdoorUniforms, mood: LightingMood): void {
  const p = LOOK[mood];
  u.uSunDir.value.set(...SUN_DIRECTIONS[mood]).normalize();
  u.uSun.value.set(...p.sun);
  u.uSky.value.set(...p.sky);
  u.uBounce.value.set(...p.bounce);
  u.uZenith.value.set(...p.zenith);
  u.uHorizon.value.set(...p.horizon);
  u.uHorizonSun.value.set(...p.horizonSun);
  u.uHazeCol.value.set(...p.haze);
  u.uHazeSun.value.set(...p.hazeSun);
  u.uMood.value.set(...p.mask);
  u.uStars.value = p.stars;
}

const f = (n: number) => n.toFixed(4);

export const OUTDOOR_GLSL = /* glsl */ `
uniform vec3 uSunDir, uSun, uSky, uBounce, uZenith, uHorizon, uHorizonSun, uHazeCol, uHazeSun, uMood;
uniform float uHaze, uSnow, uStars, uTime;
uniform sampler2D tLight, tNoise, tCloudLight, tCloudCover;

vec2 terrainUv( vec2 xz ) { return ( xz - vec2( ${f(TERRAIN.x0)}, ${f(TERRAIN.z0)} ) ) / ${f(TERRAIN.size)}; }
vec3 skyAmbient( vec3 n ) { return mix( uBounce, uSky, n.y * 0.5 + 0.5 ); }

// Exponential height haze; blue light is scattered in first.
vec3 aerial( vec3 col, vec3 wp ) {
  vec3 v = wp - cameraPosition; float d = length( v ); v /= d;
  float k = v.y * 0.0065;
  float od = uHaze * exp( -max( cameraPosition.y, 0.0 ) * 0.0065 ) * ( abs( k * d ) > 1e-3 ? ( 1.0 - exp( -d * k ) ) / k : d );
  vec3 ext = exp( -od * vec3( 0.72, 1.0, 1.42 ) );
  float m = pow( max( dot( v, uSunDir ), 0.0 ), 6.0 );
  return col * ext + mix( uHazeCol, uHazeSun, m * 0.6 ) * ( 1.0 - ext );
}

float starHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }

vec3 skyColor( vec3 d, float disc ) {
  float e = max( d.y, 0.0 );
  float c = dot( d, uSunDir );
  vec2 h = normalize( d.xz + 1e-5 ), s = normalize( uSunDir.xz );
  float toward = pow( max( dot( h, s ) * 0.5 + 0.5, 0.0 ), 3.0 );
  vec3 col = mix( mix( uHorizon, uHorizonSun, toward ), uZenith, 1.0 - exp( -e * 3.4 ) );
  col += uHorizonSun * ( pow( max( c, 0.0 ), 8.0 ) * 0.14 + pow( max( c, 0.0 ), 90.0 ) * 0.45 );
  if ( uStars > 0.5 ) {
    vec3 q = d * 240.0, id = floor( q ); float r = starHash( id );
    float star = step( 0.9975, r ) * smoothstep( 0.42, 0.0, length( fract( q ) - 0.5 ) );
    col += vec3( 0.85, 0.92, 1.0 ) * star * ( 0.25 + 0.75 * fract( r * 9173.0 ) ) * smoothstep( 0.03, 0.3, d.y );
    float md = length( d - uSunDir ); // full moon
    float maria = texture2D( tNoise, ( d - uSunDir ).xy * 9.0 ).g;
    col += vec3( 1.5, 1.55, 1.6 ) * disc * smoothstep( 0.0165, 0.0150, md ) * ( 0.45 + 0.75 * maria );
  } else {
    col += uSun * 9.0 * disc * smoothstep( 0.99994, 0.99997, c );
  }
  vec2 cuv = vec2( atan( d.x, d.z ) / 6.2831853 + 0.5, sqrt( e ) > 0.0 ? sqrt( asin( min( e, 1.0 ) ) / 1.5707963 ) : 0.0 );
  cuv.x += sin( uTime * 0.0011 ) * 0.035; // slow drift, never far from the baked light
  vec2 bu = d.xz / ( e + 0.16 );
  // Edges fray into wisps instead of ending like cut paper
  vec2 fray = textureLod( tNoise, bu * 1.9 + 0.31, 0.0 ).rg - 0.5;
  cuv += fray * vec2( 0.0050, 0.016 );
  vec3 cover = textureLod( tCloudCover, cuv, 0.0 ).rgb;
  float around = 0.25 * ( textureLod( tCloudCover, cuv + vec2( 0.0034, 0.006 ), 0.0 ).r + textureLod( tCloudCover, cuv + vec2( -0.0034, 0.006 ), 0.0 ).r
    + textureLod( tCloudCover, cuv + vec2( 0.0022, -0.013 ), 0.0 ).r + textureLod( tCloudCover, cuv + vec2( -0.0022, -0.013 ), 0.0 ).r );
  cover.r = mix( cover.r, around, 0.72 ) * smoothstep( 0.0, 0.62, around + fray.x * 0.5 );
  vec3 l = textureLod( tCloudLight, cuv, 0.0 ).rgb;
  float lit = dot( l * l, uMood ) * 2.4;
  // Billows inside the broad undersides, finer towards the horizon
  float billow = textureLod( tNoise, bu * 0.21 + 0.13, 0.0 ).r * 0.6 + textureLod( tNoise, bu * 0.74, 0.0 ).g * 0.4;
  cover.g *= mix( 0.84, 1.16, smoothstep( 0.30, 0.68, billow ) );
  cover.r *= mix( 1.0, smoothstep( 0.22, 0.52, billow + cover.r * 0.36 ), 0.75 );
  lit = lit / ( 1.0 + lit * 0.42 );
  vec3 cloud = uSun * lit * 0.68 + ( uSky * 1.7 + uHorizon * 0.30 ) * cover.g;
  cloud = mix( mix( uHorizon, uHorizonSun, toward ), cloud, clamp( cover.b * 1.15, 0.0, 1.0 ) );
  return mix( col, cloud, cover.r * smoothstep( 0.0, 0.05, d.y ) );
}

vec3 leafLight( vec3 albedo, vec3 n, vec3 v, float vis, float ao ) {
  float nl = dot( n, uSunDir );
  float front = max( ( nl + 0.28 ) / 1.28, 0.0 );
  // By moonlight leaves neither glow nor keep their green
  albedo = mix( albedo, vec3( dot( albedo, vec3( 0.3, 0.6, 0.1 ) ) ) * vec3( 0.85, 1.0, 1.05 ), uStars * 0.72 );
  float through = ( pow( max( -dot( v, uSunDir ), 0.0 ), 2.5 ) * 0.5 + max( -nl, 0.0 ) * 0.14 ) * ( 1.0 - 0.85 * uStars );
  vec3 warm = albedo * vec3( 1.25, 1.20, 0.50 );
  return ( albedo * front + warm * through * ao ) * uSun * vis * mix( 0.55, 1.0, ao ) + albedo * skyAmbient( n ) * mix( ao, 1.0, uStars * 0.4 ) * ( 1.35 + uStars );
}
`;

/** Vertex/fragment snippets for the sun shadow map inside a ShaderMaterial with `lights: true`. */
export const SHADOW_VERTEX_PARS = '#include <common>\n#include <shadowmap_pars_vertex>\n';
export const SHADOW_FRAGMENT_PARS = `#include <common>
#include <packing>
uniform bool receiveShadow;
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
`;

export function outdoorMaterial(
  outdoor: OutdoorUniforms,
  own: Record<string, THREE.IUniform>,
  parameters: THREE.ShaderMaterialParameters & { shadows?: boolean },
): THREE.ShaderMaterial {
  const { shadows, ...rest } = parameters;
  const material = new THREE.ShaderMaterial(rest);
  // Assigned afterwards: ShaderMaterial would otherwise be free to clone them.
  material.uniforms = {
    ...(shadows ? { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), receiveShadow: { value: true } } : {}),
    ...outdoor,
    ...own,
  };
  material.lights = Boolean(shadows);
  return material;
}
