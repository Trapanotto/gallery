import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * Deterministic low-discrepancy Halton sequence in [0, 1).
 * Pure math — safe to run in Node unit tests without a WebGL context.
 */
export function halton(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = Math.max(0, Math.floor(index));
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

/**
 * 8 centered sub-pixel Halton(2, 3) jitter offsets in [-0.5, +0.5] for TAA.
 */
export const HALTON_8: ReadonlyArray<readonly [number, number]> = Array.from({ length: 8 }, (_, idx) => {
  const n = idx + 1;
  return [halton(n, 2) - 0.5, halton(n, 3) - 0.5] as const;
});

export interface PbrMapPair {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

export interface SharedPbrMicroMaps {
  brushedMetal: PbrMapPair;
  honedStone: PbrMapPair;
  wovenFabric: PbrMapPair;
  woodGrain: PbrMapPair;
  dispose: () => void;
}

function hash2(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise2D(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const ux = xf * xf * (3 - 2 * xf);
  const uy = yf * yf * (3 - 2 * yf);
  const wrap = (n: number) => ((n % freq) + freq) % freq;
  const a = hash2(wrap(xi), wrap(yi), seed);
  const b = hash2(wrap(xi + 1), wrap(yi), seed);
  const c = hash2(wrap(xi), wrap(yi + 1), seed);
  const d = hash2(wrap(xi + 1), wrap(yi + 1), seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function buildNormalFromHeight(height: Float32Array, size: number, strength: number, aniso: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function buildRoughnessTex(rough: Float32Array, size: number, aniso: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.min(255, Math.max(8, Math.round(rough[i] * 255)));
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function makeMicroPair(
  size: number,
  aniso: number,
  strength: number,
  gen: (u: number, v: number) => { h: number; r: number },
): PbrMapPair {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const sample = gen(u, v);
      const i = y * size + x;
      height[i] = sample.h;
      rough[i] = sample.r;
    }
  }
  return {
    normalMap: buildNormalFromHeight(height, size, strength, aniso),
    roughnessMap: buildRoughnessTex(rough, size, aniso),
  };
}

/**
 * Generates 4 shared tileable 256×256 procedural micro-PBR Normal + Roughness map pairs
 * used to guarantee consistent physical surface response across every mesh in the museum.
 */
export function createSharedPbrMicroMaps(anisotropy = 8): SharedPbrMicroMaps {
  const sz = 256;
  const aniso = Math.max(1, Math.min(16, Math.round(anisotropy)));

  const brushedMetal = makeMicroPair(sz, aniso, 1.35, (u, v) => {
    const streak = valueNoise2D(u, v, 8, 11) * 0.25 + valueNoise2D(u * 0.25, v, 64, 17) * 0.75;
    const fine = valueNoise2D(u, v, 32, 23);
    return {
      h: streak * 0.8 + fine * 0.2,
      r: 0.72 + (streak - 0.5) * 0.34 + (fine - 0.5) * 0.12,
    };
  });

  const honedStone = makeMicroPair(sz, aniso, 1.75, (u, v) => {
    const n1 = valueNoise2D(u, v, 8, 31);
    const n2 = valueNoise2D(u, v, 24, 37);
    const n3 = valueNoise2D(u, v, 48, 43);
    const pore = n3 < 0.18 ? -0.35 : 0;
    return {
      h: n1 * 0.45 + n2 * 0.35 + n3 * 0.20 + pore,
      r: 0.78 + (n1 - 0.5) * 0.16 + (n3 - 0.5) * 0.14 + (pore < 0 ? 0.16 : 0),
    };
  });

  const wovenFabric = makeMicroPair(sz, aniso, 2.1, (u, v) => {
    const warp = Math.sin(u * Math.PI * 64) * 0.5 + 0.5;
    const weft = Math.sin(v * Math.PI * 64) * 0.5 + 0.5;
    const cell = (Math.floor(u * 32) + Math.floor(v * 32)) % 2 === 0;
    const weave = cell ? warp * 0.75 + weft * 0.25 : weft * 0.75 + warp * 0.25;
    const grain = valueNoise2D(u, v, 16, 53);
    return {
      h: weave * 0.8 + grain * 0.2,
      r: 0.88 + (1 - weave) * 0.10,
    };
  });

  const woodGrain = makeMicroPair(sz, aniso, 1.85, (u, v) => {
    const warp = valueNoise2D(u, v, 4, 61) * 0.14;
    const ring = Math.sin((u + warp) * Math.PI * 24) * 0.5 + 0.5;
    const fiber = valueNoise2D(u * 2, v * 0.25, 32, 71);
    return {
      h: ring * 0.55 + fiber * 0.45,
      r: 0.76 + (1 - ring) * 0.18 + (fiber - 0.5) * 0.12,
    };
  });

  return {
    brushedMetal,
    honedStone,
    wovenFabric,
    woodGrain,
    dispose: () => {
      for (const pair of [brushedMetal, honedStone, wovenFabric, woodGrain]) {
        pair.normalMap.dispose();
        pair.roughnessMap.dispose();
      }
    },
  };
}

const FABRIC_RE = /fabric|leather|wool|linen|towel|cloth|grip|sofa|cushion|felt|banner|flag|book|paper/i;
const WOOD_RE = /wood|oak|ash|larch|walnut|bark|timber|plank|pier|boat|thwart|slat|parquet|louver|frame/i;

/**
 * Idempotently upgrades any MeshStandardMaterial / MeshPhysicalMaterial to consistent AAA PBR:
 * assigns matching procedural normal & roughness maps where missing, preserves all authored maps,
 * enforces HDRI IBL response via calibrated envMapIntensity, and skips emitters & clear glazing.
 */
export function upgradeMaterialToAAA(mat: THREE.Material, maps: SharedPbrMicroMaps): boolean {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return false;
  if (mat.userData?.skipAutoPbr || mat.userData?.__aaaUpgraded) return false;
  // Note: Three.js defaults emissiveIntensity to 1.0 even when emissive is #000000!
  const emissiveLum = (mat.emissive.r * 0.2126 + mat.emissive.g * 0.7152 + mat.emissive.b * 0.0722) * mat.emissiveIntensity;
  if (emissiveLum > 0.22) return false;
  if (mat.transparent && mat.opacity < 0.25) return false;

  const isMetal = mat.metalness >= 0.45;
  const label = `${mat.name || ''}`;
  let pair: PbrMapPair = maps.honedStone;
  let scale = 0.20;
  if (isMetal) {
    pair = maps.brushedMetal;
    scale = 0.18;
  } else if (FABRIC_RE.test(label)) {
    pair = maps.wovenFabric;
    scale = 0.30;
  } else if (WOOD_RE.test(label)) {
    pair = maps.woodGrain;
    scale = 0.26;
  }

  let changed = false;
  if (!mat.normalMap) {
    mat.normalMap = pair.normalMap;
    mat.normalScale.set(scale, scale);
    changed = true;
  }
  if (!mat.roughnessMap) {
    mat.roughnessMap = pair.roughnessMap;
    changed = true;
  }

  const minEnv = isMetal ? 0.85 : 0.35;
  if ((mat.envMapIntensity ?? 1) < minEnv) {
    mat.envMapIntensity = minEnv;
    changed = true;
  }

  mat.userData.__aaaUpgraded = true;
  if (changed) mat.needsUpdate = true;
  return changed;
}

/**
 * Traverses an entire scene subtree and upgrades every PBR material consistently.
 */
export function upgradeSceneMaterialsToAAA(root: THREE.Object3D, maps: SharedPbrMicroMaps): number {
  let count = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (let i = 0; i < mats.length; i++) {
      if (upgradeMaterialToAAA(mats[i], maps)) count++;
    }
  });
  return count;
}

/**
 * Shared Depth-Capturing Scene Pass with Halton(2, 3) sub-pixel projection jitter.
 * Owns its own HalfFloat RenderTarget + read-only DepthTexture so downstream passes
 * (AtmosphereContactPass, TemporalAAVelocityPass) NEVER trigger WebGL2 feedback loops.
 */
export class JitteredScenePass extends Pass {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sceneRT: THREE.WebGLRenderTarget;
  depthTexture: THREE.DepthTexture;
  taaEnabled = true;
  depthPipelineEnabled = true;
  unjitteredViewProj = new THREE.Matrix4();
  invCurrViewProj = new THREE.Matrix4();
  jitterIndex = 0;
  private _width: number;
  private _height: number;
  private _clearColor = new THREE.Color();

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, width: number, height: number) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
    this._width = Math.max(1, Math.round(width));
    this._height = Math.max(1, Math.round(height));

    this.depthTexture = new THREE.DepthTexture(this._width, this._height);
    this.depthTexture.type = THREE.UnsignedIntType;
    this.depthTexture.format = THREE.DepthFormat;
    this.depthTexture.minFilter = THREE.NearestFilter;
    this.depthTexture.magFilter = THREE.NearestFilter;

    this.sceneRT = new THREE.WebGLRenderTarget(this._width, this._height, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: this.depthTexture,
    });
    this.sceneRT.texture.name = 'JitteredScenePass.sceneRT';
    this.sceneRT.texture.minFilter = THREE.LinearFilter;
    this.sceneRT.texture.magFilter = THREE.LinearFilter;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const cam = this.camera;
    cam.updateMatrixWorld();
    this.unjitteredViewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.invCurrViewProj.copy(this.unjitteredViewProj).invert();

    const origE8 = cam.projectionMatrix.elements[8];
    const origE9 = cam.projectionMatrix.elements[9];
    const origAutoClear = renderer.autoClear;
    const origClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this._clearColor);

    try {
      if (this.depthPipelineEnabled && this.taaEnabled) {
        const [jx, jy] = HALTON_8[this.jitterIndex & 7];
        this.jitterIndex = (this.jitterIndex + 1) & 7;
        cam.projectionMatrix.elements[8] = origE8 + ((jx * 2.0) / Math.max(1, this._width)) * 0.85;
        cam.projectionMatrix.elements[9] = origE9 + ((jy * 2.0) / Math.max(1, this._height)) * 0.85;
      }

      renderer.autoClear = true;
      renderer.setRenderTarget(this.depthPipelineEnabled ? this.sceneRT : readBuffer);
      renderer.clear(true, true, false);
      renderer.render(this.scene, cam);
    } finally {
      cam.projectionMatrix.elements[8] = origE8;
      cam.projectionMatrix.elements[9] = origE9;
      renderer.autoClear = origAutoClear;
      renderer.setClearColor(this._clearColor, origClearAlpha);
    }
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (w === this._width && h === this._height) return;
    this._width = w;
    this._height = h;
    this.sceneRT.setSize(w, h);
  }

  override dispose(): void {
    this.depthTexture.dispose();
    this.sceneRT.dispose();
  }
}

const AtmosphereContactShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uInvProj: { value: new THREE.Matrix4() },
    uProj: { value: new THREE.Matrix4() },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 900.0 },
    uSunDirWorld: { value: new THREE.Vector3(0.58, 0.42, -0.70).normalize() },
    uSunDirView: { value: new THREE.Vector3(0.0, 0.6, -0.8).normalize() },
    uFrame: { value: 0 },
    uContactStrength: { value: 0.32 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform mat4 uInvProj;
    uniform mat4 uProj;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform vec3 uSunDirView;
    uniform float uContactStrength;
    uniform float uFrame;
    uniform vec2 uResolution;
    varying vec2 vUv;

    float linearizeDepth(float d) {
      float z = d * 2.0 - 1.0;
      return (2.0 * uCameraNear * uCameraFar) / max(0.0001, (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear)));
    }

    vec3 reconstructViewPos(vec2 uv, float rawDepth) {
      vec4 clip = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
      vec4 vp = uInvProj * clip;
      return vp.xyz / max(0.00001, vp.w);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;
      float rawDepth = texture2D(tDepth, vUv).r;
      if (rawDepth >= 0.9998) {
        gl_FragColor = base;
        return;
      }

      float linDepth = linearizeDepth(rawDepth);
      vec3 vPos = reconstructViewPos(vUv, rawDepth);
      vec3 faceN = normalize(cross(dFdx(vPos), dFdy(vPos)));
      // Ceilings, soffits and walls turned from the sun would only find themselves
      float facing = smoothstep(0.10, 0.34, dot(faceN, normalize(uSunDirView)));

      float occ = 0.0;
      // 1. Screen-Space Ray-Marched Contact Shadows (crisp grounding under benches, plinths, frames & props!)
      if (uContactStrength > 0.001 && linDepth < 26.0 && facing > 0.0) {
        vec3 rayDir = normalize(uSunDirView);
        float stepLen = 0.065;
        // Micro-offset along view ray breaks self-shadow acne on grazing stone floors
        // (a different start per pixel keeps six steps from drawing six combs; it moves with every
        // frame, so that the temporal pass averages it away instead of keeping it as a dotted weave)
        float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrame, vec2(0.06711056, 0.00583715))));
        vec3 samplePos = vPos + rayDir * (0.035 + (dither - 0.5) * stepLen);
        for (int i = 0; i < 6; i++) {
          samplePos += rayDir * stepLen;
          vec4 proj = uProj * vec4(samplePos, 1.0);
          vec2 sUv = (proj.xy / max(0.0001, proj.w)) * 0.5 + 0.5;
          if (sUv.x < 0.002 || sUv.x > 0.998 || sUv.y < 0.002 || sUv.y > 0.998) break;
          float sceneLin = linearizeDepth(texture2D(tDepth, sUv).r);
          float rayLin = -samplePos.z;
          float diff = rayLin - sceneLin;
          if (diff > 0.014 && diff < 0.22) {
            occ = max(occ, 1.0 - float(i) / 6.0);
          }
        }
      }
      // Share it within each block of 2 x 2 pixels
      vec2 side = 0.5 - mod(floor(gl_FragCoord.xy), 2.0);
      occ += dFdx(occ) * side.x;
      occ = clamp(occ + dFdy(occ) * side.y, 0.0, 1.0);
      if (occ > 0.0) {
        float distFade = (1.0 - smoothstep(18.0, 26.0, linDepth)) * smoothstep(0.9, 2.4, linDepth);
        float edgeFade = smoothstep(0.0, 0.06, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
        col *= 1.0 - occ * uContactStrength * distFade * edgeFade * facing;
      }

      gl_FragColor = vec4(col, base.a);
    }
  `,
};

/**
 * Screen-space contact shadows. Aerial haze is part of the outdoor materials
 * (outdoor-shading.ts), so it never fogs interiors and shows in reflections.
 * Reads JitteredScenePass's HDR color + read-only DepthTexture and writes to composer writeBuffer.
 */
export class AtmosphereContactPass extends Pass {
  scenePass: JitteredScenePass;
  camera: THREE.PerspectiveCamera;
  material: THREE.ShaderMaterial;
  uniforms: Record<string, THREE.IUniform>;
  private _fsQuad: FullScreenQuad;
  private _invProj = new THREE.Matrix4();
  private _sunDirView = new THREE.Vector3();
  private _normalMat3 = new THREE.Matrix3();

  constructor(scenePass: JitteredScenePass, camera: THREE.PerspectiveCamera) {
    super();
    this.scenePass = scenePass;
    this.camera = camera;
    this.needsSwap = true;
    this.uniforms = THREE.UniformsUtils.clone(AtmosphereContactShader.uniforms);
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: AtmosphereContactShader.vertexShader,
      fragmentShader: AtmosphereContactShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this._fsQuad = new FullScreenQuad(this.material);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    _readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const cam = this.camera;
    this._invProj.copy(cam.projectionMatrix).invert();
    this._normalMat3.setFromMatrix4(cam.matrixWorldInverse);
    this._sunDirView.copy(this.uniforms.uSunDirWorld.value as THREE.Vector3).applyMatrix3(this._normalMat3).normalize();

    this.uniforms.tDiffuse.value = this.scenePass.sceneRT.texture;
    this.uniforms.tDepth.value = this.scenePass.depthTexture;
    (this.uniforms.uInvProj.value as THREE.Matrix4).copy(this._invProj);
    (this.uniforms.uProj.value as THREE.Matrix4).copy(cam.projectionMatrix);
    this.uniforms.uFrame.value = this.scenePass.jitterIndex;
    this.uniforms.uCameraNear.value = cam.near;
    this.uniforms.uCameraFar.value = cam.far;
    (this.uniforms.uSunDirView.value as THREE.Vector3).copy(this._sunDirView);

    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this._fsQuad.render(renderer);
  }

  override setSize(width: number, height: number): void {
    (this.uniforms.uResolution.value as THREE.Vector2).set(Math.max(1, width), Math.max(1, height));
  }

  override dispose(): void {
    this.material.dispose();
    this._fsQuad.dispose();
  }
}

const TAAResolveShader = {
  uniforms: {
    tDiffuse: { value: null },
    tHistory: { value: null },
    tDepth: { value: null },
    uInvCurrViewProj: { value: new THREE.Matrix4() },
    uPrevViewProj: { value: new THREE.Matrix4() },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uResetHistory: { value: 1.0 },
    uCarried: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tHistory;
    uniform sampler2D tDepth;
    uniform mat4 uInvCurrViewProj;
    uniform mat4 uPrevViewProj;
    uniform vec2 uTexelSize;
    uniform float uResetHistory;
    uniform float uCarried; // what is nearer than this travels with the camera
    varying vec2 vUv;

    vec3 toYCoCg(vec3 c) {
      return vec3(
         0.25 * c.r + 0.50 * c.g + 0.25 * c.b,
         0.50 * c.r              - 0.50 * c.b,
        -0.25 * c.r + 0.50 * c.g - 0.25 * c.b
      );
    }
    vec3 fromYCoCg(vec3 y) {
      return vec3(
        y.x + y.y - y.z,
        y.x       + y.z,
        y.x - y.y - y.z
      );
    }
    vec3 karisCompress(vec3 c) {
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      return c / (1.0 + luma);
    }
    vec3 karisUncompress(vec3 c) {
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      return c / max(0.02, 1.0 - luma);
    }

    void main() {
      vec4 currSample = texture2D(tDiffuse, vUv);
      vec3 curr = clamp(currSample.rgb, vec3(0.0), vec3(8.0));
      if (uResetHistory > 0.5) {
        gl_FragColor = vec4(curr, currSample.a);
        return;
      }

      float rawDepth = texture2D(tDepth, vUv).r;
      vec4 clip = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
      vec4 wp = uInvCurrViewProj * clip;
      vec3 worldPos = wp.xyz / max(0.00001, wp.w);
      vec4 prevClip = uPrevViewProj * vec4(worldPos, 1.0);
      vec2 prevUv = 1.0 / max(0.00001, wp.w) < uCarried ? vUv : (prevClip.xy / max(0.00001, prevClip.w)) * 0.5 + 0.5;

      if (prevUv.x < 0.001 || prevUv.x > 0.999 || prevUv.y < 0.001 || prevUv.y > 0.999) {
        gl_FragColor = vec4(curr, currSample.a);
        return;
      }

      // 3x3 Karis-compressed YCoCg variance neighborhood clamp eliminates TAA ghosting
      vec3 m1 = vec3(0.0);
      vec3 m2 = vec3(0.0);
      for (int oy = -1; oy <= 1; oy++) {
        for (int ox = -1; ox <= 1; ox++) {
          vec2 suv = clamp(vUv + vec2(float(ox), float(oy)) * uTexelSize, vec2(0.001), vec2(0.999));
          vec3 s = toYCoCg(karisCompress(clamp(texture2D(tDiffuse, suv).rgb, vec3(0.0), vec3(8.0))));
          m1 += s;
          m2 += s * s;
        }
      }
      m1 /= 9.0;
      vec3 sigma = sqrt(max(vec3(0.0), (m2 / 9.0) - m1 * m1));
      float gamma = 1.25;
      vec3 cMin = m1 - gamma * sigma;
      vec3 cMax = m1 + gamma * sigma;

      vec3 hist = toYCoCg(karisCompress(clamp(texture2D(tHistory, prevUv).rgb, vec3(0.0), vec3(8.0))));
      hist = clamp(hist, cMin, cMax);
      vec3 currY = toYCoCg(karisCompress(curr));

      float velLen = length(vUv - prevUv);
      float motionWeight = clamp(velLen * 95.0, 0.0, 1.0);
      float alpha = mix(0.11, 0.28, motionWeight);
      vec3 resolved = karisUncompress(max(vec3(0.0), fromYCoCg(mix(hist, currY, alpha))));

      gl_FragColor = vec4(clamp(resolved, vec3(0.0), vec3(8.0)), currSample.a);
    }
  `,
};

const VelocityMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uInvCurrViewProj: { value: new THREE.Matrix4() },
    uPrevViewProj: { value: new THREE.Matrix4() },
    uMotionBlurStrength: { value: 0.46 },
    uResetHistory: { value: 1.0 },
    uCarried: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform mat4 uInvCurrViewProj;
    uniform mat4 uPrevViewProj;
    uniform float uMotionBlurStrength;
    uniform float uResetHistory;
    uniform float uCarried; // what is nearer than this travels with the camera
    varying vec2 vUv;

    void main() {
      vec4 center = texture2D(tDiffuse, vUv);
      if (uMotionBlurStrength <= 0.001 || uResetHistory > 0.5) {
        gl_FragColor = center;
        return;
      }

      float rawDepth = texture2D(tDepth, vUv).r;
      vec4 clip = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
      vec4 wp = uInvCurrViewProj * clip;
      vec3 worldPos = wp.xyz / max(0.00001, wp.w);
      vec4 prevClip = uPrevViewProj * vec4(worldPos, 1.0);
      vec2 prevUv = 1.0 / max(0.00001, wp.w) < uCarried ? vUv : (prevClip.xy / max(0.00001, prevClip.w)) * 0.5 + 0.5;
      vec2 vel = vUv - prevUv;
      float vLen = length(vel);
      if (vLen < 0.0012) {
        gl_FragColor = center;
        return;
      }

      float clampedLen = min(vLen, 0.016);
      vec2 stepUv = (vel / vLen) * clampedLen * uMotionBlurStrength;

      // 7-tap center-weighted directional velocity blur (clamped safely inside viewport)
      vec3 acc = center.rgb * 0.28;
      acc += texture2D(tDiffuse, clamp(vUv - stepUv * 0.33, vec2(0.001), vec2(0.999))).rgb * 0.16;
      acc += texture2D(tDiffuse, clamp(vUv + stepUv * 0.33, vec2(0.001), vec2(0.999))).rgb * 0.16;
      acc += texture2D(tDiffuse, clamp(vUv - stepUv * 0.66, vec2(0.001), vec2(0.999))).rgb * 0.12;
      acc += texture2D(tDiffuse, clamp(vUv + stepUv * 0.66, vec2(0.001), vec2(0.999))).rgb * 0.12;
      acc += texture2D(tDiffuse, clamp(vUv - stepUv,        vec2(0.001), vec2(0.999))).rgb * 0.08;
      acc += texture2D(tDiffuse, clamp(vUv + stepUv,        vec2(0.001), vec2(0.999))).rgb * 0.08;
      gl_FragColor = vec4(acc, center.a);
    }
  `,
};

/**
 * Combined Temporal Anti-Aliasing (YCoCg Karis variance clamping) + Velocity-Based Motion Blur.
 * Uses two dedicated persistent HalfFloat history buffers (never shared with composer ping-pong RTs).
 */
export class TemporalAAVelocityPass extends Pass {
  scenePass: JitteredScenePass;
  camera: THREE.PerspectiveCamera;
  taaEnabled = true;
  motionBlurStrength = 0.46;
  private _historyA: THREE.WebGLRenderTarget;
  private _historyB: THREE.WebGLRenderTarget;
  /** Depth up to which everything moves along with the camera (the boat one sits in). */
  carriedDepth = 0;
  private _taaMat: THREE.ShaderMaterial;
  private _mbMat: THREE.ShaderMaterial;
  private _taaQuad: FullScreenQuad;
  private _mbQuad: FullScreenQuad;
  private _prevViewProj = new THREE.Matrix4();
  private _prevCamPos = new THREE.Vector3();
  private _prevCamQuat = new THREE.Quaternion();
  private _prevFov = 58;
  private _forceReset = true;
  private _width: number;
  private _height: number;

  constructor(scenePass: JitteredScenePass, camera: THREE.PerspectiveCamera, width: number, height: number) {
    super();
    this.scenePass = scenePass;
    this.camera = camera;
    this.needsSwap = true;
    this._width = Math.max(1, Math.round(width));
    this._height = Math.max(1, Math.round(height));

    const opts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    };
    this._historyA = new THREE.WebGLRenderTarget(this._width, this._height, opts);
    this._historyB = new THREE.WebGLRenderTarget(this._width, this._height, opts);
    this._historyA.texture.name = 'TAA.historyA';
    this._historyB.texture.name = 'TAA.historyB';

    this._taaMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(TAAResolveShader.uniforms),
      vertexShader: TAAResolveShader.vertexShader,
      fragmentShader: TAAResolveShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this._mbMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(VelocityMotionBlurShader.uniforms),
      vertexShader: VelocityMotionBlurShader.vertexShader,
      fragmentShader: VelocityMotionBlurShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this._taaQuad = new FullScreenQuad(this._taaMat);
    this._mbQuad = new FullScreenQuad(this._mbMat);
  }

  resetHistory(): void {
    this._forceReset = true;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const cam = this.camera;
    const posDelta = cam.position.distanceTo(this._prevCamPos);
    const dotQ = Math.min(1, Math.abs(cam.quaternion.dot(this._prevCamQuat)));
    const rotDelta = 2 * Math.acos(dotQ);
    const fovDelta = Math.abs(cam.fov - this._prevFov);
    const isCut = this._forceReset || posDelta > 1.0 || rotDelta > 0.25 || fovDelta > 0.1;

    // Stage 1: TAA Resolve -> _historyB
    this._taaMat.uniforms.tDiffuse.value = readBuffer.texture;
    this._taaMat.uniforms.tHistory.value = this._historyA.texture;
    this._taaMat.uniforms.tDepth.value = this.scenePass.depthTexture;
    (this._taaMat.uniforms.uInvCurrViewProj.value as THREE.Matrix4).copy(this.scenePass.invCurrViewProj);
    (this._taaMat.uniforms.uPrevViewProj.value as THREE.Matrix4).copy(this._prevViewProj);
    (this._taaMat.uniforms.uTexelSize.value as THREE.Vector2).set(1 / Math.max(1, this._width), 1 / Math.max(1, this._height));
    this._taaMat.uniforms.uResetHistory.value = isCut || !this.taaEnabled ? 1.0 : 0.0;

    renderer.setRenderTarget(this._historyB);
    this._taaQuad.render(renderer);

    // Stage 2: Velocity-Based Motion Blur -> writeBuffer (pass-through when stationary or cut!)
    this._mbMat.uniforms.tDiffuse.value = this._historyB.texture;
    this._mbMat.uniforms.tDepth.value = this.scenePass.depthTexture;
    (this._mbMat.uniforms.uInvCurrViewProj.value as THREE.Matrix4).copy(this.scenePass.invCurrViewProj);
    (this._mbMat.uniforms.uPrevViewProj.value as THREE.Matrix4).copy(this._prevViewProj);
    this._mbMat.uniforms.uMotionBlurStrength.value = isCut ? 0.0 : this.motionBlurStrength;
    this._mbMat.uniforms.uResetHistory.value = isCut ? 1.0 : 0.0;
    this._taaMat.uniforms.uCarried.value = this._mbMat.uniforms.uCarried.value = this.carriedDepth;

    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this._mbQuad.render(renderer);

    // Swap history buffers & store unjittered frame state
    const tmp = this._historyA;
    this._historyA = this._historyB;
    this._historyB = tmp;
    this._prevViewProj.copy(this.scenePass.unjitteredViewProj);
    this._prevCamPos.copy(cam.position);
    this._prevCamQuat.copy(cam.quaternion);
    this._prevFov = cam.fov;
    this._forceReset = false;
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (w === this._width && h === this._height) return;
    this._width = w;
    this._height = h;
    this._historyA.setSize(w, h);
    this._historyB.setSize(w, h);
    this._forceReset = true;
  }

  override dispose(): void {
    this._historyA.dispose();
    this._historyB.dispose();
    this._taaMat.dispose();
    this._mbMat.dispose();
    this._taaQuad.dispose();
    this._mbQuad.dispose();
  }
}
