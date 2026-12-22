import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export interface AnimatedWaterSurface {
  mesh: THREE.Object3D;
  update: (time: number, sunDir?: THREE.Vector3, sunColor?: THREE.Color, skyColor?: THREE.Color) => void;
  forceNextRender?: () => void;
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

        // Gently perturb planar reflection UVs by ripple normal
        vec4 ruv = vUvReflect;
        float distFade = clamp(ruv.w * 0.09, 0.35, 1.8);
        ruv.xy += n.xz * uRippleStrength * distFade * 4.5;
        vec3 reflCol = texture2DProj(tDiffuse, ruv).rgb;

        // Soft organic underwater caustic shimmer (never hard pale contour lines!)
        float c1 = wFbm(vWorldPos.xz * 2.2 + vec2(uTime * 0.22, -uTime * 0.16) + n.xz * 2.1);
        float c2 = wFbm(vWorldPos.xz * 3.4 + vec2(-uTime * 0.18, uTime * 0.24) - n.xz * 1.9);
        float caustic = pow(clamp(1.0 - abs(c1 - c2) * 3.1, 0.0, 1.0), 4.2) * (uCaustic * 0.48);

        vec3 baseWater = mix(uDeepColor, uShallowColor, clamp((1.0 - fresnel) * 0.65, 0.0, 1.0));
        baseWater += vec3(0.75, 0.88, 0.96) * caustic;

        vec3 col = mix(baseWater, reflCol, clamp(fresnel * uReflectivity + 0.16, 0.0, 0.96));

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

  // Frame throttling: re-render reflection every `updateInterval` frames with staggered phase
  const origBeforeRender = reflector.onBeforeRender;
  let frameCounter = phaseOffset;
  let hasRendered = false;
  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (!hasRendered || frameCounter % updateInterval === 0) {
      hasRendered = true;
      origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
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
        vec3 refl = (s0 * 0.4 + (s1 + s2 + s3 + s4) * 0.15) * color;
        float alpha = clamp(fresnel * uStrength, 0.02, 0.34);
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
  reflector.userData.isFloorReflector = true;

  const origBeforeRender = reflector.onBeforeRender;
  let frameCounter = phaseOffset;
  let hasRendered = false;
  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (!hasRendered || frameCounter % updateInterval === 0) {
      hasRendered = true;
      origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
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
 * Distant Swiss Alpine Lake surface shader with realistic sky/mountain Fresnel reflection,
 * wind-driven swell ripples, sun glint path, and smooth aerial-perspective horizon fog.
 */
export function createAlpineLakeSurface(width = 640, depth = 340): AnimatedWaterSurface {
  const geo = new THREE.PlaneGeometry(width, depth, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.32, 0.42, -0.85).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d4') },
      uSkyZenith: { value: new THREE.Color('#4a7eb5') },
      uSkyHorizon: { value: new THREE.Color('#dce8f2') },
      uFogColor: { value: new THREE.Color('#cfdce8') },
      uDeepColor: { value: new THREE.Color('#133344') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor;
      uniform vec3 uDeepColor;
      varying vec3 vWorldPos;

      ${WATER_NOISE_GLSL}

      void main() {
        float dist = length(cameraPosition - vWorldPos);
        float eps = clamp(0.18 + dist * 0.002, 0.18, 1.2);
        float hC = waterHeight(vWorldPos.xz, uTime, 0.095, 0.14);
        float hX = waterHeight(vWorldPos.xz + vec2(eps, 0.0), uTime, 0.095, 0.14);
        float hZ = waterHeight(vWorldPos.xz + vec2(0.0, eps), uTime, 0.095, 0.14);
        vec3 n = normalize(vec3((hC - hX) * 2.2, 1.0, (hC - hZ) * 2.2));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(n, V), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.2);

        vec3 R = reflect(-V, n);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(clamp(R.y, 0.0, 1.0), 0.55));
        // Hint of distant alpine mountain reflection near far shore
        float mBand = smoothstep(0.02, 0.14, R.y) * (1.0 - smoothstep(0.14, 0.30, R.y));
        skyRefl = mix(skyRefl, mix(uDeepColor, vec3(0.45, 0.53, 0.62), 0.6), mBand * 0.55);

        vec3 col = mix(uDeepColor * 1.15, skyRefl, clamp(fresnel * 0.95, 0.08, 0.95));

        // Soft broad atmospheric sun sheen (zero harsh floating white pinprick orbs on water!)
        float hFine = waterHeight(vWorldPos.xz, uTime * 1.15, 0.32, 0.18);
        vec3 nGlint = normalize(n + vec3((hFine - 0.5) * 0.28, 0.0, (hC - 0.5) * 0.20));
        vec3 H = normalize(uSunDir + V);
        float glitterMask = smoothstep(0.40, 0.82, wNoise(vWorldPos.xz * 0.22 + vec2(uTime * 0.28, -uTime * 0.22)));
        float specPath = pow(max(dot(nGlint, H), 0.0), 32.0) * 0.16 * (0.45 + 0.55 * glitterMask);
        col += uSunColor * specPath;

        // Smooth aerial perspective fog blending seamlessly into distant mountains
        float fogFactor = smoothstep(130.0, 380.0, dist);
        col = mix(col, uFogColor, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);

  return {
    mesh,
    update: (time, sunDir, sunColor, skyColor) => {
      mat.uniforms.uTime.value = time;
      if (sunDir) mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      if (sunColor) mat.uniforms.uSunColor.value.copy(sunColor);
      if (skyColor) {
        mat.uniforms.uSkyHorizon.value.copy(skyColor);
        mat.uniforms.uFogColor.value.copy(skyColor);
      }
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
