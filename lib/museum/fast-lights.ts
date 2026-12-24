import * as THREE from 'three';

/**
 * three.js unrolls every light loop, so with 13 area + 19 point lights each PBR
 * shader grows to ~95 kB and takes ANGLE/D3D 4–16 s to compile. Real loops keep
 * the source constant-size, and the range tests skip lights that cannot reach
 * the fragment.
 *
 * Point/spot lights must not cast shadows (samplers cannot be indexed in a
 * loop); the original unrolled path stays active if one ever does.
 */
const POINT_LOOP = /#pragma unroll_loop_start\s+for \( int i = 0; i < NUM_POINT_LIGHTS[\s\S]+?#pragma unroll_loop_end/;
const SPOT_LOOP = /#pragma unroll_loop_start\s+for \( int i = 0; i < NUM_SPOT_LIGHTS[\s\S]+?#pragma unroll_loop_end/;
const AREA_BLOCK = /#if \( NUM_RECT_AREA_LIGHTS > 0 \) && defined\( RE_Direct_RectArea \)[\s\S]+?#pragma unroll_loop_end\s+#endif/;

/**
 * Lights cast no shadows, so without this they would shine through the walls of
 * neighbouring rooms, and every pixel would pay for all of them. The building has
 * three parts: west wing (x < -17), hall, east wing (x > 17), joined by portals
 * where a light fades out over three metres.
 */
export const ROOM_REACH = /* glsl */ `
// A point source on polished metal is infinitely small and would burn out; a real
// lamp spreads the same light over its reflector
vec3 softSpec( const in vec3 s ) { return s / ( 1.0 + 0.7 * max( s.r, max( s.g, s.b ) ) ); }
float roomReach( const in vec3 lightView, const in vec3 pointView ) {
	vec3 lv = lightView - viewMatrix[ 3 ].xyz, pv = pointView - viewMatrix[ 3 ].xyz;
	float lx = dot( viewMatrix[ 0 ].xyz, lv ), px = dot( viewMatrix[ 0 ].xyz, pv );
	float lz = dot( viewMatrix[ 2 ].xyz, lv ), pz = dot( viewMatrix[ 2 ].xyz, pv );
	if ( abs( lx ) > 17.0 && lz > -28.0 && lz < 14.0 ) {
		if ( pz < -28.3 || pz > 14.05 ) return 0.0;
		return smoothstep( 14.0, 17.0, px * sign( lx ) );
	}
	// Lamps inside the hall do not shine out through the south walls of the wings
	if ( lz < 25.0 && pz > 14.05 && abs( px ) > 18.4 ) return 0.0;
	return 1.0 - smoothstep( 19.0, 22.0, abs( px ) ) * step( -28.3, pz ) * step( pz, 14.05 );
}
`;

const pointLoop = /* glsl */ `
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		vec3 fastL = pointLights[ i ].position - geometryPosition;
		float fastR = pointLights[ i ].distance;
		float fastW = fastR == 0.0 || dot( fastL, fastL ) < fastR * fastR ? roomReach( pointLights[ i ].position, geometryPosition ) : 0.0;
		if ( fastW > 0.0 ) {
			getPointLightInfo( pointLights[ i ], geometryPosition, directLight );
			directLight.color *= fastW;
			vec3 fastSpec = reflectedLight.directSpecular;
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
			#ifdef STANDARD
				// These lights stand for bounced light and have no visible fitting, so stone and
				// wood must not mirror them as white spots; metal keeps its sparkle
				reflectedLight.directSpecular = fastSpec + softSpec( reflectedLight.directSpecular - fastSpec ) * mix( 0.12, 0.8, metalnessFactor );
			#endif
		}
	}`;

const spotLoop = /* glsl */ `
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		getSpotLightInfo( spotLights[ i ], geometryPosition, directLight );
		if ( directLight.visible ) {
			vec3 fastSpec = reflectedLight.directSpecular;
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
			#ifdef STANDARD
				reflectedLight.directSpecular = fastSpec + softSpec( reflectedLight.directSpecular - fastSpec );
			#endif
		}
	}`;

// The LTC lookups depend only on the surface, so they are fetched once.
const areaBlock = /* glsl */ `
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	#ifdef PHYSICAL_AREA_LIGHTS
	{
		vec2 ltcUv = LTC_Uv( geometryNormal, geometryViewDir, material.roughness );
		vec4 ltcA = texture2D( ltc_1, ltcUv );
		vec4 ltcB = texture2D( ltc_2, ltcUv );
		mat3 ltcM = mat3( vec3( ltcA.x, 0, ltcA.y ), vec3( 0, 1, 0 ), vec3( ltcA.z, 0, ltcA.w ) );
		vec3 ltcF = material.specularColorBlended * ltcB.x + ( material.specularF90 - material.specularColorBlended ) * ltcB.y;
		#ifdef USE_CLEARCOAT
			vec2 ccUv = LTC_Uv( geometryClearcoatNormal, geometryViewDir, material.clearcoatRoughness );
			vec4 ccA = texture2D( ltc_1, ccUv );
			vec4 ccB = texture2D( ltc_2, ccUv );
			mat3 ccM = mat3( vec3( ccA.x, 0, ccA.y ), vec3( 0, 1, 0 ), vec3( ccA.z, 0, ccA.w ) );
			vec3 ccF = material.clearcoatF0 * ccB.x + ( material.clearcoatF90 - material.clearcoatF0 ) * ccB.y;
		#endif
		for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
			vec3 aPos = rectAreaLights[ i ].position;
			vec3 aW = rectAreaLights[ i ].halfWidth;
			vec3 aH = rectAreaLights[ i ].halfHeight;
			vec3 aD = geometryPosition - aPos;
			float aRange = 16.0 + 2.4 * max( length( aW ), length( aH ) );
			float aDist = length( aD );
			// cross( v1, v2 ) of the light quad: only the front half-space is lit
			float aReach = aDist < aRange && dot( cross( aH, aW ), aD ) >= 0.0 ? roomReach( aPos, geometryPosition ) : 0.0;
			if ( aReach > 0.0 ) {
				vec3 rectCoords[ 4 ];
				rectCoords[ 0 ] = aPos + aW - aH;
				rectCoords[ 1 ] = aPos - aW - aH;
				rectCoords[ 2 ] = aPos - aW + aH;
				rectCoords[ 3 ] = aPos + aW + aH;
				vec3 aColor = rectAreaLights[ i ].color * aReach * pow2( saturate( 1.0 - pow4( aDist / aRange ) ) );
				#ifdef STANDARD
					// Hidden bounce panels: honed stone must not show their outline
					float aGloss = mix( 0.18, 1.0, metalnessFactor );
				#else
					const float aGloss = 1.0;
				#endif
				reflectedLight.directSpecular += aGloss * aColor * ltcF * LTC_Evaluate( geometryNormal, geometryViewDir, geometryPosition, ltcM, rectCoords );
				reflectedLight.directDiffuse += aColor * material.diffuseContribution * LTC_Evaluate( geometryNormal, geometryViewDir, geometryPosition, mat3( 1.0 ), rectCoords );
				#ifdef USE_CLEARCOAT
					clearcoatSpecularDirect += 0.12 * aColor * ccF * LTC_Evaluate( geometryClearcoatNormal, geometryViewDir, geometryPosition, ccM, rectCoords );
				#endif
			}
		}
	}
	#endif
#endif`;

function swap(source: string, pattern: RegExp, replacement: string, name: string): string {
  if (!pattern.test(source)) {
    console.warn(`fast-lights: three.js ${THREE.REVISION} changed its ${name} loop; using the original`);
    return source;
  }
  return source.replace(pattern, () => replacement);
}

export function patchLightChunk(source: string): string {
  let out = source;
  const point = out.match(POINT_LOOP)?.[0] ?? '';
  out = swap(out, POINT_LOOP, `#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0\n${point}\n#else\n${pointLoop}\n#endif`, 'point');
  const spot = out.match(SPOT_LOOP)?.[0] ?? '';
  out = swap(out, SPOT_LOOP, `#if NUM_SPOT_LIGHT_MAPS > 0 || NUM_SPOT_LIGHT_SHADOWS > 0\n${spot}\n#else\n${spotLoop}\n#endif`, 'spot');
  return swap(out, AREA_BLOCK, areaBlock, 'area');
}

let installed = false;
export function installFastLights(): void {
  if (installed) return;
  installed = true;
  THREE.ShaderChunk.lights_fragment_begin = patchLightChunk(THREE.ShaderChunk.lights_fragment_begin);
  THREE.ShaderChunk.lights_pars_begin += ROOM_REACH;
  THREE.ShaderChunk.lights_physical_pars_fragment = `#define PHYSICAL_AREA_LIGHTS\n${THREE.ShaderChunk.lights_physical_pars_fragment}`;
}
