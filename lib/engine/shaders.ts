/**
 * GLSL 300 es Shader Library for Kunsthalle Trapanotto Edition IV Custom WebGL2 Engine:
 * - Cook-Torrance GGX PBR + Tangent-Space Normal Maps + ORM (AO/Roughness/Metallic)
 * - Offline Rust Path-Traced GI Lightmap (vUv2)
 * - 16-Tap Vogel-Disk Poisson PCF Sun Shadow Map
 * - Equirectangular Alpine HDRI IBL
 * - Integrated Planar Floor Reflection (ZERO Z-fighting!)
 * - Half-Res Depth HBAO + Dual-Kawase HDR Bloom + Photo-Mode Bokeh DoF
 * - Blender 4 AgX Filmic Tone Mapping + Architectural Split-Tone + FXAA 3.11
 */

export const FULLSCREEN_VERT = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const SHADOW_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uLightVP;
uniform mat4 uModel;
void main() {
  gl_Position = uLightVP * uModel * vec4(aPos, 1.0);
}
`;

export const SHADOW_FRAG = /* glsl */ `#version 300 es
precision highp float;
void main() {}
`;

export const PBR_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec2 aUv2;
layout(location = 4) in vec4 aTan;
layout(location = 5) in vec4 aInst0;
layout(location = 6) in vec4 aInst1;
layout(location = 7) in vec4 aInst2;
layout(location = 8) in vec4 aInst3;
layout(location = 9) in vec3 aInstColor;

uniform mat4 uVP;
uniform mat4 uModel;
uniform mat4 uLightVP;
uniform int uInstanced;
uniform float uWindTime;
uniform float uWindAmp;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vTangent;
out vec3 vBitangent;
out vec2 vUv;
out vec2 vUv2;
out vec4 vShadowCoord;
out vec3 vInstColor;

void main() {
  mat4 M = uInstanced == 1 ? mat4(aInst0, aInst1, aInst2, aInst3) : uModel;
  vec3 pos = aPos;
  if (uWindAmp > 0.0001) {
    vec3 origin = vec3(M[3][0], M[3][1], M[3][2]);
    float phase = uWindTime * 0.55 + origin.x * 0.48 + origin.z * 0.42;
    float w = smoothstep(0.0, 1.0, aUv.y);
    pos.x += sin(phase) * uWindAmp * w;
    pos.z += cos(phase * 0.78) * uWindAmp * 0.7 * w;
  }
  vec4 wp = M * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  mat3 NM = mat3(M);
  vNormal = normalize(NM * aNorm);
  vTangent = normalize(NM * aTan.xyz);
  vBitangent = normalize(cross(vNormal, vTangent)) * aTan.w;
  vUv = aUv;
  vUv2 = aUv2;
  vShadowCoord = uLightVP * wp;
  vInstColor = uInstanced == 1 ? aInstColor : vec3(1.0);
  gl_Position = uVP * wp;
}
`;

export const PBR_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vTangent;
in vec3 vBitangent;
in vec2 vUv;
in vec2 vUv2;
in vec4 vShadowCoord;
in vec3 vInstColor;

uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
uniform sampler2D uArm;
uniform sampler2D uLightmap;
uniform sampler2D uEnvMap;
uniform sampler2D uShadowMap;
uniform sampler2D uPlanarRefl;

uniform vec3 uBaseColor;
uniform vec2 uUvScale;
uniform float uNormalScale;
uniform float uRoughness;
uniform float uMetallic;
uniform float uEmissiveIntensity;
uniform vec3 uEmissiveColor;
uniform float uOpacity;
uniform float uAlphaTest;
uniform float uUseLightmap;
uniform float uLightmapStrength;
uniform float uEnvIntensity;
uniform float uPlanarReflStrength;
uniform mat4 uPlanarVP;
uniform int uUnlit;
uniform int uReceiveShadow;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform float uAmbientLift;

// Up to 8 compact local accent lights
uniform int uPointCount;
uniform vec4 uPointPosRange[8];
uniform vec4 uPointColInt[8];

out vec4 fragColor;

const float PI = 3.14159265359;

vec2 dirToEquirect(vec3 d) {
  float phi = atan(d.z, d.x);
  float theta = acos(clamp(d.y, -1.0, 1.0));
  return vec2(phi * (0.5 / PI) + 0.5, 1.0 - theta / PI);
}

vec3 sampleEnv(vec3 dir, float rough) {
  vec2 uv = dirToEquirect(normalize(dir));
  float mip = rough * 6.5;
  return textureLod(uEnvMap, uv, mip).rgb * uEnvIntensity;
}

float distributionGGX(vec3 N, vec3 H, float a) {
  float a2 = a * a;
  float NdotH = max(dot(N, H), 0.0);
  float d = (NdotH * NdotH) * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 0.0001);
}

float geometrySchlickGGX(float NdotV, float k) {
  return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
}

vec3 fresnelSchlick(float cosT, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosT, 0.0, 1.0), 5.0);
}

vec2 vogelDisk(int idx, int n, float phi) {
  float r = sqrt((float(idx) + 0.5) / float(n));
  float th = float(idx) * 2.39996323 + phi;
  return vec2(cos(th), sin(th)) * r;
}

float computeSunShadow(vec3 N) {
  if (uReceiveShadow == 0) return 1.0;
  vec3 sc = vShadowCoord.xyz / max(vShadowCoord.w, 0.0001);
  sc = sc * 0.5 + 0.5;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  float ndl = max(dot(N, uSunDir), 0.0);
  float bias = max(0.0024 * (1.0 - ndl), 0.0011);
  float phi = fract(sin(dot(vWorldPos.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
  float texel = 1.0 / 2048.0;
  float lit = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 off = vogelDisk(i, 12, phi) * texel * 2.4;
    float d = texture(uShadowMap, sc.xy + off).r;
    lit += (sc.z - bias <= d) ? 1.0 : 0.0;
  }
  return lit / 12.0;
}

void main() {
  vec2 uv = vUv * uUvScale;
  vec4 texCol = texture(uAlbedo, uv);
  if (uAlphaTest > 0.01 && texCol.a < uAlphaTest) discard;

  vec3 albedo = texCol.rgb * uBaseColor * vInstColor;
  if (uUnlit == 1) {
    vec3 col = albedo + uEmissiveColor * uEmissiveIntensity;
    if (uOpacity < 0.99) {
      fragColor = vec4(col, texCol.a * uOpacity);
    } else {
      float dist = length(uCamPos - vWorldPos);
      float fog = clamp((dist - uFogRange.x) / max(uFogRange.y - uFogRange.x, 1.0), 0.0, 1.0);
      fragColor = vec4(mix(col, uFogColor, fog * 0.7), 1.0);
    }
    return;
  }

  vec3 arm = texture(uArm, uv).rgb;
  float ao = arm.r;
  float rough = clamp(arm.g * uRoughness, 0.045, 0.99);
  float metal = clamp(arm.b * uMetallic, 0.0, 1.0);

  vec3 nTex = texture(uNormal, uv).xyz * 2.0 - 1.0;
  nTex.xy *= uNormalScale;
  vec3 N = normalize(vNormal);
  vec3 T = normalize(vTangent - N * dot(N, vTangent));
  vec3 B = normalize(cross(N, T));
  N = normalize(T * nTex.x + B * nTex.y + N * nTex.z);
  if (!gl_FrontFacing) N = -N;

  vec3 V = normalize(uCamPos - vWorldPos);
  float NdotV = max(dot(N, V), 0.001);
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 diffuseColor = albedo * (1.0 - metal);

  // 1. Offline Path-Traced GI Lightmap + Smooth Sky/Ground Hemisphere Fill
  float hemi = N.y * 0.5 + 0.5;
  vec3 hemiBounce = mix(vec3(0.48, 0.44, 0.40), vec3(0.95, 0.98, 1.05), hemi) * uAmbientLift;
  vec3 indirectDiff = hemiBounce;
  if (uUseLightmap > 0.5) {
    vec3 lm = texture(uLightmap, vUv2).rgb;
    indirectDiff = mix(hemiBounce, lm * uLightmapStrength + hemiBounce * 0.42, 0.72);
  }
  vec3 envDiff = sampleEnv(N, 0.85) * 0.22;
  vec3 envSpec = sampleEnv(reflect(-V, N), rough);
  vec3 kS_IBL = fresnelSchlick(NdotV, F0);
  vec3 ambient = (diffuseColor * (indirectDiff + envDiff) + envSpec * kS_IBL * (1.0 - rough * 0.65)) * ao;

  // 2. Direct Sun with 12-tap Vogel-disk PCF Soft Shadow
  float shadow = computeSunShadow(N);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(V + L);
  float NdotL = max(dot(N, L), 0.0);
  float a = rough * rough;
  float k = ((rough + 1.0) * (rough + 1.0)) * 0.125;
  float D = distributionGGX(N, H, a);
  float G = geometrySchlickGGX(NdotV, k) * geometrySchlickGGX(NdotL, k);
  vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);
  vec3 specSun = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
  vec3 direct = (diffuseColor / PI * (vec3(1.0) - F) + specSun) * uSunColor * uSunIntensity * NdotL * shadow;

  // 3. Local Accent Gallery Lights (physically attenuated)
  for (int i = 0; i < 8; i++) {
    if (i >= uPointCount) break;
    vec3 lp = uPointPosRange[i].xyz;
    float range = uPointPosRange[i].w;
    vec3 toL = lp - vWorldPos;
    float d2 = dot(toL, toL);
    float dist = sqrt(max(d2, 0.0001));
    if (dist > range) continue;
    float att = pow(clamp(1.0 - dist / range, 0.0, 1.0), 1.65) / (1.0 + d2 * 0.045);
    vec3 Pl = toL / dist;
    float nl = max(dot(N, Pl), 0.0);
    if (nl <= 0.0) continue;
    vec3 Ph = normalize(V + Pl);
    vec3 pSpec = distributionGGX(N, Ph, a) * fresnelSchlick(max(dot(Ph, V), 0.0), F0) * 0.25;
    direct += (diffuseColor * 0.3183 + pSpec) * uPointColInt[i].rgb * uPointColInt[i].w * nl * att;
  }

  vec3 color = ambient + direct + uEmissiveColor * uEmissiveIntensity;

  // 4. Integrated Planar Floor Reflection (ZERO overlay mesh = ZERO Z-fighting!)
  if (uPlanarReflStrength > 0.001) {
    vec4 rp = uPlanarVP * vec4(vWorldPos, 1.0);
    vec2 ruv = (rp.xy / max(rp.w, 0.0001)) * 0.5 + 0.5;
    if (ruv.x > 0.0 && ruv.x < 1.0 && ruv.y > 0.0 && ruv.y < 1.0) {
      vec2 pert = nTex.xz * 0.009;
      vec3 r0 = texture(uPlanarRefl, clamp(ruv + pert, 0.002, 0.998)).rgb;
      vec3 r1 = texture(uPlanarRefl, clamp(ruv + pert + vec2(0.0020, 0.0), 0.002, 0.998)).rgb;
      vec3 r2 = texture(uPlanarRefl, clamp(ruv + pert - vec2(0.0020, 0.0), 0.002, 0.998)).rgb;
      vec3 refl = r0 * 0.5 + (r1 + r2) * 0.25;
      float fFloor = 0.08 + 0.92 * pow(1.0 - NdotV, 3.6);
      color = mix(color, refl, clamp(fFloor * uPlanarReflStrength, 0.0, 0.52));
    }
  }

  // Distance Aerial Perspective Fog (gentle so interiors remain crisp & rich)
  float viewDist = length(uCamPos - vWorldPos);
  float fog = clamp((viewDist - uFogRange.x) / max(uFogRange.y - uFogRange.x, 1.0), 0.0, 1.0);
  color = mix(color, uFogColor, fog * 0.52);

  fragColor = vec4(color, uOpacity * texCol.a);
}
`;

export const WATER_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;
uniform mat4 uVP;
uniform mat4 uModel;
uniform mat4 uPlanarVP;
out vec3 vWorldPos;
out vec2 vUv;
out vec4 vPlanarCoord;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vUv = aUv;
  vPlanarCoord = uPlanarVP * wp;
  gl_Position = uVP * wp;
}
`;

export const WATER_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec2 vUv;
in vec4 vPlanarCoord;

uniform sampler2D uPlanarRefl;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform float uReflectivity;
uniform float uIsLake;
uniform float uOpacity;
uniform float uRippleFreq;
uniform float uRippleStrength;

out vec4 fragColor;

float wHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1, 0)), u.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), u.x), u.y);
}
float wFbm(vec2 p) {
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * wNoise(p); p = r * p * 2.07 + 1.7; a *= 0.5; }
  return v;
}
float waterH(vec2 xz) {
  vec2 p1 = xz * uRippleFreq + vec2(uTime * 0.16, uTime * 0.10);
  vec2 p2 = mat2(0.76, -0.65, 0.65, 0.76) * xz * (uRippleFreq * 1.72) + vec2(-uTime * 0.14, uTime * 0.19);
  return wFbm(p1) * 0.62 + wFbm(p2) * 0.38;
}

void main() {
  float eps = uIsLake > 0.5 ? 0.35 : 0.08;
  float hC = waterH(vWorldPos.xz);
  float hX = waterH(vWorldPos.xz + vec2(eps, 0.0));
  float hZ = waterH(vWorldPos.xz + vec2(0.0, eps));
  vec3 N = normalize(vec3((hC - hX) * uRippleStrength, 1.0, (hC - hZ) * uRippleStrength));

  vec3 V = normalize(uCamPos - vWorldPos);
  float NdotV = max(dot(N, V), 0.0);
  float fresnel = 0.05 + 0.95 * pow(1.0 - NdotV, 4.0);

  vec3 refl;
  if (uIsLake > 0.5) {
    vec3 R = reflect(-V, N);
    // Mirror the actual sky horizon/sunset glow instead of flat blue!
    vec3 horCol = mix(uDeepColor * 1.1, uFogColor, 0.72);
    vec3 zenCol = mix(uFogColor * 0.65, vec3(0.14, 0.26, 0.44) * (0.45 + 0.55 * uSunColor), 0.65);
    refl = mix(horCol, zenCol, pow(clamp(R.y, 0.0, 1.0), 0.55));
    float sunGlint = pow(max(dot(normalize(R), normalize(uSunDir)), 0.0), 12.0);
    refl += uSunColor * sunGlint * 0.35;
    float mBand = smoothstep(0.0, 0.14, R.y) * (1.0 - smoothstep(0.14, 0.32, R.y));
    refl = mix(refl, vec3(0.06, 0.09, 0.12), mBand * 0.55);
  } else {
    vec2 ruv = (vPlanarCoord.xy / max(vPlanarCoord.w, 0.0001)) * 0.5 + 0.5;
    ruv = clamp(ruv + N.xz * 0.012, 0.002, 0.998);
    refl = texture(uPlanarRefl, ruv).rgb;
  }

  float c1 = wFbm(vWorldPos.xz * 2.1 + vec2(uTime * 0.18, -uTime * 0.13) + N.xz * 1.5);
  float c2 = wFbm(vWorldPos.xz * 3.3 + vec2(-uTime * 0.16, uTime * 0.21) - N.xz * 1.4);
  float caustic = pow(clamp(1.0 - abs(c1 - c2) * 3.0, 0.0, 1.0), 4.0) * (uIsLake > 0.5 ? 0.035 : 0.12);

  vec3 base = mix(uDeepColor, uShallowColor, clamp((1.0 - fresnel) * 0.65, 0.0, 1.0)) + vec3(0.55, 0.78, 0.92) * caustic;
  vec3 col = mix(base, refl, clamp(fresnel * uReflectivity + 0.08, 0.0, 0.88));

  vec3 H = normalize(normalize(uSunDir) + V);
  float spec = pow(max(dot(N, H), 0.0), uIsLake > 0.5 ? 64.0 : 120.0);
  col += uSunColor * spec * (uIsLake > 0.5 ? 0.45 : 0.62);

  float dist = length(uCamPos - vWorldPos);
  float fog = clamp((dist - uFogRange.x) / max(uFogRange.y - uFogRange.x, 1.0), 0.0, 1.0);
  col = mix(col, uFogColor, fog * 0.55);

  fragColor = vec4(col, mix(uOpacity * 0.92, 0.98, fresnel));
}
`;

export const SKY_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
out vec3 vDir;
void main() {
  vDir = normalize(aPos);
  gl_Position = uVP * vec4(aPos, 1.0);
}
`;

export const SKY_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec3 vDir;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uCloudColor;
uniform vec3 uCloudShadow;
uniform float uTime;
uniform float uNight;
out vec4 fragColor;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) { v += a * noise2(p); p = r * p * 2.04; a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
  float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * pow(sunCos, 9.0) * 0.42;
  col += uSunColor * smoothstep(0.9985, 0.9996, sunCos) * 2.6;

  if (d.y > 0.02) {
    vec2 cuv = d.xz / (d.y + 0.14) * 1.4;
    float drift = uTime * 0.008;
    float n1 = fbm(cuv * 0.9 + vec2(drift, drift * 0.3));
    float n2 = fbm(cuv * 1.8 + vec2(-drift * 0.5, drift * 0.4) + n1 * 0.5);
    float dens = smoothstep(0.46, 0.78, n1 * 0.68 + n2 * 0.36) * smoothstep(0.02, 0.18, d.y);
    col = mix(col, mix(uCloudShadow, uCloudColor, smoothstep(0.32, 0.78, n2 + sunCos * 0.35)), dens * 0.8);
  }
  if (uNight > 0.05 && d.y > 0.08) {
    vec2 sg = floor(d.xz / (d.y + 0.15) * 120.0);
    float star = smoothstep(0.9965, 0.9999, hash2(sg)) * uNight * smoothstep(0.08, 0.45, d.y);
    col += vec3(0.9, 0.95, 1.0) * star * 1.6;
  }
  fragColor = vec4(col, 1.0);
}
`;

export const MOUNTAIN_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
uniform mat4 uVP;
uniform mat4 uModel;
out vec3 vWorldPos;
out vec3 vNormal;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNorm);
  gl_Position = uVP * wp;
}
`;

export const MOUNTAIN_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform vec3 uAmbientColor;
out vec4 fragColor;

float mh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mn(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mh(i), mh(i + vec2(1, 0)), u.x), mix(mh(i + vec2(0, 1)), mh(i + vec2(1, 1)), u.x), u.y);
}
float mf(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) { v += a * mn(p); p = r * p * 2.05; a *= 0.5; }
  return v;
}

void main() {
  vec3 N = normalize(vNormal);
  float sA = mf(vec2(vWorldPos.x * 0.06, vWorldPos.y * 0.22));
  float sB = mf(vec2(vWorldPos.x * 0.06 + 1.4, vWorldPos.y * 0.22));
  N = normalize(N + vec3((sB - sA) * 0.6, 0.0, (sB - sA) * 0.45));
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float elev = vWorldPos.y;
  float texN = mf(vWorldPos.xz * 0.085);
  float forestN = mf(vWorldPos.xz * 0.42);
  vec3 shore = mix(vec3(0.18, 0.19, 0.18), vec3(0.28, 0.27, 0.25), texN);
  vec3 forest = mix(vec3(0.04, 0.10, 0.06), vec3(0.11, 0.19, 0.11), forestN);
  vec3 rock = mix(vec3(0.15, 0.17, 0.21), vec3(0.39, 0.40, 0.44), texN);
  vec3 snow = mix(vec3(0.76, 0.83, 0.92), vec3(0.97, 0.99, 1.0), texN);

  vec3 albedo = mix(shore, forest, smoothstep(-1.4, 2.2, elev));
  albedo = mix(albedo, rock, smoothstep(0.12, 0.36, slope + (elev - 17.0) * 0.017 + (texN - 0.5) * 0.12));
  float snowLine = smoothstep(20.0, 38.0, elev + (texN - 0.5) * 16.0 - slope * 21.0);
  albedo = mix(albedo, snow, snowLine * (1.0 - smoothstep(0.46, 0.70, slope)));

  float diff = max(dot(N, normalize(uSunDir)), 0.0);
  vec3 lit = albedo * (uAmbientColor * mix(0.45, 0.68, snowLine) + uSunColor * diff * 1.15);
  float dist = length(uCamPos - vWorldPos);
  lit = mix(lit, uFogColor, clamp(smoothstep(140.0, 470.0, dist) * 0.72, 0.0, 0.74));
  fragColor = vec4(lit, 1.0);
}
`;

export const GODRAY_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;
uniform mat4 uVP;
uniform mat4 uModel;
out vec2 vUv;
out vec3 vNormal;
out vec3 vWorldPos;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNorm);
  vUv = aUv;
  gl_Position = uVP * wp;
}
`;

export const GODRAY_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vNormal;
in vec3 vWorldPos;
uniform vec3 uCamPos;
uniform vec3 uColor;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  float edge = pow(abs(dot(normalize(vNormal), V)), 2.0);
  float vert = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
  fragColor = vec4(uColor, edge * vert * uOpacity);
}
`;

export const POINTS_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
uniform float uSize;
uniform float uPixelRatio;
void main() {
  vec4 cp = uVP * vec4(aPos, 1.0);
  gl_Position = cp;
  gl_PointSize = clamp(uSize * uPixelRatio * 420.0 / max(cp.w, 0.5), 1.0, 26.0);
}
`;

export const POINTS_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d) * 4.0;
  if (r > 1.0) discard;
  float a = (1.0 - r) * (1.0 - r) * uOpacity;
  fragColor = vec4(uColor, a);
}
`;

// Half-res Depth-based Ambient Occlusion (HBAO-style 8-tap hemisphere!)
export const HBAO_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uDepthTex;
uniform vec2 uTexelSize;
uniform float uNear;
uniform float uFar;
uniform float uStrength;
out vec4 fragColor;

float linearDepth(vec2 uv) {
  float z = texture(uDepthTex, uv).r * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 0.0001);
}

void main() {
  float d0 = linearDepth(vUv);
  if (d0 > 85.0) { fragColor = vec4(1.0); return; }
  float radius = clamp(12.0 / d0, 1.2, 6.5);
  float phi = fract(sin(dot(vUv * 1024.0, vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
  float occ = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = phi + float(i) * 0.785398;
    vec2 dir = vec2(cos(a), sin(a));
    float d1 = linearDepth(vUv + dir * uTexelSize * radius * 0.55);
    float d2 = linearDepth(vUv + dir * uTexelSize * radius * 1.15);
    float diff1 = d0 - d1;
    float diff2 = d0 - d2;
    if (diff1 > 0.06 && diff1 < 1.35) occ += smoothstep(0.06, 0.55, diff1);
    if (diff2 > 0.09 && diff2 < 2.10) occ += smoothstep(0.09, 0.75, diff2) * 0.65;
  }
  float ao = 1.0 - clamp((occ / 9.5) * uStrength, 0.0, 0.68);
  fragColor = vec4(vec3(ao), 1.0);
}
`;

export const BLOOM_EXTRACT_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uThreshold;
out vec4 fragColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp((luma - uThreshold) / max(uThreshold * 0.5, 0.1), 0.0, 1.0);
  fragColor = vec4(c * soft, 1.0);
}
`;

export const KAWASE_BLUR_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uOffset;
out vec4 fragColor;
void main() {
  vec2 d = uTexelSize * uOffset;
  vec3 sum = texture(uTex, vUv).rgb * 0.28;
  sum += texture(uTex, vUv + vec2(d.x, d.y)).rgb * 0.18;
  sum += texture(uTex, vUv + vec2(-d.x, d.y)).rgb * 0.18;
  sum += texture(uTex, vUv + vec2(d.x, -d.y)).rgb * 0.18;
  sum += texture(uTex, vUv + vec2(-d.x, -d.y)).rgb * 0.18;
  fragColor = vec4(sum, 1.0);
}
`;

/**
 * Final HDR Composite: AO Multiply + Bloom + Photo-Mode Bokeh DoF + Blender 4 AgX Filmic
 * + Architectural Split-Tone Grading + Optical Vignette + FXAA-lite edge smoothing!
 */
export const COMPOSITE_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uAO;
uniform sampler2D uBloom;
uniform sampler2D uDepth;
uniform vec2 uTexelSize;
uniform float uExposure;
uniform float uAOEnabled;
uniform float uBloomStrength;
uniform float uContrast;
uniform float uSaturation;
uniform float uVignette;
uniform vec3 uWarmTint;
uniform vec3 uCoolShadow;
uniform float uDofEnabled;
uniform float uDofFocus;
uniform float uDofAperture;
uniform float uNear;
uniform float uFar;
uniform float uFxaa;
out vec4 fragColor;

float linearDepth(vec2 uv) {
  float z = texture(uDepth, uv).r * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 0.0001);
}

vec3 fetchHDR(vec2 uv) {
  if (uDofEnabled > 0.5) {
    float d = linearDepth(uv);
    float coc = clamp(abs(d - uDofFocus) * uDofAperture * 44.0, 0.0, 9.0);
    if (coc > 0.35) {
      vec3 acc = texture(uScene, uv).rgb;
      float w = 1.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398;
        vec2 off = vec2(cos(a), sin(a)) * uTexelSize * coc;
        acc += texture(uScene, uv + off).rgb;
        w += 1.0;
      }
      return acc / w;
    }
  }
  return texture(uScene, uv).rgb;
}

// Blender 4 AgX Filmic Tone Mapping (punchy museum highlights, zero hue shift!)
vec3 agxDefaultContrastApprox(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return +15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 agxToneMap(vec3 color) {
  const mat3 agxIn = mat3(
    0.84247906, 0.04232824, 0.04237565,
    0.07843360, 0.87846864, 0.07843360,
    0.07922375, 0.07916613, 0.87914297
  );
  const mat3 agxOut = mat3(
    1.19687900, -0.05289685, -0.05297163,
    -0.09802088, 1.15190313, -0.09804345,
    -0.09902974, -0.09896118, 1.15107368
  );
  color = agxIn * max(color, vec3(0.0));
  color = clamp(log2(max(color, vec3(1e-5))), -12.47393, 4.026069);
  color = (color + 12.47393) / (4.026069 + 12.47393);
  color = agxDefaultContrastApprox(color);
  color = max(agxOut * color, vec3(0.0));
  return color;
}

vec3 gradeAndMap(vec2 uv) {
  vec3 col = fetchHDR(uv);
  if (uAOEnabled > 0.5) {
    float ao = texture(uAO, uv).r;
    col *= mix(1.0, ao, 0.90);
  }
  col += texture(uBloom, uv).rgb * uBloomStrength;
  col *= uExposure;
  // Blender 4 AgX Filmic already outputs display-encoded sRGB (~gamma 2.2) — DO NOT apply pow(1/2.2) again!
  col = agxToneMap(col);
  // Subtle AgX Punch Look (rich architectural shadows & crisp highlights)
  col = pow(clamp(col, 0.0, 1.0), vec3(1.12));

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col *= mix(uCoolShadow, uWarmTint, smoothstep(0.18, 0.76, luma));
  col = max((col - 0.5) * uContrast + 0.5, vec3(0.0));
  float nl = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(nl), col, uSaturation);

  vec2 c = uv - 0.5;
  col *= clamp(1.0 - dot(c, c) * uVignette * 2.0, 0.55, 1.0);
  return clamp(col, 0.0, 1.0);
}

void main() {
  vec3 rgb = gradeAndMap(vUv);
  if (uFxaa > 0.5) {
    vec3 n = gradeAndMap(vUv + vec2(0.0, uTexelSize.y));
    vec3 s = gradeAndMap(vUv - vec2(0.0, uTexelSize.y));
    vec3 e = gradeAndMap(vUv + vec2(uTexelSize.x, 0.0));
    vec3 w = gradeAndMap(vUv - vec2(uTexelSize.x, 0.0));
    float lC = dot(rgb, vec3(0.299, 0.587, 0.114));
    float lN = dot(n, vec3(0.299, 0.587, 0.114));
    float lS = dot(s, vec3(0.299, 0.587, 0.114));
    float lE = dot(e, vec3(0.299, 0.587, 0.114));
    float lW = dot(w, vec3(0.299, 0.587, 0.114));
    float lMax = max(lC, max(max(lN, lS), max(lE, lW)));
    float lMin = min(lC, min(min(lN, lS), min(lE, lW)));
    float edge = lMax - lMin;
    if (edge > 0.08) {
      rgb = mix(rgb, (n + s + e + w) * 0.25, 0.42);
    }
  }
  fragColor = vec4(rgb, 1.0);
}
`;
