import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Global recursion guard: prevents an active planar Reflector pass (e.g. Alpine Lake)
// from triggering another Reflector (e.g. Rotunda pool) and corrupting its tDiffuse/textureMatrix.
let isRenderingReflector = false;

export interface AnimatedWaterSurface {
  mesh: THREE.Object3D;
  update: (time: number, sunDir?: THREE.Vector3, sunColor?: THREE.Color, skyColor?: THREE.Color) => void;
  forceNextRender?: () => void;
  setMirrorConfig?: (enabled: boolean, interval: number) => void;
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

/**
 * Real-time planar-reflective Swiss Alpine Lake using Three.js Reflector
 * with 4-scale animated glacial ripples, wind-gust mirror lanes, Beer-Lambert depth
 * absorption with shallow cobbles, organic shoreline & pier-piling foam, and
 * seamless procedural fallback when far indoors or on mobile.
 */
export function createAlpineLakeSurface(width = 720, depth = 340): AnimatedWaterSurface {
  // Keep PlaneGeometry unrotated in XY so Reflector's internal +Z reflection plane aligns with +Y after mesh.rotation.x = -PI/2!
  const geo = new THREE.PlaneGeometry(width, depth, 1, 1);

  const lakeShader = {
    name: 'AlpineLakePlanarReflector',
    uniforms: {
      color: { value: new THREE.Color('#0c2436') },
      tDiffuse: { value: null },
      textureMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.32, 0.42, -0.85).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d4') },
      uSkyZenith: { value: new THREE.Color('#4a7eb5') },
      uSkyHorizon: { value: new THREE.Color('#dce8f2') },
      uFogColor: { value: new THREE.Color('#cfdce8') },
      uDeepColor: { value: new THREE.Color('#081b2c') },
      uMirrorMix: { value: 1.0 },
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
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor;
      uniform vec3 uDeepColor;
      uniform float uMirrorMix;
      varying vec4 vUvReflect;
      varying vec3 vWorldPos;

      ${WATER_NOISE_GLSL}

      void main() {
        float dist = length(cameraPosition - vWorldPos);
        float nearFade = 1.0 - smoothstep(16.0, 145.0, dist);
        float e = clamp(0.16 + dist * 0.0022, 0.16, 1.1);

        // Slow-drifting wind-gust lanes alternating glassy mirror channels with crisp breezy chop
        float windGust = mix(0.30, 1.48, smoothstep(0.28, 0.74, wNoise(vWorldPos.xz * 0.019 + vec2(uTime * 0.032, -uTime * 0.021))));

        // 4-scale non-harmonic wave field (~22 wNoise calls total -> fast D3D11 compile + crisp glints!)
        vec2 p1 = vWorldPos.xz * 0.055 + vec2(uTime * 0.08, uTime * 0.05);
        float s0 = wNoise(p1);
        float sX = wNoise(p1 + vec2(e * 0.055, 0.0));
        float sZ = wNoise(p1 + vec2(0.0, e * 0.055));

        vec2 p2 = mat2(0.72, -0.69, 0.69, 0.72) * vWorldPos.xz * 0.17 + vec2(-uTime * 0.11, uTime * 0.085);
        float c0 = wNoise(p2);
        float cX = wNoise(p2 + vec2(e * 0.17, 0.0));
        float cZ = wNoise(p2 + vec2(0.0, e * 0.17));

        vec2 p3 = mat2(0.32, 0.95, -0.95, 0.32) * vWorldPos.xz * 0.58 + vec2(uTime * 0.18, -uTime * 0.14);
        float r0 = wNoise(p3);
        float rX = wNoise(p3 + vec2(e * 0.30, 0.0));
        float rZ = wNoise(p3 + vec2(0.0, e * 0.30));

        // Fine foreground micro-shimmer attenuated cleanly over distance (zero moiré shimmer!)
        float micro = 0.0;
        float microX = 0.0;
        float microZ = 0.0;
        if (nearFade > 0.01) {
          vec2 p4 = mat2(0.86, -0.51, 0.51, 0.86) * vWorldPos.xz * 1.65 + vec2(-uTime * 0.24, uTime * 0.19);
          micro = wNoise(p4);
          microX = wNoise(p4 + vec2(0.11, 0.0));
          microZ = wNoise(p4 + vec2(0.0, 0.11));
        }

        float nx = (s0 - sX) * 0.62 + (c0 - cX) * 0.44 * windGust + (r0 - rX) * 0.36 * windGust + (micro - microX) * 0.28 * nearFade * windGust;
        float nz = (s0 - sZ) * 0.62 + (c0 - cZ) * 0.44 * windGust + (r0 - rZ) * 0.36 * windGust + (micro - microZ) * 0.28 * nearFade * windGust;
        vec3 n = normalize(vec3(nx * 1.35, 1.0, nz * 1.35));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(n, V), 0.0, 1.0);
        // Physical Schlick Fresnel tuned so grazing angles mirror the Alps crystal-clear while steep look reveals turquoise shallows!
        float fresnel = 0.05 + 0.95 * pow(1.0 - NdotV, 3.8);

        // 1) Upgraded procedural alpine fallback (used on Mobile or from far inside Rotunda)
        vec3 R = reflect(-V, n);
        vec3 skyRefl = mix(uSkyHorizon * 0.68, uSkyZenith * 0.88, pow(clamp(R.y, 0.0, 1.0), 0.55));
        float mBand = smoothstep(0.01, 0.14, R.y) * (1.0 - smoothstep(0.14, 0.36, R.y));
        float mCrest = smoothstep(0.18, 0.30, R.y) * (1.0 - smoothstep(0.30, 0.37, R.y));
        float ridgeGlowNoise = smoothstep(0.34, 0.78, wNoise(vec2(vWorldPos.x * 0.045 + R.x * 4.5, vWorldPos.z * 0.012)));
        vec3 mountainReflCol = mix(vec3(0.05, 0.08, 0.13), uSunColor * 0.34, mCrest * ridgeGlowNoise);
        skyRefl = mix(skyRefl, mountainReflCol, mBand * 0.85);
        float bankMask = smoothstep(24.0, 78.0, abs(vWorldPos.x)) * smoothstep(-46.0, -92.0, vWorldPos.z) * (1.0 - smoothstep(0.08, 0.30, R.y));
        skyRefl = mix(skyRefl, vec3(0.025, 0.068, 0.046), bankMask * 0.84);

        // 2) True Real-Time Planar Reflection mirroring real 3D mountains, pines, boulders, pier, bollards, boat & clouds!
        vec4 ruv = vUvReflect;
        vec2 rawUv = ruv.xy / max(0.0001, ruv.w);
        float edgeSafe = smoothstep(0.0, 0.042, min(min(rawUv.x, 1.0 - rawUv.x), min(rawUv.y, 1.0 - rawUv.y)));
        float distReflScale = clamp(ruv.w * 0.055, 0.25, 3.8);
        vec2 pert = n.xz * (0.042 + 0.045 * windGust) * distReflScale * mix(0.6, 1.25, nearFade) * edgeSafe;
        ruv.xy += pert;
        // Clamp UV inside valid screen bounds & feather edges cleanly into skyRefl (zero border-stretch stubs!)
        vec2 projUv = clamp(ruv.xy / max(0.0001, ruv.w), vec2(0.002), vec2(0.998));
        vec3 realRefl = clamp(texture2D(tDiffuse, projUv).rgb, vec3(0.0), vec3(1.65));
        vec3 reflCol = mix(skyRefl * 0.86, realRefl, uMirrorMix * edgeSafe);

        // Beer-Lambert glacial depth absorption + subtle submerged alpine cobbles near pier & shore!
        float distPier = max(0.0, -51.5 - vWorldPos.z);
        float bankDist = max(0.0, 40.0 - abs(vWorldPos.x));
        float shoreDepth = clamp(min(distPier * 0.032, bankDist * 0.026 + 0.14), 0.0, 1.5);
        float depthTrans = exp(-shoreDepth * 2.4);
        float cobbleA = wNoise(vWorldPos.xz * 2.3 + n.xz * 0.45);
        float cobbleB = wNoise(vWorldPos.xz * 5.1 - n.xz * 0.35);
        float cobbles = smoothstep(0.35, 0.82, cobbleA * 0.65 + cobbleB * 0.35);
        vec3 bedCol = mix(vec3(0.08, 0.14, 0.14), vec3(0.22, 0.28, 0.26), cobbles);
        vec3 shallowGlacial = mix(vec3(0.055, 0.19, 0.20), bedCol, 0.42 * nearFade);
        vec3 waterAbsorb = mix(uDeepColor, shallowGlacial, depthTrans);

        // Crisp organic shoreline & pier-piling lacy white foam ribbons!
        float southShore = smoothstep(-58.0, -49.2, vWorldPos.z) * (1.0 - smoothstep(16.0, 22.0, abs(vWorldPos.x)));
        // Constrain sideShore foam with organic noise warp tightly to actual rocky forested headlands (abs(x) in [38..62], z in [-136..-98])
        float shoreWarp = (wNoise(vWorldPos.xz * 0.085) - 0.5) * 9.0;
        float sideX = abs(vWorldPos.x) + shoreWarp;
        float sideZ = vWorldPos.z + shoreWarp * 0.7;
        float sideShore = smoothstep(36.0, 44.0, sideX) * (1.0 - smoothstep(58.0, 68.0, sideX)) * smoothstep(-140.0, -128.0, sideZ) * (1.0 - smoothstep(-104.0, -94.0, sideZ));
        // Subtle ring foam wrapping around the 6 submerged wooden pier pilings (x = ±2.48, z = -52.5, -57.5, -63.2)
        float pileDist = min(
          length(vec2(abs(vWorldPos.x) - 2.48, vWorldPos.z + 52.5)),
          min(
            length(vec2(abs(vWorldPos.x) - 2.48, vWorldPos.z + 57.5)),
            length(vec2(abs(vWorldPos.x) - 2.48, vWorldPos.z + 63.2))
          )
        );
        float pileFoam = (1.0 - smoothstep(0.22, 1.05, pileDist)) * nearFade;
        float shoreProx = clamp(max(max(southShore, sideShore * 0.82), pileFoam * 0.92), 0.0, 1.0);
        float foamWave = wNoise(vWorldPos.xz * 1.45 + vec2(uTime * 0.10, -uTime * 0.06));
        float foamFine = wNoise(vWorldPos.xz * 4.2 - vec2(uTime * 0.16, uTime * 0.09));
        float shoreFoam = smoothstep(0.32, 0.96, shoreProx) * smoothstep(0.42, 0.76, foamWave * 0.62 + foamFine * 0.38) * 0.42;

        // Combine absorption, real-time reflection & lacy foam
        vec3 col = mix(waterAbsorb, reflCol, clamp(fresnel * 0.94 + 0.10, 0.10, 0.94));
        col = mix(col, vec3(0.84, 0.90, 0.94), shoreFoam);

        // Dual-lobe solar glint path: sharp micro-crest sparkles + warm atmospheric sheen
        vec3 H = normalize(uSunDir + V);
        float sharpSpec = pow(max(dot(n, H), 0.0), 160.0) * 0.55 * (0.45 + 0.55 * r0);
        float softSpec = pow(max(dot(n, H), 0.0), 24.0) * 0.16;
        col = clamp(col + uSunColor * (sharpSpec + softSpec), vec3(0.0), vec3(1.9));

        // Smooth aerial perspective horizon fog
        float fogFactor = smoothstep(175.0, 460.0, dist) * 0.68;
        col = mix(col, uFogColor, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  };

  const reflector = new Reflector(geo, {
    clipBias: 0.008,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x809098,
    shader: lakeShader,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.userData.skipGTAO = true;
  reflector.userData.skipReflector = true;
  reflector.userData.skipLakeReflector = true;

  const mat = reflector.material as THREE.ShaderMaterial;
  const origBeforeRender = reflector.onBeforeRender;
  let frameCounter = 0;
  let hasRendered = false;
  let mirrorEnabled = true;
  let mirrorActive = true;
  let curInterval = 2;

  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (isRenderingReflector || scene.overrideMaterial || !mirrorEnabled || !mirrorActive) return;
    if (!hasRendered || frameCounter % curInterval === 0) {
      hasRendered = true;
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (o.visible && o.userData?.skipLakeReflector) {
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
    update: (time, sunDir, sunColor, skyColor) => {
      mat.uniforms.uTime.value = time;
      if (sunDir) mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      if (sunColor) mat.uniforms.uSunColor.value.copy(sunColor);
      if (skyColor) {
        mat.uniforms.uSkyHorizon.value.copy(skyColor);
        mat.uniforms.uFogColor.value.copy(skyColor);
      }
    },
    forceNextRender: () => {
      hasRendered = false;
    },
    setMirrorConfig: (enabled, interval) => {
      mirrorEnabled = enabled;
      curInterval = Math.max(1, Math.round(interval));
      mat.uniforms.uMirrorMix.value = (mirrorEnabled && mirrorActive) ? 1.0 : 0.0;
      if (mirrorEnabled && mirrorActive) hasRendered = false;
    },
    setMirrorActive: (active) => {
      if (mirrorActive !== active) {
        mirrorActive = active;
        mat.uniforms.uMirrorMix.value = (mirrorEnabled && mirrorActive) ? 1.0 : 0.0;
        if (active && mirrorEnabled) hasRendered = false;
      }
    },
    dispose: () => {
      geo.dispose();
      reflector.dispose();
    },
  };
}
