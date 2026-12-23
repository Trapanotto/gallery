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

        // Gently perturb planar reflection UVs by ripple normal & clamp HDR (prevents DoF rainbow spikes!)
        vec4 ruv = vUvReflect;
        float distFade = clamp(ruv.w * 0.09, 0.35, 1.8);
        ruv.xy += n.xz * uRippleStrength * distFade * 4.5;
        vec3 reflCol = clamp(texture2DProj(tDiffuse, ruv).rgb, vec3(0.0), vec3(1.8));

        // Crisp dual-layer interference caustic web (luminosity inspired by Afterlight Bassin des Iris, HDR-clamped!)
        float c1 = wFbm(vWorldPos.xz * 0.95 + vec2(uTime * 0.16, -uTime * 0.12) + n.xz * 1.35);
        float c2 = wFbm(vWorldPos.xz * 1.52 + vec2(-uTime * 0.13, uTime * 0.17) - n.xz * 1.15);
        float causticA = pow(clamp(1.0 - abs(c1 - c2) * 3.2, 0.0, 1.0), 5.0) * (uCaustic * 0.55);
        float c3 = wFbm(vWorldPos.xz * 2.15 + vec2(uTime * 0.09, uTime * 0.14) + n.zx * 0.8);
        float causticB = pow(clamp(1.0 - abs(c2 - c3) * 3.6, 0.0, 1.0), 6.0) * (uCaustic * 0.28);
        float caustic = clamp(causticA + causticB, 0.0, 0.65) * mix(1.0, 0.62, fresnel);

        vec3 baseWater = mix(uDeepColor, uShallowColor, clamp((1.0 - fresnel) * 0.65, 0.0, 1.0));
        baseWater += mix(vec3(0.55, 0.84, 0.96), vec3(0.96, 0.88, 0.72), 0.35) * caustic;

        vec3 col = clamp(mix(baseWater, reflCol, clamp(fresnel * uReflectivity + 0.30, 0.0, 0.97)), vec3(0.0), vec3(2.2));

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

  // Frame throttling + hide high-poly scanned GLBs (`skipReflector`) inside planar mirror passes!
  const origBeforeRender = reflector.onBeforeRender;
  let frameCounter = phaseOffset;
  let hasRendered = false;
  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (scene.overrideMaterial) return;
    if (!hasRendered || frameCounter % updateInterval === 0) {
      hasRendered = true;
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (o.visible && o.userData?.skipReflector) {
          o.visible = false;
          hidden.push(o);
        }
      });
      origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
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
  reflector.userData.isFloorReflector = true;

  const origBeforeRender = reflector.onBeforeRender;
  let frameCounter = phaseOffset;
  let hasRendered = false;
  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (scene.overrideMaterial) return;
    if (!hasRendered || frameCounter % updateInterval === 0) {
      hasRendered = true;
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (o.visible && o.userData?.skipReflector) {
          o.visible = false;
          hidden.push(o);
        }
      });
      origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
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
      uDeepColor: { value: new THREE.Color('#0c2436') },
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
        float hC = lakeSwell(vWorldPos.xz, uTime, 0.055, 0.09);
        float hX = lakeSwell(vWorldPos.xz + vec2(eps, 0.0), uTime, 0.055, 0.09);
        float hZ = lakeSwell(vWorldPos.xz + vec2(0.0, eps), uTime, 0.055, 0.09);
        vec2 crossXz = mat2(0.54, -0.84, 0.84, 0.54) * vWorldPos.xz * 0.14 + vec2(uTime * 0.09, -uTime * 0.07);
        float hCross = wFbm2(crossXz);
        float hCrossX = wFbm2(crossXz + vec2(eps * 0.14, 0.0));
        float hCrossZ = wFbm2(crossXz + vec2(0.0, eps * 0.14));
        vec2 capXz = mat2(0.28, 0.96, -0.96, 0.28) * vWorldPos.xz * 0.42 + vec2(uTime * 0.14, uTime * 0.10);
        float hCap = wNoise(capXz);
        float hCapX = wNoise(capXz + vec2(eps * 0.21, 0.0));
        float hCapZ = wNoise(capXz + vec2(0.0, eps * 0.21));
        // Slow-drifting capillary wind-gust patches alternating glassy mirror lanes with breezy ripples
        float windGust = mix(0.38, 1.35, smoothstep(0.28, 0.76, wFbm2(vWorldPos.xz * 0.018 + vec2(uTime * 0.04, -uTime * 0.025))));
        vec3 n = normalize(vec3(
          ((hC - hX) * 0.58 + (hCross - hCrossX) * 0.30 + (hCap - hCapX) * 0.22 * windGust),
          1.0,
          ((hC - hZ) * 0.58 + (hCross - hCrossZ) * 0.30 + (hCap - hCapZ) * 0.22 * windGust)
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(n, V), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.2);

        vec3 R = reflect(-V, n);
        // Deep crisp alpine mountain, alpenglow ridge & conifer shoreline reflection near banks
        vec3 skyRefl = mix(uSkyHorizon * 0.64, uSkyZenith * 0.84, pow(clamp(R.y, 0.0, 1.0), 0.58));
        float mBand = smoothstep(0.01, 0.12, R.y) * (1.0 - smoothstep(0.12, 0.34, R.y));
        float mCrest = smoothstep(0.16, 0.29, R.y) * (1.0 - smoothstep(0.29, 0.36, R.y));
        float ridgeGlowNoise = smoothstep(0.36, 0.78, wNoise(vec2(vWorldPos.x * 0.045 + R.x * 4.5, vWorldPos.z * 0.012)));
        vec3 mountainReflCol = mix(vec3(0.04, 0.07, 0.11), uSunColor * 0.30, mCrest * ridgeGlowNoise);
        skyRefl = mix(skyRefl, mountainReflCol, mBand * 0.84);
        float bankMask = smoothstep(22.0, 82.0, abs(vWorldPos.x)) * smoothstep(-46.0, -92.0, vWorldPos.z) * (1.0 - smoothstep(0.08, 0.30, R.y));
        float pineBreak = 0.72 + 0.28 * wNoise(vec2(vWorldPos.x * 0.28 + n.x * 3.0, vWorldPos.z * 0.08));
        skyRefl = mix(skyRefl, vec3(0.025, 0.068, 0.048) * pineBreak, bankMask * 0.88);

        // Beer-Lambert glacial depth absorption (emerald-turquoise shallows -> Prussian deep alpine blue)
        float shoreDepth = smoothstep(-50.0, -96.0, vWorldPos.z) * (1.0 - smoothstep(26.0, 76.0, abs(vWorldPos.x)) * 0.72);
        float depthTrans = exp(-shoreDepth * 2.2);
        vec3 shallowGlacial = vec3(0.032, 0.115, 0.125);
        vec3 waterAbsorb = mix(uDeepColor * 0.30, shallowGlacial, depthTrans);
        // Delicate organic lapping shoreline foam along banks and near pier
        float shoreProx = smoothstep(-76.0, -51.0, vWorldPos.z) + smoothstep(38.0, 74.0, abs(vWorldPos.x)) * 0.65;
        float foamWave = wNoise(vWorldPos.xz * 1.15 + vec2(uTime * 0.09, -uTime * 0.05));
        float foamFine = wNoise(vWorldPos.xz * 3.2 - vec2(uTime * 0.14, uTime * 0.07));
        float shoreFoam = smoothstep(0.78, 0.99, shoreProx) * smoothstep(0.46, 0.78, foamWave * 0.68 + foamFine * 0.32) * 0.18;
        vec3 col = mix(waterAbsorb, skyRefl * 0.76, clamp(fresnel * 0.92, 0.12, 0.90)) + vec3(0.76, 0.83, 0.88) * shoreFoam;

        // Rippled dark Alpine conifer shoreline reflections mirroring BOTH forested lake banks (domain-warped FBM, ZERO zebra stripes!)
        float reflX = abs(vWorldPos.x) + n.x * 8.5;
        float treeJag = 0.35 + 0.65 * wNoise(vec2(vWorldPos.z * 0.085, vWorldPos.x * 0.03) + n.xz * 0.6);
        vec2 rw = vWorldPos.xz * vec2(0.14, 0.36) + n.xz * vec2(6.5, 4.2);
        float rWarp = wNoise(rw) * 0.55 + wNoise(rw * 2.3 + vec2(3.7, -2.1)) * 0.30 + wNoise(rw * 4.9 - vec2(1.4, 5.2)) * 0.15;
        float rippleBand = 0.58 + 0.42 * smoothstep(0.22, 0.78, rWarp);
        float pineReflMask = smoothstep(10.0, 34.0, reflX + treeJag * 10.0)
          * smoothstep(-56.0, -76.0, vWorldPos.z)
          * (1.0 - smoothstep(-165.0, -230.0, vWorldPos.z));
        col = mix(col, vec3(0.018, 0.048, 0.036) * rippleBand, pineReflMask * 0.86);

        // Soft broad atmospheric sun sheen (reuses hCap directly — zero redundant waterHeight evaluations!)
        vec3 nGlint = normalize(n + vec3((hCap - 0.5) * 0.28, 0.0, (hC - 0.5) * 0.20));
        vec3 H = normalize(uSunDir + V);
        float glitterMask = smoothstep(0.40, 0.82, wNoise(vWorldPos.xz * 0.22 + vec2(uTime * 0.28, -uTime * 0.22)));
        float specPath = pow(max(dot(nGlint, H), 0.0), 32.0) * 0.16 * (0.45 + 0.55 * glitterMask);
        col += uSunColor * specPath;

        // Smooth aerial perspective fog blending seamlessly into distant mountains
        float fogFactor = smoothstep(165.0, 440.0, dist) * 0.74;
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
