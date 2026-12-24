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
 * three.js sends every lamp as five loose values to every program, again for each
 * camera: half of the CPU time of a frame. The lamps stand still, so they live in one
 * shared block in world space, uploaded only when one of them changes.
 * No material uses uniform groups, so the block can stay on its default binding 0.
 */
const MAX_POINT = 40, MAX_SPOT = 16, MAX_AREA = 24;
const POINT_AT = 0, SPOT_AT = POINT_AT + MAX_POINT * 8, AREA_AT = SPOT_AT + MAX_SPOT * 16;
const block = new Float32Array(AREA_AT + MAX_AREA * 16);
const LIGHT_BLOCK = /* glsl */ `
layout( std140 ) uniform FastLights {
	vec4 fastPoint[ ${MAX_POINT * 2} ]; // position, range | colour, decay
	vec4 fastSpot[ ${MAX_SPOT * 4} ];  // position, range | colour, decay | direction, cone | penumbra
	vec4 fastArea[ ${MAX_AREA * 4} ];  // position, range | half width | half height | colour
};`;

/**
 * Lights cast no shadows, so without this they would shine through the walls of
 * neighbouring rooms, and every pixel would pay for all of them. The building has
 * three parts: west wing (x < -17), hall, east wing (x > 17), joined by portals
 * where a light fades out over three metres.
 */
export const ROOM_REACH = /* glsl */ `
${LIGHT_BLOCK}
// A point source on polished metal is infinitely small and would burn out; a real
// lamp spreads the same light over its reflector
vec3 softSpec( const in vec3 s ) { return s / ( 1.0 + 0.7 * max( s.r, max( s.g, s.b ) ) ); }
// World space
float roomReach( const in vec3 l, const in vec3 p ) {
	if ( abs( l.x ) > 17.0 && l.z > -28.0 && l.z < 14.0 ) {
		if ( p.z < -28.3 || p.z > 14.05 ) return 0.0;
		return smoothstep( 14.0, 17.0, p.x * sign( l.x ) );
	}
	// Lamps inside the hall do not shine out through the south walls of the wings
	if ( l.z < 25.0 && p.z > 14.05 && abs( p.x ) > 18.4 ) return 0.0;
	return 1.0 - smoothstep( 19.0, 22.0, abs( p.x ) ) * step( -28.3, p.z ) * step( p.z, 14.05 );
}
`;

const fastPosition = /* glsl */ `
	mat3 fastView = mat3( viewMatrix );
	vec3 fastP = ( geometryPosition - viewMatrix[ 3 ].xyz ) * fastView;`;

const pointLoop = /* glsl */ `
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		vec4 fastA = fastPoint[ i * 2 ], fastB = fastPoint[ i * 2 + 1 ];
		vec3 fastL = fastA.xyz - fastP;
		float fastD2 = dot( fastL, fastL );
		float fastW = fastA.w == 0.0 || fastD2 < fastA.w * fastA.w ? roomReach( fastA.xyz, fastP ) : 0.0;
		if ( fastW > 0.0 ) {
			float fastD = sqrt( fastD2 );
			directLight.direction = fastView * ( fastL / fastD );
			directLight.color = fastB.rgb * ( fastW * getDistanceAttenuation( fastD, fastA.w, fastB.w ) );
			directLight.visible = true;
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
		vec4 fastA = fastSpot[ i * 4 ], fastC = fastSpot[ i * 4 + 2 ];
		vec3 fastL = fastA.xyz - fastP;
		float fastD = length( fastL );
		float fastCone = fastA.w == 0.0 || fastD < fastA.w ? getSpotAttenuation( fastC.w, fastSpot[ i * 4 + 3 ].x, dot( fastL, fastC.xyz ) / fastD ) : 0.0;
		if ( fastCone > 0.0 ) {
			vec4 fastB = fastSpot[ i * 4 + 1 ];
			directLight.direction = fastView * ( fastL / fastD );
			directLight.color = fastB.rgb * ( fastCone * getDistanceAttenuation( fastD, fastA.w, fastB.w ) );
			directLight.visible = true;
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
			vec4 aA = fastArea[ i * 4 ];
			vec3 aWw = fastArea[ i * 4 + 1 ].xyz, aHw = fastArea[ i * 4 + 2 ].xyz;
			vec3 aD = fastP - aA.xyz;
			float aRange = aA.w;
			float aDist = length( aD );
			// cross( v1, v2 ) of the light quad: only the front half-space is lit
			float aReach = aDist < aRange && dot( cross( aHw, aWw ), aD ) >= 0.0 ? roomReach( aA.xyz, fastP ) : 0.0;
			if ( aReach > 0.0 ) {
				vec3 aPos = geometryPosition - fastView * aD, aW = fastView * aWw, aH = fastView * aHw;
				vec3 rectCoords[ 4 ];
				rectCoords[ 0 ] = aPos + aW - aH;
				rectCoords[ 1 ] = aPos - aW - aH;
				rectCoords[ 2 ] = aPos - aW + aH;
				rectCoords[ 3 ] = aPos + aW + aH;
				vec3 aColor = fastArea[ i * 4 + 3 ].rgb * aReach * pow2( saturate( 1.0 - pow4( aDist / aRange ) ) );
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
  // IncidentLight directLight; is the last declaration before the light loops
  let out = swap(source, /IncidentLight directLight;/, `IncidentLight directLight;\n${fastPosition}`, 'setup');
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

const rotation = new THREE.Matrix4();
const axis = new THREE.Vector3();
const aim = new THREE.Vector3();
let lamps: THREE.Light[] = [];
let age = 0;
let buffer: WebGLBuffer | null = null;
let sent: Float32Array | null = null;
const lit = (o: THREE.Object3D | null): boolean => { for (; o; o = o.parent) if (!o.visible) return false; return true; };

/**
 * The number of lit lamps is part of every shader. A lamp inside a group that is hidden from some
 * places changes it, and three.js then builds every shader anew inside one frame: the picture
 * stood still for up to a minute on entering a wing. So lamps hang in the scene itself.
 */
export function freeLamps(scene: THREE.Scene): number {
  scene.updateMatrixWorld(true);
  const inside: THREE.Light[] = [];
  scene.traverse((o) => { if ((o as THREE.Light).isLight && o.parent !== scene) inside.push(o as THREE.Light); });
  inside.forEach((l) => scene.attach(l));
  return inside.length;
}

/** Call once per frame, after the world matrices are up to date. */
export function syncFastLights(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
  if (age++ % 60 === 0) {
    lamps = [];
    scene.traverse((o) => { if ((o as THREE.Light).isLight) lamps.push(o as THREE.Light); });
  }
  let p = 0, s = 0, a = 0;
  const put = (at: number, x: number, y: number, z: number, w: number) => { block[at] = x; block[at + 1] = y; block[at + 2] = z; block[at + 3] = w; };
  for (const l of lamps) {
    const m = l.matrixWorld.elements, c = l.color, i = l.intensity;
    if (l instanceof THREE.PointLight && p < MAX_POINT) {
      if (!lit(l)) continue;
      const at = POINT_AT + p++ * 8;
      put(at, m[12], m[13], m[14], l.distance);
      put(at + 4, c.r * i, c.g * i, c.b * i, l.decay);
    } else if (l instanceof THREE.SpotLight && s < MAX_SPOT) {
      if (!lit(l)) continue;
      const at = SPOT_AT + s++ * 16;
      aim.setFromMatrixPosition(l.matrixWorld).sub(axis.setFromMatrixPosition(l.target.matrixWorld)).normalize();
      put(at, m[12], m[13], m[14], l.distance);
      put(at + 4, c.r * i, c.g * i, c.b * i, l.decay);
      put(at + 8, aim.x, aim.y, aim.z, Math.cos(l.angle));
      put(at + 12, Math.cos(l.angle * (1 - l.penumbra)), 0, 0, 0);
    } else if (l instanceof THREE.RectAreaLight && a < MAX_AREA) {
      if (!lit(l)) continue;
      const at = AREA_AT + a++ * 16;
      rotation.extractRotation(l.matrixWorld);
      put(at, m[12], m[13], m[14], 16 + 1.2 * Math.max(l.width, l.height));
      axis.set(l.width / 2, 0, 0).applyMatrix4(rotation);
      put(at + 4, axis.x, axis.y, axis.z, 0);
      axis.set(0, l.height / 2, 0).applyMatrix4(rotation);
      put(at + 8, axis.x, axis.y, axis.z, 0);
      put(at + 12, c.r * i, c.g * i, c.b * i, 0);
    }
  }
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (!buffer || !sent) {
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
    gl.bufferData(gl.UNIFORM_BUFFER, block, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buffer);
    sent = block.slice();
    return;
  }
  for (let k = 0; k < block.length; k++) {
    if (block[k] === sent[k]) continue;
    gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, block);
    sent.set(block);
    return;
  }
}

export function releaseFastLights(renderer: THREE.WebGLRenderer): void {
  if (buffer) (renderer.getContext() as WebGL2RenderingContext).deleteBuffer(buffer);
  buffer = sent = null;
  lamps = [];
  age = 0;
}
