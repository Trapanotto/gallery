import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { OUTDOOR_GLSL, TERRAIN, type OutdoorUniforms } from './outdoor-shading.ts';
import { textures } from './texture-stream.ts';

// Global recursion guard: prevents an active planar Reflector pass (e.g. Alpine Lake)
// from triggering another Reflector (e.g. Rotunda pool) and corrupting its tDiffuse/textureMatrix.
let isRenderingReflector = false;

export interface AnimatedWaterSurface {
  mesh: THREE.Object3D;
  update: (time: number, sunDir?: THREE.Vector3, sunColor?: THREE.Color, skyColor?: THREE.Color) => void;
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
  updateInterval?: number;
  phaseOffset?: number;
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
    updateInterval = 2,
    phaseOffset = 0,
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
      uMirrorMix: { value: 1.0 },
      uSunDir: { value: new THREE.Vector3(0.38, 0.72, -0.58).normalize() },
      uSunColor: { value: new THREE.Color('#fff1d6') },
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
      uniform float uMirrorMix;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;

      varying vec4 vUvReflect;
      varying vec3 vWorldPos;
      varying vec2 vLocalUv;

      ${WATER_NOISE_GLSL}

      void main() {
        float eps = 0.085;
        float hC = waterHeight(vWorldPos.xz, uTime, uRippleFreq, uRippleSpeed);
        float hX = waterHeight(vWorldPos.xz + vec2(eps, 0.0), uTime, uRippleFreq, uRippleSpeed);
        float hZ = waterHeight(vWorldPos.xz + vec2(0.0, eps), uTime, uRippleFreq, uRippleSpeed);
        vec3 n = normalize(vec3((hC - hX) * (uRippleStrength * 34.0), 1.0, (hC - hZ) * (uRippleStrength * 34.0)));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(n, viewDir), 0.0, 1.0);
        // Physical Schlick Fresnel tuned for clear dark museum water
        float fresnel = 0.06 + (1.0 - 0.06) * pow(1.0 - NdotV, 3.8);

        // Gently perturb planar reflection UVs by ripple normal & clamp HDR
        // Rich architectural dome/oculus procedural reflection fallback on Mobile (zero extra planar pass!)
        vec4 ruv = vUvReflect;
        float distFade = clamp(ruv.w * 0.09, 0.35, 1.8);
        ruv.xy += n.xz * uRippleStrength * distFade * 4.5;
        vec3 R = reflect(-viewDir, n);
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
        vec3 reflCol = mix(fallbackRefl, clamp(texture2DProj(tDiffuse, ruv).rgb, vec3(0.0), vec3(1.8)), uMirrorMix);

        // Serene dual-layer interference caustic web (HDR-clamped so dome reflection stays crystal-clear!)
        float c1 = wFbm(vWorldPos.xz * 0.95 + vec2(uTime * 0.16, -uTime * 0.12) + n.xz * 1.35);
        float c2 = wFbm(vWorldPos.xz * 1.52 + vec2(-uTime * 0.13, uTime * 0.17) - n.xz * 1.15);
        float causticA = pow(clamp(1.0 - abs(c1 - c2) * 3.2, 0.0, 1.0), 5.0) * (uCaustic * 0.38);
        float c3 = wFbm(vWorldPos.xz * 2.15 + vec2(uTime * 0.09, uTime * 0.14) + n.zx * 0.8);
        float causticB = pow(clamp(1.0 - abs(c2 - c3) * 3.6, 0.0, 1.0), 6.0) * (uCaustic * 0.18);
        float caustic = clamp(causticA + causticB, 0.0, 0.48) * mix(1.0, 0.55, fresnel);

        vec3 baseWater = mix(uDeepColor, uShallowColor, clamp((1.0 - fresnel) * 0.65, 0.0, 1.0));
        baseWater += mix(vec3(0.55, 0.84, 0.96), vec3(0.96, 0.88, 0.72), 0.35) * caustic;

        float reflMixAmt = mix(clamp(fresnel * 0.90 + 0.48, 0.48, 0.96), clamp(fresnel * uReflectivity + 0.30, 0.0, 0.97), uMirrorMix);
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

  // Frame throttling + hide high-poly scanned GLBs (`skipReflector`) inside planar mirror passes!
  const origBeforeRender = reflector.onBeforeRender;
  let frameCounter = phaseOffset;
  let hasRendered = false;
  let mirrorEnabled = true;
  let curInterval = updateInterval;
  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (isRenderingReflector || scene.overrideMaterial || !mirrorEnabled) return;
    if (!hasRendered || frameCounter % curInterval === 0) {
      hasRendered = true;
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (o.visible && o.userData?.skipReflector) {
          o.visible = false;
          hidden.push(o);
        }
      });
      isRenderingReflector = true;
      try {
        origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
      } finally {
        isRenderingReflector = false;
      }
      for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
    }
    frameCounter++;
  };

  return {
    mesh: reflector,
    update: (time, sunDir, sunColor) => {
      mat.uniforms.uTime.value = time;
      if (sunDir) mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      if (sunColor) mat.uniforms.uSunColor.value.copy(sunColor);
    },
    forceNextRender: () => {
      hasRendered = false;
    },
    setMirrorConfig: (enabled, interval) => {
      mirrorEnabled = enabled;
      curInterval = Math.max(1, Math.round(interval));
      mat.uniforms.uMirrorMix.value = enabled ? 1.0 : 0.0;
      if (enabled) hasRendered = false;
    },
    dispose: () => {
      geometry.dispose();
      reflector.dispose();
    },
  };
}

/**
 * Subtle Fresnel-weighted real-time planar floor reflector overlay for honed stone & dark basalt
 * gallery floors so chandeliers, paintings, columns & daylight shimmer realistically!
 */
export function createPolishedFloorReflector(
  geometry: THREE.BufferGeometry,
  options: { textureSize?: number; strength?: number; tint?: string; updateInterval?: number; phaseOffset?: number } = {},
): AnimatedWaterSurface {
  const { textureSize = 256, strength = 0.22, tint = '#d8e0e8', updateInterval = 3, phaseOffset = 0 } = options;

  const floorShader = {
    name: 'MuseumPolishedFloorReflector',
    uniforms: {
      color: { value: new THREE.Color(tint) },
      tDiffuse: { value: null },
      textureMatrix: { value: new THREE.Matrix4() },
      uStrength: { value: strength },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUvReflect;
      varying vec3 vWorldPos;
      void main() {
        vUvReflect = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec3 color;
      uniform float uStrength;
      varying vec4 vUvReflect;
      varying vec3 vWorldPos;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(V.y, 0.0, 1.0);
        float fresnel = 0.14 + 0.86 * pow(1.0 - NdotV, 3.2);
        // Subtle 5-tap micro-blur emulating satin honed stone rather than raw chrome mirror
        vec2 inv = vec2(0.0018, 0.0018);
        vec3 s0 = texture2DProj(tDiffuse, vUvReflect).rgb;
        vec3 s1 = texture2DProj(tDiffuse, vUvReflect + vec4(inv.x * vUvReflect.w, 0.0, 0.0, 0.0)).rgb;
        vec3 s2 = texture2DProj(tDiffuse, vUvReflect - vec4(inv.x * vUvReflect.w, 0.0, 0.0, 0.0)).rgb;
        vec3 s3 = texture2DProj(tDiffuse, vUvReflect + vec4(0.0, inv.y * vUvReflect.w, 0.0, 0.0)).rgb;
        vec3 s4 = texture2DProj(tDiffuse, vUvReflect - vec4(0.0, inv.y * vUvReflect.w, 0.0, 0.0)).rgb;
        vec3 refl = clamp((s0 * 0.4 + (s1 + s2 + s3 + s4) * 0.15) * color, vec3(0.0), vec3(1.25));
        float alpha = clamp(fresnel * uStrength, 0.02, 0.24);
        gl_FragColor = vec4(refl, alpha);
      }
    `,
  };

  const reflector = new Reflector(geometry, {
    clipBias: 0.004,
    textureWidth: textureSize,
    textureHeight: textureSize,
    color: 0xffffff,
    shader: floorShader,
  });

  const mat = reflector.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  reflector.userData.skipGTAO = true;
  reflector.userData.skipReflector = true;
  reflector.userData.skipLakeReflector = true;
  reflector.userData.isFloorReflector = true;

  const origBeforeRender = reflector.onBeforeRender;
  let frameCounter = phaseOffset;
  let hasRendered = false;
  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (isRenderingReflector || scene.overrideMaterial) return;
    if (!hasRendered || frameCounter % updateInterval === 0) {
      hasRendered = true;
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (o.visible && o.userData?.skipReflector) {
          o.visible = false;
          hidden.push(o);
        }
      });
      isRenderingReflector = true;
      try {
        origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
      } finally {
        isRenderingReflector = false;
      }
      for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
    }
    frameCounter++;
  };

  return {
    mesh: reflector,
    update: () => {},
    forceNextRender: () => {
      hasRendered = false;
    },
    dispose: () => {
      geometry.dispose();
      reflector.dispose();
    },
  };
}

export interface LakeOptions {
  outdoor: OutdoorUniforms;
  heightTexture: THREE.Texture;
}

/**
 * Mountain lake: a wind-sea normal map at three scales, planar reflections that
 * already contain the haze, and colour from the true water depth.
 */
export function createAlpineLakeSurface({ outdoor, heightTexture }: LakeOptions): AnimatedWaterSurface {
  // Unrotated plane: Reflector derives its mirror plane from local +Z.
  const geo = new THREE.PlaneGeometry(620, 434, 1, 1);
  const waves = textures.get('/landscape/waves.webp', { flipY: false, priority: 1, fill: [128, 128, 128] });
  const reflector = new Reflector(geo, {
    clipBias: 0.02,
    textureWidth: 1024,
    textureHeight: 1024,
    multisample: 4,
    shader: {
      name: 'AlpineLake',
      uniforms: { color: { value: new THREE.Color() }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() } },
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
        uniform float uMirrorMix;
        varying vec4 vUvReflect;
        varying vec3 vWp;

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

          vec2 s = slope( xz / 23.0 + uTime * vec2( 0.011, 0.007 ) ) * 0.050;
          s += slope( mat2( 0.80, 0.60, -0.60, 0.80 ) * xz / 8.3 - uTime * vec2( 0.021, -0.013 ) ) * 0.050;
          s += slope( mat2( 0.35, -0.94, 0.94, 0.35 ) * xz / 2.7 + uTime * vec2( 0.034, 0.041 ) ) * 0.055 * ( 1.0 - smoothstep( 20.0, 120.0, dist ) );
          s *= wind;
          vec3 n = normalize( vec3( -s.x, 1.0, -s.y ) );

          // Waves steeper than the view ray are hidden; this widens the grazing mirror
          float nv = max( dot( n, V ), 0.0 );
          float rough = ( length( s ) + 0.03 * wind ) * mix( 1.0, 0.25, smoothstep( 60.0, 200.0, dist ) );
          float F = 0.02 + 0.98 * pow( 1.0 - nv, 5.0 ) / ( 1.0 + 9.0 * rough );

          vec3 R = reflect( -V, n ); R.y = abs( R.y );
          vec3 sky = skyColor( normalize( R + vec3( 0.0, 0.02, 0.0 ) ), 0.0 );
          vec3 hills = aerial( skyAmbient( vec3( 0.0, 0.3, 0.95 ) ) * vec3( 0.10, 0.13, 0.09 ), vWp + R * 260.0 );
          vec3 refl = mix( hills, sky, smoothstep( 0.12, 0.42, R.y ) );
          if ( uMirrorMix > 0.5 ) {
            vec2 uv = vUvReflect.xy / vUvReflect.w;
            vec2 px = vec2( s.x * 0.55, s.y * 1.1 ) * mix( 1.4, 0.30, smoothstep( 5.0, 160.0, dist ) );
            px.y *= mix( 1.0, 0.12, smoothstep( 90.0, 190.0, dist ) );
            // Near the far bank a wide smear would pull sky over the dark shoreline
            float smear = ( 0.010 + 0.022 * smoothstep( 0.0, 90.0, dist ) * ( 1.0 - 0.9 * smoothstep( 90.0, 190.0, dist ) ) ) * wind;
            vec3 m = vec3( 0.0 );
            for ( int i = 0; i < 4; i ++ ) {
              vec2 q = uv + px + vec2( 0.0, ( float( i ) - 1.5 ) * smear );
              m += texture2D( tDiffuse, clamp( q, 0.003, 0.997 ) ).rgb;
            }
            refl = m * 0.25;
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
  Object.assign(mat.uniforms, outdoor, { tWaves: { value: waves }, tHeight: { value: heightTexture }, tPebbles: { value: textures.get('pebbles_albedo', { srgb: true }) }, uMirrorMix: { value: 1 } });

  const mirror = reflector.onBeforeRender;
  let frame = 0;
  let stale = true;
  let enabled = true;
  let active = true;
  let interval = 1;
  const sync = () => { mat.uniforms.uMirrorMix.value = enabled && active ? 1 : 0; };
  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (isRenderingReflector || scene.overrideMaterial || !enabled || !active) return;
    if (stale || frame % interval === 0) {
      stale = false;
      const hidden: THREE.Object3D[] = [];
      scene.traverseVisible((o) => { if (o.userData.skipLakeReflector) hidden.push(o); });
      for (const o of hidden) o.visible = false;
      isRenderingReflector = true;
      try {
        mirror.call(this, renderer, scene, camera, geometry, material, group);
      } finally {
        isRenderingReflector = false;
        for (const o of hidden) o.visible = true;
      }
    }
    frame++;
  };

  return {
    mesh: reflector,
    update: () => {},
    forceNextRender: () => { stale = true; },
    setMirrorConfig: (on, every, size) => {
      enabled = on;
      interval = Math.max(1, Math.round(every));
      if (size) reflector.getRenderTarget().setSize(size, size);
      stale = true;
      sync();
    },
    setMirrorActive: (on) => {
      if (active === on) return;
      active = on;
      stale = true;
      sync();
    },
    dispose: () => {
      geo.dispose();
      reflector.dispose();
    },
  };
}
