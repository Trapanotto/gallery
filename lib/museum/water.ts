import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { OUTDOOR_GLSL, TERRAIN, type OutdoorUniforms } from './outdoor-shading.ts';
import { textures } from './texture-stream.ts';
import { LAKESIDE, MOVERS, registerMirror } from './mirrors.ts';
import { createRoomPicture, ROOM_PICTURE_GLSL, type RoomPicture } from './room-picture.ts';

export interface AnimatedWaterSurface {
  mesh: THREE.Object3D;
  update: (time: number, sunDir?: THREE.Vector3, sunColor?: THREE.Color, skyColor?: THREE.Color) => void;
  addRipple?: (x: number, z: number, strength?: number) => void;
  forceNextRender?: () => void;
  setMirrorConfig?: (enabled: boolean, interval: number, size?: number) => void;
  setMirrorActive?: (active: boolean) => void;
  dispose: () => void;
}

/**
 * Shared non-harmonic rotated FBM ripple & caustic GLSL library.
 * Zero grid repetition, silky continuous motion, physical Schlick Fresnel.
 */
const WATER_NOISE_GLSL = /* glsl */ `
float wHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
    mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float wFbm(vec2 p) {
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * wNoise(p);
    p = rot * p * 2.07 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}
float wFbm2(vec2 p) {
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  return 0.62 * wNoise(p) + 0.38 * wNoise(rot * p * 2.07 + vec2(1.7, 9.2));
}
float lakeSwell(vec2 xz, float t, float freq, float speed) {
  vec2 p1 = xz * freq + vec2(t * speed, t * speed * 0.63);
  vec2 p2 = mat2(0.76, -0.65, 0.65, 0.76) * xz * (freq * 1.67) + vec2(-t * speed * 0.81, t * speed * 1.12);
  return wFbm2(p1) * 0.60 + wFbm2(p2) * 0.40;
}
float waterHeight(vec2 xz, float t, float freq, float speed) {
  vec2 p1 = xz * freq + vec2(t * speed, t * speed * 0.63);
  vec2 p2 = mat2(0.76, -0.65, 0.65, 0.76) * xz * (freq * 1.67) + vec2(-t * speed * 0.81, t * speed * 1.12);
  vec2 p3 = mat2(0.32, 0.94, -0.94, 0.32) * xz * (freq * 2.91) + vec2(t * speed * 1.24, -t * speed * 0.57);
  return wFbm(p1) * 0.5 + wFbm(p2) * 0.33 + wFbm(p3) * 0.17;
}
`;

export interface ReflectivePoolOptions {
  geometry: THREE.BufferGeometry;
  textureSize?: number;
  deepColor: string;
  shallowColor: string;
  rippleStrength?: number;
  rippleFreq?: number;
  rippleSpeed?: number;
  reflectivity?: number;
  opacity?: number;
  causticIntensity?: number;
  /** The surroundings as this water mirrors them. */
  picture: RoomPicture;
}

/**
 * Real-time planar-reflective architectural water pool using Three.js Reflector
 * upgraded with a custom Fresnel + multi-octave FBM ripple + caustic GLSL shader.
 */
export function createReflectivePool(opts: ReflectivePoolOptions): AnimatedWaterSurface {
  const {
    geometry,
    textureSize = 384,
    deepColor,
    shallowColor,
    rippleStrength = 0.038,
    rippleFreq = 0.52,
    rippleSpeed = 0.18,
    reflectivity = 0.88,
    opacity = 0.84,
    causticIntensity = 0.25,
    picture,
  } = opts;

  const customShader = {
    name: 'MuseumReflectiveWater',
    uniforms: {
      color: { value: new THREE.Color(deepColor) },
      tDiffuse: { value: null },
      textureMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(deepColor) },
      uShallowColor: { value: new THREE.Color(shallowColor) },
      uRippleStrength: { value: rippleStrength },
      uRippleFreq: { value: rippleFreq },
      uRippleSpeed: { value: rippleSpeed },
      uReflectivity: { value: reflectivity },
      uOpacity: { value: opacity },
      uCaustic: { value: causticIntensity },
      uTurn: { value: 0 }, uGrain: { value: 0 }, uCompact: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.38, 0.72, -0.58).normalize() },
      uSunColor: { value: new THREE.Color('#fff1d6') },
      uSplash: { value: new THREE.Vector4(0, 0, -999, 0) },
      uSplash2: { value: new THREE.Vector4(0, 0, -999, 0) },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUvReflect;
      varying vec3 vWorldPos;
      varying vec2 vLocalUv;
      void main() {
        vLocalUv = uv;
        vUvReflect = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform float uRippleStrength;
      uniform float uRippleFreq;
      uniform float uRippleSpeed;
      uniform float uReflectivity;
      uniform float uOpacity;
      uniform float uCaustic;
      ${ROOM_PICTURE_GLSL}
      uniform float uTurn, uGrain, uCompact; // spreads the picture's pixels over time, where frames are blended
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec4 uSplash;
      uniform vec4 uSplash2;

      varying vec4 vUvReflect;
      varying vec3 vWorldPos;
      varying vec2 vLocalUv;

      ${WATER_NOISE_GLSL}

      void main() {
        float eps = 0.085;
        float hC, hX, hZ;
        if (uCompact > 0.5) {
          hC = lakeSwell(vWorldPos.xz, uTime, uRippleFreq, uRippleSpeed);
          hX = lakeSwell(vWorldPos.xz + vec2(eps, 0.0), uTime, uRippleFreq, uRippleSpeed);
          hZ = lakeSwell(vWorldPos.xz + vec2(0.0, eps), uTime, uRippleFreq, uRippleSpeed);
        } else {
          hC = waterHeight(vWorldPos.xz, uTime, uRippleFreq, uRippleSpeed);
          hX = waterHeight(vWorldPos.xz + vec2(eps, 0.0), uTime, uRippleFreq, uRippleSpeed);
          hZ = waterHeight(vWorldPos.xz + vec2(0.0, eps), uTime, uRippleFreq, uRippleSpeed);
        }
        vec3 n = normalize(vec3((hC - hX) * (uRippleStrength * 34.0), 1.0, (hC - hZ) * (uRippleStrength * 34.0)));
        float splashAge = uTime - uSplash.z;
        if (uSplash.w > 0.001 && splashAge > 0.0 && splashAge < 4.5) {
          vec2 sd = vWorldPos.xz - uSplash.xy;
          float sr = length(sd);
          float front = splashAge * 2.4;
          float env = exp(-abs(sr - front) * 1.45) * exp(-splashAge * 1.05) * smoothstep(0.0, 0.12, sr);
          float wave = cos((sr - front) * 11.0) * env * uSplash.w * 0.22;
          vec2 sDir = sd / max(sr, 0.001);
          n = normalize(n + vec3(sDir.x * wave, 0.0, sDir.y * wave));
        }
        float splashAge2 = uTime - uSplash2.z;
        if (uSplash2.w > 0.001 && splashAge2 > 0.0 && splashAge2 < 4.5) {
          vec2 sd = vWorldPos.xz - uSplash2.xy;
          float sr = length(sd);
          float front = splashAge2 * 2.4;
          float env = exp(-abs(sr - front) * 1.45) * exp(-splashAge2 * 1.05) * smoothstep(0.0, 0.12, sr);
          float wave = cos((sr - front) * 11.0) * env * uSplash2.w * 0.22;
          vec2 sDir = sd / max(sr, 0.001);
          n = normalize(n + vec3(sDir.x * wave, 0.0, sDir.y * wave));
        }

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(n, viewDir), 0.0, 1.0);
        // Physical Schlick Fresnel tuned for clear dark museum water
        float fresnel = 0.06 + (1.0 - 0.06) * pow(1.0 - NdotV, 3.8);

        // Gently perturb planar reflection UVs by ripple normal & clamp HDR
        // Rich architectural dome/oculus procedural reflection fallback while room picture is baking
        vec4 ruv = vUvReflect;
        float distFade = clamp(ruv.w * 0.09, 0.35, 1.8);
        ruv.xy += n.xz * uRippleStrength * distFade * 4.5;
        vec3 R = reflect(-viewDir, n);
        float met;
        vec3 up = normalize(vec3(R.x, max(abs(R.y), 0.01), R.z));
        vec3 dir = follow(vWorldPos, up + (vec3(wHash(gl_FragCoord.xy + uTurn), wHash(gl_FragCoord.yx + uTurn + 5.0), 0.5) - 0.5) * uGrain, 0.3, 1.36, roomEnd(vWorldPos, up), 0.25, met);
        float poolMip = uGrain > 0.0 ? 0.0 : smoothstep(0.006, 0.032, uRippleStrength) * 1.1;
        vec3 reflCol = clamp(textureLod(tRoom, dir, poolMip).rgb, vec3(0.0), vec3(1.8));
        if (uReady < 0.999) {
          float isBrightPool = smoothstep(0.04, 0.14, dot(uDeepColor, vec3(0.299, 0.587, 0.114)));
          float az = atan(R.z, R.x);
          float domeRib = 0.5 + 0.5 * cos(az * 24.0);
          float domeRing = 0.5 + 0.5 * sin(R.y * 26.0);
          float oculus = smoothstep(0.68, 0.88, R.y);
          float horizonGlow = pow(1.0 - clamp(R.y, 0.0, 1.0), 2.4);
          vec3 brightRefl = mix(vec3(0.46, 0.41, 0.35), vec3(0.76, 0.68, 0.56), domeRib * 0.40 + domeRing * 0.32);
          brightRefl = mix(brightRefl, vec3(0.90, 0.96, 1.0), oculus * 0.92);
          brightRefl += vec3(0.48, 0.40, 0.28) * horizonGlow * 0.46;
          float haloRing = smoothstep(0.45, 0.62, R.y) * (1.0 - smoothstep(0.64, 0.78, R.y));
          vec3 darkRefl = mix(vec3(0.05, 0.06, 0.09), vec3(0.64, 0.46, 0.24), haloRing * 0.60);
          darkRefl += vec3(0.24, 0.20, 0.16) * domeRib * 0.12;
          vec3 fallbackRefl = mix(darkRefl, brightRefl, isBrightPool) * (0.72 + 0.42 * fresnel);
          reflCol = mix(fallbackRefl, reflCol, uReady);
        }
        vec4 moving;
        if (uCompact > 0.5) {
          vec2 uvC = clamp(ruv.xy / max(0.0001, ruv.w), vec2(0.002), vec2(0.998));
          vec2 o = vec2(0.0014, 0.0009);
          moving = 0.25 * (
            texture2D(tDiffuse, clamp(uvC + vec2( o.x,  o.y), vec2(0.002), vec2(0.998))) +
            texture2D(tDiffuse, clamp(uvC + vec2(-o.x,  o.y), vec2(0.002), vec2(0.998))) +
            texture2D(tDiffuse, clamp(uvC + vec2( o.x, -o.y), vec2(0.002), vec2(0.998))) +
            texture2D(tDiffuse, clamp(uvC + vec2(-o.x, -o.y), vec2(0.002), vec2(0.998)))
          );
          moving = clamp(moving, vec4(0.0), vec4(1.8, 1.8, 1.8, 1.0));
        } else {
          moving = clamp(texture2DProj(tDiffuse, ruv), vec4(0.0), vec4(1.8, 1.8, 1.8, 1.0));
        }
        reflCol = reflCol * (1.0 - moving.a) + moving.rgb;

        // Serene dual-layer interference caustic web (HDR-clamped so dome reflection stays crystal-clear!)
        float caustic = 0.0;
        if (uCaustic > 0.001) {
          float c1 = wFbm(vWorldPos.xz * 0.95 + vec2(uTime * 0.16, -uTime * 0.12) + n.xz * 1.35);
          float c2 = wFbm(vWorldPos.xz * 1.52 + vec2(-uTime * 0.13, uTime * 0.17) - n.xz * 1.15);
          float causticA = pow(clamp(1.0 - abs(c1 - c2) * 3.2, 0.0, 1.0), 5.0) * (uCaustic * 0.38);
          float causticB = 0.0;
          if (uCompact < 0.5) {
            float c3 = wFbm(vWorldPos.xz * 2.15 + vec2(uTime * 0.09, uTime * 0.14) + n.zx * 0.8);
            causticB = pow(clamp(1.0 - abs(c2 - c3) * 3.6, 0.0, 1.0), 6.0) * (uCaustic * 0.18);
          }
          caustic = clamp(causticA + causticB, 0.0, 0.48) * mix(1.0, 0.55, fresnel);
        }

        vec3 baseWater = mix(uDeepColor, uShallowColor, clamp((1.0 - fresnel) * 0.65, 0.0, 1.0));
        baseWater += mix(vec3(0.55, 0.84, 0.96), vec3(0.96, 0.88, 0.72), 0.35) * caustic;

        float reflMixAmt = mix(clamp(fresnel * 0.90 + 0.48, 0.48, 0.96), clamp(fresnel * uReflectivity + 0.30, 0.0, 0.97), uReady);
        vec3 col = clamp(mix(baseWater, reflCol, reflMixAmt), vec3(0.0), vec3(2.2));

        // Gentle sunlight specular sheen on crests (softened to eliminate distracting white orb dots)
        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 110.0);
        col += uSunColor * spec * 0.42;

        // Slight soft darkening right along pool border for meniscus grounding
        float edge = min(min(vLocalUv.x, 1.0 - vLocalUv.x), min(vLocalUv.y, 1.0 - vLocalUv.y));
        float alpha = mix(uOpacity * 0.92, min(0.97, uOpacity + fresnel * 0.18), fresnel);
        col *= mix(0.82, 1.0, smoothstep(0.0, 0.08, edge));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  };

  const reflector = new Reflector(geometry, {
    clipBias: 0.004,
    textureWidth: textureSize,
    textureHeight: textureSize,
    multisample: 0,
    color: 0x809098,
    shader: customShader,
  });

  const mat = reflector.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  reflector.userData.skipGTAO = true;
  reflector.userData.skipReflector = true;
  reflector.userData.skipLakeReflector = true;

  const mirror = registerMirror(reflector, { layer: MOVERS, calm: false });
  Object.assign(mat.uniforms, picture.uniforms); // assigned afterwards: Reflector copies its uniforms
  picture.attach(reflector);

  let splashSlot = 0;
  return {
    mesh: reflector,
    update: (time, sunDir, sunColor) => {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uTurn.value = (mat.uniforms.uTurn.value + 7.3) % 97;
      if (sunDir) mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      if (sunColor) mat.uniforms.uSunColor.value.copy(sunColor);
    },
    addRipple: (x, z, strength = 1.0) => {
      const target = splashSlot === 0 ? mat.uniforms.uSplash : mat.uniforms.uSplash2;
      target.value.set(x, z, mat.uniforms.uTime.value, strength);
      splashSlot = 1 - splashSlot;
    },
    forceNextRender: mirror.refresh,
    setMirrorConfig: (enabled, interval, size = 512) => {
      picture.setSize(size);
      const rt = reflector.getRenderTarget(), rtSize = Math.min(textureSize, size);
      if (rt.width !== rtSize) rt.setSize(rtSize, rtSize);
      mat.uniforms.uCompact.value = size <= 256 ? 1 : 0;
      mat.uniforms.uGrain.value = size > 512 ? 0.004 : 0;
      mirror.setEnabled(enabled);
      mirror.setInterval(interval);
      mirror.refresh();
    },
    dispose: () => {
      mirror.dispose();
      geometry.dispose();
      reflector.dispose();
    },
  };
}

export interface LakeOptions {
  outdoor: OutdoorUniforms;
  heightTexture: THREE.Texture;
  /** Landscape and sky, which the lake mirrors from a picture; all else by the lake is drawn live. */
  scenery: THREE.Object3D;
  compact?: boolean;
}

/**
 * Mountain lake: a wind-sea normal map at three scales, planar reflections that
 * already contain the haze, and colour from the true water depth.
 */
export function createAlpineLakeSurface({ outdoor, heightTexture, scenery, compact = false }: LakeOptions): AnimatedWaterSurface {
  // Unrotated plane: Reflector derives its mirror plane from local +Z.
  const geo = new THREE.PlaneGeometry(620, 434, 1, 1);
  const initFace = compact ? 256 : 1024;
  const initRt = compact ? 384 : 1024;
  const picture = createRoomPicture({
    room: new THREE.Box3(new THREE.Vector3(-900, TERRAIN.lakeY, -1100), new THREE.Vector3(900, 900, 700)), eye: new THREE.Vector3(0, TERRAIN.lakeY + 1.7, -88),
    zone: new THREE.Box3(new THREE.Vector3(-300, -10, -500), new THREE.Vector3(300, 60, -20)),
    face: initFace, near: 0.3, far: 2400, outdoors: true, every: 20, soft: false,
    without: (o) => o !== scenery && o !== scenery.parent && (o.parent === scenery.parent || Boolean(o.parent && o.parent === scenery.parent?.parent)),
  });
  const waves = textures.get('/landscape/waves.webp', { flipY: false, priority: 1, fill: [128, 128, 128] });
  const reflector = new Reflector(geo, {
    clipBias: 0.02,
    textureWidth: initRt,
    textureHeight: initRt,
    multisample: 0,
    shader: {
      name: 'AlpineLake',
      uniforms: { color: { value: new THREE.Color() }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, uCompact: { value: compact ? 1 : 0 }, uSplash: { value: new THREE.Vector4(0, 0, -999, 0) } },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUvReflect;
        varying vec3 vWp;
        void main() {
          vUvReflect = textureMatrix * vec4( position, 1.0 );
          vec4 wp = modelMatrix * vec4( position, 1.0 );
          vWp = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        ${OUTDOOR_GLSL}
        uniform sampler2D tDiffuse, tWaves, tHeight, tPebbles;
        ${ROOM_PICTURE_GLSL}
        varying vec4 vUvReflect;
        varying vec3 vWp;
        uniform sampler2D tDepth;
        uniform mat4 uUnproject;
        uniform float uCompact;
        uniform vec4 uSplash;

        vec2 slope( vec2 p ) { return ( texture2D( tWaves, p ).rg - 0.5 ) * 2.0; }

        void main() {
          vec2 xz = vWp.xz;
          float dist = distance( cameraPosition, vWp );
          vec3 V = ( cameraPosition - vWp ) / dist;
          float depth = max( ${TERRAIN.lakeY.toFixed(2)} - texture2D( tHeight, terrainUv( xz ) ).r, 0.0 );

          // Cat's paws: patches of breeze between calm, glassy water
          float gust = texture2D( tNoise, xz * 0.0042 + uTime * vec2( 0.0016, 0.0009 ) ).r;
          float wind = mix( 0.16, 1.0, smoothstep( 0.28, 0.80, gust ) );
          // Far off, whole gusts share a pixel: no hard-edged pale sheet under the shore
          wind = mix( wind, 0.16 + wind * 0.26, smoothstep( 50.0, 170.0, dist ) );
          wind = mix( wind, 0.2, smoothstep( 90.0, 190.0, dist ) );
          wind *= mix( 0.35, 1.0, smoothstep( 0.0, 2.5, depth ) );

          // Bent coordinates: seen flat from a boat, a repeating map would line up as a grid
          vec2 bent = xz + ( textureLod( tNoise, xz * 0.0063, 4.0 ).rg - 0.5 ) * 34.0;
          vec2 s = slope( mat2( 0.91, 0.41, -0.41, 0.91 ) * bent / 23.0 + uTime * vec2( 0.011, 0.007 ) ) * 0.050 * mix( 1.0, 0.55, smoothstep( 60.0, 160.0, dist ) );
          s += slope( mat2( 0.80, 0.60, -0.60, 0.80 ) * bent / 8.3 - uTime * vec2( 0.021, -0.013 ) ) * 0.050 * ( 1.0 - 0.8 * smoothstep( 40.0, 140.0, dist ) );
          s += slope( mat2( 0.35, -0.94, 0.94, 0.35 ) * xz / 2.7 + uTime * vec2( 0.034, 0.041 ) ) * 0.055 * ( 1.0 - smoothstep( 20.0, 120.0, dist ) );
          s *= wind;
          float splashAge = uTime - uSplash.z;
          if ( uSplash.w > 0.001 && splashAge > 0.0 && splashAge < 5.0 ) {
            vec2 sd = xz - uSplash.xy;
            float sr = length( sd );
            float front = splashAge * 2.8;
            float env = exp( -abs( sr - front ) * 1.15 ) * exp( -splashAge * 0.9 ) * smoothstep( 0.0, 0.16, sr );
            float wave = cos( ( sr - front ) * 9.5 ) * env * uSplash.w * 0.24;
            s += ( sd / max( sr, 0.001 ) ) * wave;
          }
          vec3 n = normalize( vec3( -s.x, 1.0, -s.y ) );

          // Waves steeper than the view ray are hidden; this widens the grazing mirror
          float nv = max( dot( n, V ), 0.0 );
          float rough = ( length( s ) + 0.03 * wind ) * mix( 1.0, 0.25, smoothstep( 60.0, 200.0, dist ) );
          float F = 0.02 + 0.98 * pow( 1.0 - nv, 5.0 ) / ( 1.0 + 9.0 * rough );

          vec3 R = reflect( -V, n ); R.y = abs( R.y );
          vec3 sky = skyColor( normalize( R + vec3( 0.0, 0.02, 0.0 ) ), 0.0 );
          vec3 hills = aerial( skyAmbient( vec3( 0.0, 0.3, 0.95 ) ) * vec3( 0.10, 0.13, 0.09 ), vWp + R * 260.0 );
          vec3 refl = mix( hills, sky, smoothstep( 0.12, 0.42, R.y ) );
          if ( uReady > 0.5 ) {
            vec2 lean = s * mix( 0.55, 0.14, smoothstep( 5.0, 160.0, dist ) );
            vec3 calm = reflect( -V, normalize( vec3( -lean.x, 1.0, -lean.y ) ) );
            calm = normalize( vec3( calm.x, max( abs( calm.y ), 0.004 ), calm.z ) );
            float met;
            vec3 dir = normalize( follow( vWp, calm, 3.0, 1.34, 1700.0, 0.6, met ) );
            // Near the far bank a wide smear would pull sky over the dark shoreline
            float smear = ( 0.010 + 0.022 * smoothstep( 0.0, 90.0, dist ) * ( 1.0 - 0.9 * smoothstep( 90.0, 190.0, dist ) ) ) * wind;
            vec3 m = vec3( 0.0 );
            if ( uCompact > 0.5 ) {
              for ( int i = 0; i < 2; i ++ ) m += textureLod( tRoom, dir + vec3( 0.0, ( float( i ) - 0.5 ) * smear, 0.0 ), 0.0 ).rgb;
              refl = m * 0.5;
            } else {
              for ( int i = 0; i < 4; i ++ ) m += textureLod( tRoom, dir + vec3( 0.0, ( float( i ) - 1.5 ) * smear, 0.0 ), 0.0 ).rgb;
              refl = m * 0.25;
            }
            vec2 px = vec2( s.x * 0.55, s.y * 1.1 ) * mix( 1.4, 0.30, smoothstep( 5.0, 160.0, dist ) );
            vec2 uv = clamp( vUvReflect.xy / vUvReflect.w + px, 0.003, 0.997 );
            vec4 h = uUnproject * vec4( vec3( uv, texture2D( tDepth, uv ).r ) * 2.0 - 1.0, 1.0 );
            if ( distance( h.xyz / h.w, vWp ) < met + 1.0 ) { // trees on the bank stand in front of the house
              vec4 near = vec4( 0.0 );
              if ( uCompact > 0.5 ) {
                for ( int i = 0; i < 2; i ++ ) near += texture2D( tDiffuse, clamp( uv + vec2( 0.0, ( float( i ) - 0.5 ) * smear ), 0.003, 0.997 ) );
                refl = refl * ( 1.0 - near.a * 0.5 ) + near.rgb * 0.5;
              } else {
                for ( int i = 0; i < 4; i ++ ) near += texture2D( tDiffuse, clamp( uv + vec2( 0.0, ( float( i ) - 1.5 ) * smear ), 0.003, 0.997 ) );
                refl = refl * ( 1.0 - near.a * 0.25 ) + near.rgb * 0.25;
              }
            }
          }

          // Glacial flour scatters green-blue light back out of deep water
          float cosT = sqrt( 1.0 - ( 1.0 - V.y * V.y ) / 1.77 );
          vec3 trans = exp( -vec3( 1.15, 0.42, 0.46 ) * depth * ( 1.0 + 1.0 / cosT ) * 0.75 );
          vec3 stones; // refracted pebble bed
          vec2 bed = xz + s * depth * 5.0;
          vec3 near = texture2D( tPebbles, bed / 2.7 ).rgb, broad = texture2D( tPebbles, bed.yx / 8.3 + 0.4 ).rgb;
          stones = mix( near, broad, 0.35 ) * vec3( 0.52, 0.54, 0.48 ) * ( 0.6 + 0.9 * texture2D( tNoise, xz * 0.11 ).r );
          float vis = dot( texture2D( tLight, terrainUv( xz ) ).rgb, uMood );
          vec3 light = uSun * vis * uSunDir.y + uSky;
          float caustic = pow( texture2D( tWaves, xz / 3.1 + s * 0.6 + uTime * 0.02 ).b * texture2D( tWaves, xz.yx / 2.3 - uTime * 0.017 ).b * 3.1, 3.0 );
          stones *= 0.85 + 0.30 * min( caustic, 1.6 ) * vis;
          vec3 body = stones * trans + vec3( 0.008, 0.036, 0.042 ) * ( 1.0 - trans );
          vec3 col = body * light;

          // Thin line of lapping water, no painted foam
          float lap = texture2D( tNoise, xz * 0.23 + uTime * vec2( 0.012, -0.008 ) ).g + sin( uTime * 0.8 + xz.x * 0.35 + xz.y * 0.28 ) * 0.05;
          float edge = smoothstep( 0.16, 0.02, depth ) * smoothstep( 0.0, 0.03, depth );
          col += light * 0.30 * edge * smoothstep( 0.48, 0.66, lap );

          col = mix( aerial( col, vWp ), refl, clamp( F, 0.0, 1.0 ) );

          // Sun or moon glitter
          vec3 H = normalize( uSunDir + V );
          float width = 0.010 + rough * 0.10;
          float nh = max( dot( n, H ), 0.0 );
          float glint = exp( -( 1.0 - nh * nh ) / ( nh * nh * width ) ) / ( width * 40.0 );
          col += uSun * vis * min( glint * ( 0.02 + 0.98 * pow( 1.0 - max( dot( H, V ), 0.0 ), 5.0 ) ) * 3.0, 6.0 );
          gl_FragColor = vec4( col, 1.0 );
        }`,
    },
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(0, TERRAIN.lakeY, -241); // reaches under the terrace, so land, not an edge, ends the lake
  reflector.userData.skipGTAO = true;
  reflector.userData.skipReflector = true;
  reflector.userData.skipLakeReflector = true;

  const mat = reflector.material as THREE.ShaderMaterial;
  Object.assign(mat.uniforms, outdoor, { tWaves: { value: waves }, tHeight: { value: heightTexture }, tPebbles: { value: textures.get('pebbles_albedo', { srgb: true }) } }, picture.uniforms);
  picture.attach(reflector);

  const draw = reflector.onBeforeRender;
  reflector.onBeforeRender = function (renderer, scene, camera, ...rest) {
    draw.call(this, renderer, scene, camera, ...rest);
    const cam = reflector.getReflectionCamera(camera as THREE.PerspectiveCamera) as THREE.PerspectiveCamera;
    mat.uniforms.uUnproject.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
  };
  const mirror = registerMirror(reflector, { layer: LAKESIDE, calm: false });
  const depth = new THREE.DepthTexture(initRt, initRt, THREE.UnsignedIntType);
  reflector.getRenderTarget().depthTexture = depth;
  Object.assign(mat.uniforms, { tDepth: { value: depth }, uUnproject: { value: new THREE.Matrix4() } });

  let enabled = true;
  let active = true;
  const sync = () => {
    mirror.setEnabled(enabled && active);
  };

  return {
    mesh: reflector,
    update: () => {},
    addRipple: (x, z, strength = 1.0) => {
      mat.uniforms.uSplash.value.set(x, z, outdoor.uTime.value, strength);
    },
    forceNextRender: mirror.refresh,
    setMirrorConfig: (on, every, size) => {
      enabled = on;
      mirror.setInterval(every);
      if (size) {
        reflector.getRenderTarget().setSize(size, size);
        picture.setSize(size > 512 ? 1024 : size >= 512 ? 512 : 256);
        mat.uniforms.uCompact.value = size < 512 ? 1 : 0;
      }
      mirror.refresh();
      sync();
    },
    setMirrorActive: (on) => {
      if (active === on) return;
      active = on;
      sync();
    },
    dispose: () => {
      mirror.dispose();
      picture.dispose();
      depth.dispose();
      geo.dispose();
      reflector.dispose();
    },
  };
}
