import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { textures } from './texture-stream.ts';
import { loadCompactHDR } from './compact-hdr.ts';
import { syncFastLights, releaseFastLights, freeLamps } from './fast-lights.ts';
import { renderMirrors, setMirrorBudget } from './mirrors.ts';
import { isBelow } from './depot-spec.ts';
import { isOutsideBuilding } from './navigation.ts';
import { toLocal } from './pavilion-spec.ts';
import { artWhite } from './artworks.ts';
import { refreshRoomPictures, renderRoomPictures, setFurnitureLive, setRoomPictureCompact } from './room-picture.ts';
import { updateSceneMatrices } from './still-matrices.ts';
import { tidyMaterials } from './tidy-materials.ts';
import { trimSmallThings } from './small-things.ts';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { assetUrl } from '../assets.ts';
import type { LightingMood, QualityPreset, WeatherMode } from './architecture-spec.ts';
import { renderRatio } from './frame-budget.ts';
import { TIER_PROFILES } from './device-profile.ts';
import {
  createSharedPbrMicroMaps,
  upgradeMaterialToAAA,
  upgradeSceneMaterialsToAAA,
  JitteredScenePass,
  AtmosphereContactPass,
  TemporalAAVelocityPass,
} from './aaa-pipeline.ts';
import { registerPHMaterialUpgrader, setPHMaxAnisotropy } from './ph-models.ts';
import type { BuiltArchitecture } from './builder.ts';
import type { EnvironmentSystem } from './environment.ts';

export interface PhotoParams {
  dofEnabled: boolean;
  focus: number;
  aperture: number; // 0..0.004
  exposure: number; // 0.5..1.4
  fov: number; // 32..75
}

export interface AAAPipelineStats {
  hdriReady: boolean;
  taaEnabled: boolean;
  smaaEnabled: boolean;
  contactShadowStrength: number;
  atmosphericDepthEnabled: boolean;
  motionBlurStrength: number;
  upgradedMaterials: number;
}

export interface LightingSystem {
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  gtaoPass: GTAOPass;
  bokehPass: BokehPass;
  gradePass: ShaderPass;
  sunLight: THREE.DirectionalLight;
  setMood: (mood: LightingMood) => { sunDir: THREE.Vector3; sunColor: THREE.Color };
  setWeather: (mode: WeatherMode) => void;
  setQuality: (preset: QualityPreset) => void;
  setPhotoParams: (params: Partial<PhotoParams>) => void;
  toggleAccentLights: (zone: 'rotunda' | 'helvetia' | 'oneiric') => boolean;
  refreshShadows: () => void;
  refreshGtaoCache: () => void;
  resetTemporalHistory: () => void;
  setCarriedDepth: (metres: number) => void;
  getAAAPipelineStats: () => AAAPipelineStats;
  resize: (w: number, h: number) => void;
  /** Lowers the internal resolution (0.7–1) when a device cannot keep up. */
  setResolutionScale: (scale: number) => void;
  render: () => void;
  /** Builds every scene shader off the main thread; resolves once all are linked. */
  precompile: (onProgress?: (fraction: number) => void) => Promise<void>;
  /** Draws the surroundings of a place once, very small: graphics drivers finish shaders and uploads only at the first draw. */
  warm: (from: THREE.Vector3, views?: number) => void;
  /** Same for a late model, plus its texture uploads, before it is added to the scene. */
  prepareModel: (root: THREE.Object3D) => Promise<void>;
  dispose: () => void;
}

/**
 * Custom Filmic Color Grading, Split-Tone, Subtle Optical Vignette & Whisper Chromatic Nuance pass.
 */
const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.06 },
    uVignette: { value: 0.17 },
    uCA: { value: 0.0004 },
    uWarmTint: { value: new THREE.Vector3(1.02, 1.00, 0.96) },
    uCoolShadow: { value: new THREE.Vector3(0.97, 0.99, 1.03) },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uSharpness: { value: 0.58 },
    tBloom: { value: null as THREE.Texture | null },
    uBloom: { value: 0 },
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
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uCA;
    uniform vec3 uWarmTint;
    uniform vec3 uCoolShadow;
    uniform vec2 uResolution;
    uniform float uSharpness;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // Whisper-fine optical chromatic nuance at far corners only (clamped to kill edge hairlines!)
      vec2 offset = centered * r2 * uCA * 4.0;
      float cr = texture2D(tDiffuse, clamp(vUv + offset, vec2(0.002), vec2(0.998))).r;
      vec4 base = texture2D(tDiffuse, vUv);
      float cb = texture2D(tDiffuse, clamp(vUv - offset, vec2(0.002), vec2(0.998))).b;
      vec3 col = uCA > 0.00001 ? vec3(cr, base.g, cb) : base.rgb;

      // AMD FidelityFX Contrast-Adaptive Sharpening (CAS) cross filter for razor-crisp stone, grout & mullions!
      if (uSharpness > 0.001) {
        vec2 texel = 1.0 / max(uResolution, vec2(1.0));
        vec3 nCol = texture2D(tDiffuse, clamp(vUv + vec2(0.0, texel.y), vec2(0.001), vec2(0.999))).rgb;
        vec3 sCol = texture2D(tDiffuse, clamp(vUv - vec2(0.0, texel.y), vec2(0.001), vec2(0.999))).rgb;
        vec3 eCol = texture2D(tDiffuse, clamp(vUv + vec2(texel.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
        vec3 wCol = texture2D(tDiffuse, clamp(vUv - vec2(texel.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
        vec3 mn = min(col, min(min(nCol, sCol), min(eCol, wCol)));
        vec3 mx = max(col, max(max(nCol, sCol), max(eCol, wCol)));
        vec3 amp = clamp(min(mn, vec3(2.0) - mx) / max(mx, vec3(0.0001)), vec3(0.0), vec3(1.0));
        amp = sqrt(amp);
        float peak = mix(-0.125, -0.20, clamp(uSharpness, 0.0, 1.0));
        vec3 wt = amp * peak * uSharpness;
        vec3 rcpW = 1.0 / max(vec3(1.0) + 4.0 * wt, vec3(0.0001));
        col = clamp((col + (nCol + sCol + eCol + wCol) * wt) * rcpW, mn, mx);
      }

      // Subtle split toning (cool architectural shadows, warm sunlit highlights)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= mix(uCoolShadow, uWarmTint, smoothstep(0.18, 0.78, luma));

      // Gentle photographic contrast & saturation (preserves oil-paint accuracy)
      col = 0.18 * pow(max(col, vec3(0.0)) / 0.18, vec3(uContrast));
      float newLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(newLuma), col, uSaturation);

      // Soft optical edge vignette drawing the eye toward the framed sightline
      float vig = 1.0 - r2 * uVignette * 2.1;
      col *= clamp(vig, 0.55, 1.0);

      // Whisper-fine triangular film-grain dithering (kills 8-bit tonal banding in dark vaulted corners!)
      vec2 gSeed = gl_FragCoord.xy;
      float h1 = fract(sin(dot(gSeed, vec2(12.9898, 78.233))) * 43758.5453);
      float h2 = fract(sin(dot(gSeed + 19.19, vec2(39.346, 11.135))) * 24634.6345);
      col += (h1 + h2 - 1.0) * 0.0045;

      gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.0)), base.a);
    }
  `,
};

/**
 * The same grading for phones, with edge smoothing, tone mapping and output in the one pass. A phone's
 * graphics chip works in tiles and pays for every full-size pass with memory traffic, so one replaces five.
 */
const PhoneFinishShader = {
  uniforms: CinematicGradeShader.uniforms,
  vertexShader: CinematicGradeShader.vertexShader,
  fragmentShader: CinematicGradeShader.fragmentShader
    .replace('void main() {', /* glsl */`uniform sampler2D tBloom;
    uniform float uBloom;
    float bright( vec3 c ) { float l = dot( c, vec3( 0.299, 0.587, 0.114 ) ); return sqrt( l / ( 1.0 + l ) ); }
    vec3 smoothed( vec3 mid ) {
      vec2 t = 1.0 / uResolution;
      vec3 a = texture2D( tDiffuse, vUv + vec2( - t.x, - t.y ) ).rgb, b = texture2D( tDiffuse, vUv + vec2( t.x, - t.y ) ).rgb;
      vec3 c = texture2D( tDiffuse, vUv + vec2( - t.x, t.y ) ).rgb, d = texture2D( tDiffuse, vUv + t ).rgb;
      float la = bright( a ), lb = bright( b ), lc = bright( c ), ld = bright( d ), lm = bright( mid );
      float lo = min( lm, min( min( la, lb ), min( lc, ld ) ) ), hi = max( lm, max( max( la, lb ), max( lc, ld ) ) );
      if ( hi - lo < max( 0.03, hi * 0.10 ) ) return clamp( mid + ( mid - 0.25 * ( a + b + c + d ) ) * 0.22, min( mid, min( min( a, b ), min( c, d ) ) ), max( mid, max( max( a, b ), max( c, d ) ) ) );
      vec2 along = vec2( ( lc + ld ) - ( la + lb ), ( la + lc ) - ( lb + ld ) );
      along = clamp( along / ( min( abs( along.x ), abs( along.y ) ) + max( ( la + lb + lc + ld ) * 0.03, 0.008 ) ), -8.0, 8.0 ) * t;
      vec3 near = 0.5 * ( texture2D( tDiffuse, vUv - along / 6.0 ).rgb + texture2D( tDiffuse, vUv + along / 6.0 ).rgb );
      vec3 wide = 0.5 * near + 0.25 * ( texture2D( tDiffuse, vUv - along * 0.5 ).rgb + texture2D( tDiffuse, vUv + along * 0.5 ).rgb );
      float lw = bright( wide );
      return lw < lo || lw > hi ? near : wide;
    }
    void main() {`)
    .replace(/float cr = [\s\S]*?vec3 col = [^;]*;/, 'vec4 base = texture2D( tDiffuse, vUv );\n      vec3 col = smoothed( base.rgb );\n      if ( uBloom > 0.5 ) col += texture2D( tBloom, vUv ).rgb;')
    .replace(/if \(uSharpness > 0\.001\) \{[\s\S]*?mn, mx\);\s*\}/, '')
    .replace(/base\.a\);\s*\}\s*$/, 'base.a);\n      #include <tonemapping_fragment>\n      #include <colorspace_fragment>\n    }'),
};

/**
 * On tiled mobile GPUs, skips UnrealBloomPass's full-res additive readBuffer blend
 * and blurs only 3 mip levels; PhoneFinishShader adds tBloom directly during tone mapping.
 */
class MobileFusedBloomPass extends UnrealBloomPass {
  fuseToFinish = false;
  private _quad = new FullScreenQuad(undefined);
  private _prevClear = new THREE.Color();
  private _dirX = new THREE.Vector2(1, 0);
  private _dirY = new THREE.Vector2(0, 1);

  setFused(on: boolean): void {
    this.fuseToFinish = on;
    for (let i = 3; i < this.bloomTintColors.length; i++) {
      if (on) this.bloomTintColors[i].set(0, 0, 0);
      else this.bloomTintColors[i].set(1, 1, 1);
    }
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime?: number,
    maskActive?: boolean,
  ): void {
    if (!this.fuseToFinish) {
      super.render(renderer, writeBuffer, readBuffer, deltaTime as number, maskActive as boolean);
      return;
    }

    renderer.getClearColor(this._prevClear);
    const prevAlpha = renderer.getClearAlpha();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 0);
    if (maskActive) renderer.state.buffers.stencil.setTest(false);

    const hp = this.highPassUniforms as Record<string, THREE.IUniform>;
    hp.tDiffuse.value = readBuffer.texture;
    hp.luminosityThreshold.value = this.threshold;
    this._quad.material = this.materialHighPassFilter;
    renderer.setRenderTarget(this.renderTargetBright);
    renderer.clear();
    this._quad.render(renderer);

    let inputRT = this.renderTargetBright;
    const activeMips = Math.min(3, this.nMips);
    for (let i = 0; i < activeMips; i++) {
      const blurMat = this.separableBlurMaterials[i];
      this._quad.material = blurMat;
      blurMat.uniforms.colorTexture.value = inputRT.texture;
      blurMat.uniforms.direction.value = this._dirX;
      renderer.setRenderTarget(this.renderTargetsHorizontal[i]);
      renderer.clear();
      this._quad.render(renderer);

      blurMat.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      blurMat.uniforms.direction.value = this._dirY;
      renderer.setRenderTarget(this.renderTargetsVertical[i]);
      renderer.clear();
      this._quad.render(renderer);
      inputRT = this.renderTargetsVertical[i];
    }

    this._quad.material = this.compositeMaterial;
    this.compositeMaterial.uniforms.bloomStrength.value = this.strength;
    this.compositeMaterial.uniforms.bloomRadius.value = this.radius;
    this.compositeMaterial.uniforms.bloomTintColors.value = this.bloomTintColors;
    renderer.setRenderTarget(this.renderTargetsHorizontal[0]);
    renderer.clear();
    this._quad.render(renderer);

    if (maskActive) renderer.state.buffers.stencil.setTest(true);
    renderer.setClearColor(this._prevClear, prevAlpha);
    renderer.autoClear = prevAutoClear;
  }

  override dispose(): void {
    this._quad.dispose();
    super.dispose();
  }
}

/**
 * Generates a custom mood-matched architectural PMREM environment cubemap
 * so bronze, brass, low-iron glass, and stone reflect the real sky & warm bounce!
 */
function buildMoodPMREM(pmrem: THREE.PMREMGenerator, mood: LightingMood): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const skyColor = mood === 'morning' ? '#8ab4db' : mood === 'golden' ? '#e89d60' : '#18243b';
  const floorColor = mood === 'morning' ? '#7a6f5e' : mood === 'golden' ? '#5e432b' : '#261c15';
  const boxTopColor = mood === 'morning' ? '#fff8eb' : mood === 'golden' ? '#ffcb8c' : '#ffab5e';
  const boxSideColor = mood === 'morning' ? '#fff1da' : mood === 'golden' ? '#ffd09c' : '#ff9848';

  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(20, 16, 12),
    new THREE.MeshBasicMaterial({ color: skyColor, side: THREE.BackSide }),
  );
  envScene.add(sphere);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.MeshBasicMaterial({ color: floorColor }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -4;
  envScene.add(floor);

  const addSoftbox = (w: number, h: number, pos: [number, number, number], look: [number, number, number], col: string, mult: number) => {
    const c = new THREE.Color(col).multiplyScalar(mult);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(...look);
    envScene.add(m);
  };
  // Overhead gallery skylight + warm wall-wash bounce panels
  addSoftbox(14, 14, [0, 11, 0], [0, 0, 0], boxTopColor, mood === 'evening' ? 1.5 : 2.8);
  addSoftbox(12, 6, [12, 4, -8], [0, 2, 0], boxSideColor, mood === 'evening' ? 1.4 : 1.9);
  addSoftbox(12, 6, [-12, 4, 6], [0, 2, 0], mood === 'golden' ? '#6c8ab5' : '#e6f0fa', mood === 'evening' ? 0.6 : 1.6);

  const rt = pmrem.fromScene(envScene, 0.04);
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  return rt;
}

export function createLightingSystem(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  arch: BuiltArchitecture,
  env: EnvironmentSystem,
): LightingSystem {
  RectAreaLightUniformsLib.init();
  freeLamps(scene);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  let envRT = buildMoodPMREM(pmrem, 'morning');
  let hdriRT: THREE.WebGLRenderTarget | null = null;
  let hdriReady = false;
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.58;
  scene.environmentRotation.set(0, 0.45, 0);

  // Global scene-wide PBR micro-map consistency (normal + roughness + HDRI IBL across every mesh & streamed GLB!)
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const microMaps = createSharedPbrMicroMaps(maxAniso);
  let upgradedMaterials = upgradeSceneMaterialsToAAA(scene, microMaps);
  tidyMaterials(scene); // after the upgrade, which the variants inherit
  registerPHMaterialUpgrader((m) => {
    if (upgradeMaterialToAAA(m, microMaps)) upgradedMaterials++;
  });

  // Stream REAL CC0 2K Alpine HDRI for physically accurate reflections across ALL moods (morning, golden & evening!)
  let disposed = false;
  const environmentReady = loadCompactHDR(assetUrl('/tex/alps.webp')).then(
    (hdrTex) => {
      if (disposed) return hdrTex.dispose();
      hdriRT = pmrem.fromEquirectangular(hdrTex);
      hdrTex.dispose();
      hdriReady = true;
      scene.environment = hdriRT.texture;
      arch.forceReflectorsRefresh?.();
    refreshRoomPictures();
    },
    () => {}, // keep the procedural mood environment
  );

  const hemi = new THREE.HemisphereLight('#c8dcef', '#5e4f3c', 0.34);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight('#fff1d6', 3.45);
  sunLight.position.set(28, 36, -28);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(4096, 4096);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 140;
  const d = 66;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.00028;
  sunLight.shadow.normalBias = 0.045;
  scene.add(sunLight);

  const addPoint = (col: string, intensity: number, dist: number, x: number, y: number, z: number, decay = 2.0) => {
    const p = new THREE.PointLight(col, intensity, dist, decay);
    p.position.set(x, y, z);
    scene.add(p);
    return p;
  };

  // Lean 11-light architectural rig (down from 37 -> ~3× faster fragment shading!)
  const entryLight = addPoint('#ffdfa8', 28, 22, 0, 4.9, 20.4);
  const wcLight = addPoint('#ffe0a8', 26, 16, 13.4, 4.6, 20.9, 1.7);

  const rotHeroSpot = new THREE.SpotLight('#fff2d9', 210, 36, Math.PI * 0.22, 0.52, 2.0);
  rotHeroSpot.position.set(0, 17.5, 0);
  rotHeroSpot.target.position.set(0, 1.4, 0);
  scene.add(rotHeroSpot, rotHeroSpot.target);

  const rotWarmRing = [
    addPoint('#ffe6c2', 36, 32, -10.5, 8.8, 7.5, 1.65),
    addPoint('#ffe6c2', 36, 32, 10.5, 8.8, -7.5, 1.65),
  ];

  const apseLights = [
    addPoint('#e6eff7', 42, 34, 0, 9.6, -25.0, 1.65),
  ];

  const helvLights: THREE.PointLight[] = [
    addPoint('#fff0d6', 26, 42, -36, 4.8, -14.5, 2.0),
    addPoint('#fff0d6', 26, 42, -36, 11.1, -18.5, 2.0),
    addPoint('#fff0d6', 24, 42, -36, 4.8, 7.5, 2.0),
  ];

  const oneiricLights: THREE.PointLight[] = [
    addPoint('#ffd29c', 18, 46, 36, 5.2, -6, 1.15),
    addPoint('#ffd29c', 24, 46, 36, 10.0, -6, 1.35),
  ];
  const oneiricVaultSpot = new THREE.SpotLight('#ffe0b5', 125, 26, Math.PI * 0.25, 0.58, 2.0);
  oneiricVaultSpot.position.set(36, 11.2, -6);
  oneiricVaultSpot.target.position.set(36, 1.4, -6);
  scene.add(oneiricVaultSpot, oneiricVaultSpot.target);

  // Soft warm portal bounce into Oneiric so doorway from Rotunda glows invitingly without foreground floor streak
  addPoint('#ffd9a0', 30, 30, 20.5, 4.2, 0, 1.85);
  // Dedicated low plinth fill on the Oneiric SE vitrine (shifted clear of right-wall rose frame!)
  addPoint('#ffdfb5', 18, 14, 43.5, 1.75, 6.0, 1.65);
  // Secondary soft vault flank bounce so Secret Vault walls show rich stone depth (no harsh orb!)
  addPoint('#ffdfa8', 7.5, 16, -11.2, 3.6, 20.9, 1.6);

  // Subtle warm-neutral uplight fills under Oneiric GF perimeter + rebalanced lateral partition flank bounce (secondary lights toggle on Mid/Mobile!)
  const secondaryFillLights: THREE.PointLight[] = [];
  for (const [ox, oz] of [[24, 5], [48, 5], [24, -17], [48, -17]]) {
    secondaryFillLights.push(addPoint('#d4c6b2', 7.5, 24, ox, 2.7, oz, 1.5));
  }
  secondaryFillLights.push(addPoint('#d8cbb8', 9, 18, 27.2, 3.0, -4.5, 1.6));
  secondaryFillLights.push(addPoint('#d8cbb8', 5, 18, 43.2, 3.0, -7.5, 1.6));
  // Subtle warm upper-back corner fill lifting Secret Vault dark slate corners out of #030201 crush
  secondaryFillLights.push(addPoint('#cbbda8', 4, 14, -13.2, 4.4, 20.9, 1.5));
  // Subtle vitrine fill for Oneiric NE Ammonite display case
  secondaryFillLights.push(addPoint('#ffe0ba', 12, 12, 45.5, 2.2, -20.5, 1.65));

  // Dedicated Museum Pin-Spot on the Oneiric Corner Vitrine narrowed cleanly onto vessel (zero background painting glare!)
  const vitrinePinSpot = new THREE.SpotLight('#fff0d2', 20, 12, Math.PI * 0.155, 0.62, 1.8);
  vitrinePinSpot.position.set(46.5, 4.4, 9.2);
  vitrinePinSpot.target.position.set(46.5, 1.15, 9.2);
  scene.add(vitrinePinSpot, vitrinePinSpot.target);

  // Architectural RectAreaLight Skylight & Cove Softboxes (avoids straight-up/down lookAt gimbal-lock singularity!)
  const makeArea = (col: string, intensity: number, w: number, h: number, px: number, py: number, pz: number, lx: number, ly: number, lz: number) => {
    const a = new THREE.RectAreaLight(col, intensity, w, h);
    a.position.set(px, py, pz);
    if (Math.abs(lx - px) < 0.001 && Math.abs(lz - pz) < 0.001) {
      // RectAreaLight emits along local -Z: +PI/2 points straight UP (+Y), -PI/2 points straight DOWN (-Y)
      a.rotation.set(ly > py ? Math.PI / 2 : -Math.PI / 2, 0, 0);
    } else {
      a.lookAt(lx, ly, lz);
    }
    scene.add(a);
    return a;
  };
  const oculusArea = makeArea('#eef5ff', 1.8, 8.2, 8.2, 0, 16.5, 0, 0, 0, 0);
  const helvArea = makeArea('#fff6e8', 1.2, 10.0, 10.0, -48, 10.8, -6, -48, 11.5, -6); // Bounce softly under gallery ceiling, clear of roofless courtyard!
  // Gentle upward warm-white ceiling bounce under Helvetia GF soffit (lean 1-light span -> fast compile!)
  makeArea('#fff4e2', 0.72, 36.0, 42.0, -36, 0.05, -7, -36, 5.6, -7);
  const oneiricArea = makeArea('#ffd8a8', 3.2, 9.5, 9.5, 36, 6.2, -6, 36, 11.8, -6); // Strong warm ceiling bounce (kills dead #000000 Oneiric ceiling!)
  makeArea('#ffe0bc', 0.85, 11.0, 11.0, 36, 10.6, -6, 36, 0, -6); // Gentle downward fill sculpting Oneiric pit & trusses
  makeArea('#ffdfa8', 0.8, 36.0, 42.0, 36, 0.05, -7, 36, 11.8, -7); // Wide upward outer-ceiling bounce (replaces 6 redundant area lights!)
  const porticoArea = makeArea('#ffe7c2', 1.4, 9.0, 4.5, 0, 5.2, 20.5, 0, 0, 20.5);
  makeArea('#ffebd0', 1.4, 9.0, 4.5, 0, 0.05, 20.6, 0, 5.6, 20.6); // Warm limestone soffit bounce in Entry Portico
  const wcMirrorArea = makeArea('#ffdfb2', 2.4, 2.2, 2.4, 11.8, 2.55, 24.3, 11.8, 1.6, 20.5);
  // Soft wide backlit architectural niche RectAreaLight (zero fuzzy point-light orb in WC mirror!)
  makeArea('#ffdfb0', 0.7, 1.7, 3.4, 11.8, 2.4, 17.42, 11.8, 2.4, 17.0);
  const vaultArea = makeArea('#ffd794', 1.9, 5.2, 5.2, -13.2, 5.1, 20.9, -13.2, 1.0, 20.9);
  // Soft wide grazing wall-washers in Secret Vault (eliminates bare white-blue glare orbs!)
  makeArea('#ffd9a0', 26, 8.2, 0.16, -13.2, 5.46, 24.36, -13.2, 0, 24.62);
  makeArea('#ffd9a0', 26, 8.2, 0.16, -13.2, 5.46, 17.48, -13.2, 0, 17.22);

  // Full AAA Linear-HDR Post-Processing Stack (zero WebGL2 feedback loops!)
  const w = Math.max(renderer.domElement.width, 1);
  const h = Math.max(renderer.domElement.height, 1);
  const composer = new EffectComposer(renderer);

  const scenePass = new JitteredScenePass(scene, camera, w, h);
  composer.addPass(scenePass);

  const atmoPass = new AtmosphereContactPass(scenePass, camera);
  composer.addPass(atmoPass);

  // High-res real-time GTAO with pre-cached skipGTAO array (crisp architectural crevices & contact AO!)
  const gtaoPass = new GTAOPass(scene, camera, Math.max(1, Math.floor(w * 0.62)), Math.max(1, Math.floor(h * 0.62)));
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  // Reconstruct normals from the depth already drawn instead of rendering the scene twice.
  gtaoPass.setGBuffer(scenePass.depthTexture);
  // Half-size AO must read the depth texel it reconstructs from, or tilted planes shade themselves;
  // samples beyond the frame know nothing, and far terrain is finer than the depth buffer.
  gtaoPass.gtaoMaterial.fragmentShader = gtaoPass.gtaoMaterial.fragmentShader
    .replace('float sampleSceneDepth = getDepth(sampleUv);', 'vec2 texels = vec2(textureSize(tDepth, 0));\n sampleUv = (floor(sampleUv * texels) + 0.5) / texels;\n float sampleSceneDepth = any(lessThan(sampleUv, vec2(0.0))) || any(greaterThan(sampleUv, vec2(1.0))) ? 1.0 : getDepth(sampleUv);')
    .replace('void main() {\n\t\t\tfloat depth = getDepth(vUv.xy);', 'void main() {\n\t\t\tvec2 depthSize = vec2(textureSize(tDepth, 0));\n\t\t\tvec2 pUv = (floor(vUv * depthSize) + 0.5) / depthSize;\n\t\t\tfloat depth = getDepth(pUv);')
    .replace('getViewPosition(vUv, depth)', 'getViewPosition(pUv, depth)')
    .replace('getViewNormal(vUv)', 'getViewNormal(pUv)')
    .replaceAll('dot(viewDir, normalize(viewDelta));', 'dot(viewDir, normalize(viewDelta)) - 0.08;')
    .replace('ao = pow(ao, scale);', 'ao = mix(pow(ao, scale), 1.0, smoothstep(25.0, 60.0, -viewPos.z));');
  gtaoPass.blendIntensity = 0.66;
  gtaoPass.updateGtaoMaterial({
    radius: 0.42,
    distanceExponent: 1.8,
    thickness: 0.9,
    scale: 1.15,
    samples: 12,
  });
  gtaoPass.updatePdMaterial({
    lumaPhi: 10,
    depthPhi: 2,
    normalPhi: 3,
    radius: 5,
    rings: 2,
    samples: 8,
  });
  // The raw AO repeats a 5 x 5 noise tile. Averaging exactly one tile removes it without a trace, where the
  // stock eight scattered taps leave a dotted weave; only the plane is compared, so it reads less as well.
  gtaoPass.pdMaterial.fragmentShader = gtaoPass.pdMaterial.fragmentShader.replace(/void main\(\) \{[\s\S]*$/, /* glsl */`void main() {
			float depth = getDepth(vUv);
			if (depth == 1.) { discard; return; }
			vec3 viewNormal = getViewNormal(vUv);
			vec3 viewPos = getViewPosition(vUv, depth);
			float reach = 0.02 - 0.006 * viewPos.z;
			vec3 denoised = vec3(0.);
			float totalWeight = 0.;
			for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
				vec2 sampleUv = vUv + vec2(float(x), float(y)) / resolution;
				float off = abs(dot(viewPos - getViewPosition(sampleUv, getDepth(sampleUv)), viewNormal));
				float w = max(1. - off / reach, x == 0 && y == 0 ? 1. : 0.);
				denoised += w * textureLod(tDiffuse, sampleUv, 0.).rgb;
				totalWeight += w;
			}
			denoised /= totalWeight;
			gl_FragColor = FRAGMENT_OUTPUT;
		}`);
  gtaoPass.pdMaterial.needsUpdate = true;
  let skipGtaoCache: THREE.Object3D[] = [];
  const refreshGtaoCache = () => {
    skipGtaoCache = [];
    scene.traverse((obj) => {
      if (obj.userData?.skipGTAO) skipGtaoCache.push(obj);
    });
  };
  const anyGtao = gtaoPass as unknown as {
    _overrideVisibility: () => void;
    _restoreVisibility: () => void;
    _visibilityCache: THREE.Object3D[];
  };
  const origOverride = anyGtao._overrideVisibility.bind(gtaoPass);
  anyGtao._overrideVisibility = () => {
    origOverride();
    const cache = anyGtao._visibilityCache;
    for (let i = 0; i < skipGtaoCache.length; i++) {
      const obj = skipGtaoCache[i];
      if (obj.visible) {
        obj.visible = false;
        cache.push(obj);
      }
    }
  };
  refreshGtaoCache();
  composer.addPass(gtaoPass);

  const taaPass = new TemporalAAVelocityPass(scenePass, camera, w, h);
  composer.addPass(taaPass);

  const bloom = new MobileFusedBloomPass(new THREE.Vector2(w, h), 0.105, 0.42, 1.32);
  composer.addPass(bloom);

  const bokehPass = new BokehPass(scene, camera, {
    focus: 11.4,
    aperture: 0.00020,
    maxblur: 0.0020,
  });
  bokehPass.enabled = false;
  composer.addPass(bokehPass);

  const gradePass = new ShaderPass(CinematicGradeShader);
  gradePass.uniforms.uResolution.value.set(w, h);
  composer.addPass(gradePass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // The mobile finish shader already smooths edges. Fetch the separate SMAA
  // shaders and lookup images only if the user actually needs this pass.
  let smaaPass: SMAAPass | undefined;
  let smaaPending = false;
  let smaaRequested = false;
  const setSmaa = (enabled: boolean) => {
    smaaRequested = enabled;
    if (smaaPass) {
      smaaPass.enabled = enabled;
      return;
    }
    if (!enabled || smaaPending) return;
    smaaPending = true;
    void import('three/addons/postprocessing/SMAAPass.js').then(({ SMAAPass }) => {
      if (disposed || !smaaRequested) return;
      const pass = new SMAAPass();
      composer.insertPass(pass, composer.passes.indexOf(outputPass));
      // The render scale may have changed while the module was in flight.
      pass.setSize(composer.renderTarget1.width, composer.renderTarget1.height);
      smaaPass = pass;
    }).catch((error) => {
      console.warn('SMAA unavailable, continuing with the current scene', error);
    }).finally(() => { smaaPending = false; });
  };

  const finishPass = new ShaderPass(PhoneFinishShader);
  for (const k of ['uContrast', 'uSaturation', 'uVignette', 'uCA', 'uWarmTint', 'uCoolShadow', 'uResolution', 'uSharpness']) finishPass.uniforms[k] = gradePass.uniforms[k]; // one set of dials for both
  finishPass.enabled = false;
  composer.addPass(finishPass);

  const syncBloomFusion = () => {
    const fuse = finishPass.enabled && bloom.enabled && !bokehPass.enabled;
    bloom.setFused(fuse);
    finishPass.uniforms.tBloom.value = fuse ? bloom.renderTargetsHorizontal[0].texture : null;
    finishPass.uniforms.uBloom.value = fuse ? 1 : 0;
  };

  let currentPreset: QualityPreset = 'high';
  let resolutionScale = 1;
  let currentMood: LightingMood = 'morning';
  let moodBaseExposure = 0.96;
  let photoExposure = 1;

  // In the stone halls the eye opens up, while the fill sinks: the sun that falls through the
  // oculus then stands out against the room instead of drowning in an even grey.
  // The daylight galleries of the west wing are the brightest rooms of the house. [exposure, fill]
  const ADAPT: Record<LightingMood, { hall: [number, number]; daylight: [number, number] }> = {
    morning: { hall: [1.24, 0.62], daylight: [1.14, 0.9] },
    golden: { hall: [1.12, 0.8], daylight: [1.1, 0.8] },
    evening: { hall: [1, 1], daylight: [1, 0.85] },
  };
  // Out on fresh snow the eye stops down, or the ground burns out
  const SNOW_BLIND: Record<LightingMood, [number, number]> = { morning: [0.76, 1], golden: [0.86, 1], evening: [1, 1] };
  let snowy = false;
  let gain = 1;
  let fill = 1;
  let adaptedAt = 0;
  let moodEnvIntensity = 0;
  let moodHemiIntensity = 0;
  const lastEye = new THREE.Vector3(1e3, 0, 0);
  const pavilionInside = (x: number, z: number) => { const [a, b] = toLocal(x, z); return Math.abs(a) < 2.9 && b > -3.9 && b < 3.5; };
  const adaptEye = (settle = false) => {
    const now = performance.now();
    const { x, y, z } = camera.position;
    const below = isBelow(y);
    const inside = !below && !isOutsideBuilding(x, z, y);
    // Down in the storage it is the same at every hour (no sun contact shadows or golden/night grading)
    atmoPass.uniforms.uContactStrength.value = below ? 0 : TIER_PROFILES[currentPreset].contactShadowStrength;
    gradePass.enabled = !below && !finishPass.enabled;
    const inOneiric = inside && x > 18.5 && x < 54 && z > -28 && z < 14;
    const [toGain, toFill] = below ? [1 / moodBaseExposure, 1] : inside && Math.abs(x) < 15.5 && z < 16.5 ? ADAPT[currentMood].hall
      : inside && x < -17.5 && x > -54 && z > -28 && z < 14 ? ADAPT[currentMood].daylight
      : inOneiric ? [1, currentMood === 'evening' ? 0.55 : 0.35]
      : z < -100 && pavilionInside(x, z) ? [currentMood === 'evening' ? 1.25 : 2.0, 1]
      : snowy && !inside || snowy && z > 27 ? SNOW_BLIND[currentMood] : [1, 1];
    const jumped = settle || lastEye.distanceToSquared(camera.position) > 9;
    lastEye.copy(camera.position);
    const k = jumped ? 1 : 1 - Math.exp(-Math.min(now - adaptedAt, 200) / 700);
    gain += (toGain - gain) * k;
    fill += (toFill - fill) * k;
    adaptedAt = now;
    renderer.toneMappingExposure = moodBaseExposure * photoExposure * gain;
    scene.environmentIntensity = moodEnvIntensity * fill;
    hemi.intensity = moodHemiIntensity * fill;
  };

  const showFillLights = (on: boolean) => { for (const l of secondaryFillLights) l.visible = on; };

  /** Starts every scene program for the lights now visible and waits, off the main thread, until all are linked. */
  const compileScene = async (onProgress?: (fraction: number) => void, afterStart?: () => void) => {
    // Programs are keyed by output target (tone mapping, colour space), so
    // compile against the HDR target the scene is actually drawn into.
    const previousTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(scenePass.sceneRT);
    renderer.compile(scene, camera);
    renderer.setRenderTarget(previousTarget);
    afterStart?.();
    const programs = (renderer.info.programs ?? []) as unknown as Array<{ isReady?: () => boolean }>;
    const pending = new Set(programs.filter((p) => p.isReady));
    const total = Math.max(1, pending.size);
    const deadline = performance.now() + 45000;
    while (pending.size > 0 && performance.now() < deadline) {
      for (const p of pending) if (p.isReady!()) pending.delete(p);
      onProgress?.(1 - pending.size / total);
      if (pending.size > 0) await new Promise((r) => setTimeout(r, 16));
    }
    return pending.size === 0;
  };

  // The number of lights is part of every program. Flipping it on the spot would rebuild
  // them all inside one frame (half a minute on some machines), so the picture keeps its
  // present lights until the other set of programs is ready.
  let sceneCompiled = false;
  let fillLightsWanted = true;
  const compiledFor = new Set<boolean>();
  const switchFillLights = async (on: boolean) => {
    fillLightsWanted = on;
    const now = secondaryFillLights[0].visible;
    if (now === on) return;
    if (sceneCompiled && !compiledFor.has(on)) {
      showFillLights(on);
      const ready = await compileScene(undefined, () => showFillLights(now));
      if (!ready) return;
      compiledFor.add(on);
      if (fillLightsWanted !== on) return;
    }
    showFillLights(on);
  };

  const setQuality = (preset: QualityPreset) => {
    currentPreset = preset;
    const profile = TIER_PROFILES[preset];
    resolutionScale = 1;

    if (sunLight.shadow.mapSize.x !== profile.shadowMapSize) {
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
      sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      renderer.shadowMap.needsUpdate = true;
    }

    const useDepthPipeline = profile.taaEnabled || profile.contactShadowStrength > 0.001 || profile.atmosphericDepthEnabled;
    scenePass.depthPipelineEnabled = useDepthPipeline;
    scenePass.taaEnabled = profile.taaEnabled;

    atmoPass.enabled = useDepthPipeline;
    atmoPass.uniforms.uContactStrength.value = profile.contactShadowStrength;

    taaPass.enabled = useDepthPipeline && (profile.taaEnabled || profile.motionBlurStrength > 0.001);
    taaPass.taaEnabled = profile.taaEnabled;
    taaPass.motionBlurStrength = bokehPass.enabled ? 0.0 : profile.motionBlurStrength;
    taaPass.resetHistory();

    gtaoPass.enabled = profile.gtaoEnabled;
    if (profile.gtaoEnabled) {
      gtaoPass.blendIntensity = preset === 'ultra' ? 0.72 : preset === 'high' ? 0.66 : 0.52;
      gtaoPass.updateGtaoMaterial({ samples: profile.gtaoSamples });
    }
    bloom.enabled = profile.bloomEnabled;
    finishPass.enabled = preset === 'mobile';
    gradePass.enabled = outputPass.enabled = !finishPass.enabled;
    setSmaa(profile.smaaEnabled && !finishPass.enabled);
    gradePass.uniforms.uSharpness.value = profile.casSharpness;
    gradePass.uniforms.uCA.value = preset === 'ultra' ? 0.00035 : 0.0;

    setMirrorBudget(profile.mirrorsPerFrame);
    setRoomPictureCompact(preset === 'mobile');
    setPHMaxAnisotropy(profile.maxAnisotropy);
    setFurnitureLive(profile.floorReflections);
    void switchFillLights(profile.secondaryLights);
    syncBloomFusion();

    arch.setQualityTier?.(preset);
    env.setQualityTier?.(preset);
    env.forceLakeReflectorRefresh?.();

    const sz = renderer.getSize(new THREE.Vector2());
    resize(sz.x, sz.y);
  };

  const setWeather = (mode: WeatherMode) => {
    snowy = mode === 'snow';
    adaptEye(true);
    env.setWeather(mode);
    refreshRoomPictures();
    if (scene.fog instanceof THREE.Fog) {
      if (mode === 'mist') {
        scene.fog.near = 24;
        scene.fog.far = 148;
      } else if (mode === 'snow') {
        scene.fog.near = 72;
        scene.fog.far = 330;
      } else {
        scene.fog.near = 115;
        scene.fog.far = 420;
      }
    }
  };

  const accentStates = { rotunda: true, helvetia: true, oneiric: true };
  let baseMoodRotRing = 28;
  let baseMoodRotHero = 235;
  let baseMoodHelv = 26;
  let baseMoodOneiric = 28;
  let baseMoodOneiricSpot = 125;
  let baseMoodCove = 0.85;

  const applyAccentMultipliers = () => {
    const rMul = accentStates.rotunda ? 1.0 : 0.14;
    const hMul = accentStates.helvetia ? 1.0 : 0.18;
    const oMul = accentStates.oneiric ? 1.0 : 0.14;
    rotWarmRing.forEach((l) => { l.intensity = baseMoodRotRing * rMul; });
    rotHeroSpot.intensity = baseMoodRotHero * (accentStates.rotunda ? 1.0 : 0.45);
    helvLights.forEach((l) => { l.intensity = baseMoodHelv * hMul; });
    oneiricLights.forEach((l) => { l.intensity = baseMoodOneiric * oMul; });
    oneiricVaultSpot.intensity = baseMoodOneiricSpot * (accentStates.oneiric ? 1.0 : 0.35);
    arch.coveMaterials.forEach((m) => { m.emissiveIntensity = baseMoodCove * (accentStates.rotunda ? 1.0 : 0.18); });
    arch.helvetiaCoveMaterials.forEach((m) => { m.emissiveIntensity = baseMoodCove * 0.62 * (accentStates.helvetia ? 1.0 : 0.18); });
    arch.oneiricCoveMaterials.forEach((m) => { m.emissiveIntensity = 0.42 * (accentStates.oneiric ? 1.0 : 0.14); });
    arch.oneiricAccentMaterials.forEach((m) => { m.emissiveIntensity = accentStates.oneiric ? 1.05 : 0.18; });
  };

  const toggleAccentLights = (zone: 'rotunda' | 'helvetia' | 'oneiric') => {
    accentStates[zone] = !accentStates[zone];
    applyAccentMultipliers();
    refreshRoomPictures();
    return accentStates[zone];
  };

  const setMood = (mood: LightingMood) => {
    const changed = currentMood !== mood;
    currentMood = mood;
    const envColors = env.setMood(mood);
    sunLight.position.copy(envColors.sunDir).multiplyScalar(58);
    sunLight.color.copy(envColors.sunColor);
    arch.setSun(envColors.sunDir);

    if (changed && !hdriReady) {
      const oldRT = envRT;
      envRT = buildMoodPMREM(pmrem, mood);
      oldRT.dispose();
    }
    // Use real CC0 2K Alpine HDRI across ALL 3 moods once loaded, rotated & attenuated per mood!
    scene.environment = (hdriReady && hdriRT) ? hdriRT.texture : envRT.texture;

    (atmoPass.uniforms.uSunDirWorld.value as THREE.Vector3).copy(envColors.sunDir).normalize();

    if (mood === 'morning') {
      moodBaseExposure = 0.96;
      renderer.toneMappingExposure = moodBaseExposure;
      sunLight.intensity = 6.6;
      hemi.color.set('#a8c8ee');
      hemi.groundColor.set('#7a5d3e');
      hemi.intensity = 0.32;
      scene.environmentIntensity = 0.58;
      scene.environmentRotation.set(0, 0.45, 0);
      oculusArea.color.set('#eef6ff'); oculusArea.intensity = 1.9;
      helvArea.color.set('#fff8ec'); helvArea.intensity = 1.2;
      oneiricArea.color.set('#ffe6c8'); oneiricArea.intensity = 2.1;
      porticoArea.intensity = 1.4;
      wcMirrorArea.intensity = 2.6;
      vaultArea.intensity = 1.9;
      vitrinePinSpot.intensity = 20;
      arch.godRayMat.uniforms.uColor.value.set('#fff0d2');
      arch.godRayMat.uniforms.uOpacity.value = 0.13;
      arch.skylightGlowMat.emissiveIntensity = 0.52;
      arch.skylightGlowMat.color.set('#eef5fb');
      artWhite.value.set(1, 1, 1);
      entryLight.color.set('#fff1dd');
      entryLight.intensity = 32;
      wcLight.intensity = 34;
      rotHeroSpot.intensity = 235;
      rotWarmRing.forEach((l) => { l.color.set('#fff0dc'); l.intensity = 44; });
      apseLights.forEach((l) => { l.color.set('#e6eff7'); l.intensity = 34; });
      helvLights.forEach((l) => { l.color.set('#fff0d6'); l.intensity = 26; });
      oneiricLights.forEach((l) => { l.color.set('#f6e4cc'); l.intensity = 22; });
      oneiricVaultSpot.color.set('#fff1dc');
      oneiricVaultSpot.intensity = 125;
      arch.coveMaterials.forEach((m) => { m.emissiveIntensity = 0.85; });
      baseMoodRotRing = 44; baseMoodRotHero = 235; baseMoodHelv = 26; baseMoodOneiric = 22; baseMoodOneiricSpot = 125; baseMoodCove = 0.85;
      gradePass.uniforms.uWarmTint.value.set(1.01, 1.0, 0.98);
      gradePass.uniforms.uCoolShadow.value.set(0.97, 0.99, 1.02);
      gradePass.uniforms.uContrast.value = 1.20;
      gradePass.uniforms.uSaturation.value = 1.10;
      bloom.strength = 0.105;
      bloom.radius = 0.42;
      bloom.threshold = 1.32;
    } else if (mood === 'golden') {
      moodBaseExposure = 0.94;
      renderer.toneMappingExposure = moodBaseExposure;
      sunLight.intensity = 7.4;
      sunLight.color.set('#ffb06c');
      // Rich cool north-sky blue shadow fill creating true warm-amber vs cool-slate chiaroscuro!
      hemi.color.set('#5e85c4');
      hemi.groundColor.set('#6a4728');
      hemi.intensity = 0.36;
      scene.environmentIntensity = 0.48;
      scene.environmentRotation.set(0, -1.15, 0);
      oculusArea.color.set('#ffd0a2'); oculusArea.intensity = 1.6;
      helvArea.color.set('#ffe0b8'); helvArea.intensity = 1.1;
      oneiricArea.color.set('#ffca8c'); oneiricArea.intensity = 3.8;
      porticoArea.intensity = 1.6;
      wcMirrorArea.intensity = 2.6;
      vaultArea.intensity = 2.1;
      vitrinePinSpot.intensity = 20;
      arch.godRayMat.uniforms.uColor.value.set('#ffb466');
      arch.godRayMat.uniforms.uOpacity.value = 0.135;
      arch.skylightGlowMat.emissiveIntensity = 0.34;
      arch.skylightGlowMat.color.set('#eef5fb');
      artWhite.value.set(0.94, 1, 1.08);
      entryLight.color.set('#ffdfa8');
      entryLight.intensity = 38;
      wcLight.intensity = 36;
      rotHeroSpot.color.set('#ffc884');
      rotHeroSpot.intensity = 265;
      rotWarmRing.forEach((l) => { l.color.set('#ffbe78'); l.intensity = 46; });
      apseLights.forEach((l) => { l.color.set('#b4cce8'); l.intensity = 42; });
      helvLights.forEach((l) => { l.color.set('#ffd4a4'); l.intensity = 40; });
      oneiricLights.forEach((l) => { l.color.set('#ffbe7a'); l.intensity = 28; });
      oneiricVaultSpot.color.set('#ffc684');
      oneiricVaultSpot.intensity = 140;
      arch.coveMaterials.forEach((m) => { m.emissiveIntensity = 1.15; });
      baseMoodRotRing = 46; baseMoodRotHero = 265; baseMoodHelv = 40; baseMoodOneiric = 28; baseMoodOneiricSpot = 140; baseMoodCove = 1.15;
      gradePass.uniforms.uWarmTint.value.set(1.05, 0.99, 0.92);
      gradePass.uniforms.uCoolShadow.value.set(0.90, 0.96, 1.09);
      gradePass.uniforms.uContrast.value = 1.18;
      gradePass.uniforms.uSaturation.value = 1.12;
      bloom.strength = 0.125;
      bloom.radius = 0.44;
      bloom.threshold = 1.28;
    } else {
      // Lifted Evening Vernissage: velvety rich twilight gala — ZERO dead #000000 crushed black!
      moodBaseExposure = 1.04;
      renderer.toneMappingExposure = moodBaseExposure;
      sunLight.intensity = 0.95;
      hemi.color.set('#5c7eb2');
      hemi.groundColor.set('#443728');
      hemi.intensity = 0.30;
      scene.environmentIntensity = 0.26;
      scene.environmentRotation.set(0, 2.40, 0);
      oculusArea.color.set('#84a8d9'); oculusArea.intensity = 0.85;
      helvArea.color.set('#ffdcb0'); helvArea.intensity = 1.1;
      oneiricArea.color.set('#ffc88a'); oneiricArea.intensity = 2.8;
      porticoArea.intensity = 1.9;
      wcMirrorArea.intensity = 2.4;
      vaultArea.intensity = 2.2;
      vitrinePinSpot.intensity = 20;
      arch.godRayMat.uniforms.uColor.value.set('#84a8d9');
      arch.godRayMat.uniforms.uOpacity.value = 0.040;
      arch.skylightGlowMat.emissiveIntensity = 0.05;
      arch.skylightGlowMat.color.set('#2b3648'); // frosted glass with the night behind it
      artWhite.value.set(0.95, 1, 1.07);
      entryLight.color.set('#ffdfa8');
      entryLight.intensity = 46;
      wcLight.intensity = 40;
      rotHeroSpot.color.set('#ffd498');
      rotHeroSpot.intensity = 290;
      rotWarmRing.forEach((l) => { l.color.set('#ffba70'); l.intensity = 58; });
      apseLights.forEach((l) => { l.color.set('#7fa0cc'); l.intensity = 38; });
      helvLights.forEach((l) => { l.color.set('#ffd096'); l.intensity = 46; });
      oneiricLights.forEach((l) => { l.color.set('#ffc480'); l.intensity = 38; });
      oneiricVaultSpot.color.set('#ffda9e');
      oneiricVaultSpot.intensity = 115;
      arch.coveMaterials.forEach((m) => { m.emissiveIntensity = 1.55; });
      baseMoodRotRing = 58; baseMoodRotHero = 290; baseMoodHelv = 46; baseMoodOneiric = 38; baseMoodOneiricSpot = 115; baseMoodCove = 1.55;
      gradePass.uniforms.uWarmTint.value.set(1.04, 0.99, 0.92);
      gradePass.uniforms.uCoolShadow.value.set(0.94, 0.98, 1.06);
      gradePass.uniforms.uContrast.value = 1.16;
      gradePass.uniforms.uSaturation.value = 1.10;
      bloom.strength = 0.12;
      bloom.radius = 0.44;
      bloom.threshold = 1.32;
    }

    moodEnvIntensity = scene.environmentIntensity;
    moodHemiIntensity = hemi.intensity;
    adaptEye(true);
    applyAccentMultipliers();
    renderer.shadowMap.needsUpdate = true;
    arch.forceReflectorsRefresh?.();
    refreshRoomPictures();
    env.forceLakeReflectorRefresh?.();
    taaPass.resetHistory();
    return { sunDir: envColors.sunDir, sunColor: envColors.sunColor };
  };

  const setPhotoParams = (params: Partial<PhotoParams>) => {
    const uniforms = bokehPass.uniforms as Record<string, { value: number }>;
    if (params.dofEnabled !== undefined) {
      bokehPass.enabled = params.dofEnabled;
      // Disable velocity motion blur while inspecting a composed Photo Mode frame
      taaPass.motionBlurStrength = params.dofEnabled ? 0.0 : TIER_PROFILES[currentPreset].motionBlurStrength;
      const sz = renderer.getSize(new THREE.Vector2());
      resize(sz.x, sz.y);
    }
    if (params.focus !== undefined && uniforms.focus) uniforms.focus.value = params.focus;
    if (params.aperture !== undefined && uniforms.aperture) uniforms.aperture.value = Math.min(params.aperture, 0.0006);
    if (params.exposure !== undefined) {
      photoExposure = params.exposure;
      adaptEye();
    }
    if (params.fov !== undefined) {
      camera.fov = params.fov;
      camera.updateProjectionMatrix();
    }
    taaPass.resetHistory();
  };

  const resize = (rw: number, rh: number) => {
    const safeW = Math.max(1, Math.round(rw));
    const safeH = Math.max(1, Math.round(rh));
    const dpr = renderRatio(currentPreset, safeW, safeH, window.devicePixelRatio, resolutionScale);
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    const pixW = Math.max(1, Math.floor(safeW * dpr));
    const pixH = Math.max(1, Math.floor(safeH * dpr));
    const profile = TIER_PROFILES[currentPreset];
    composer.renderTarget1.setSize(pixW, pixH);
    composer.renderTarget2.setSize(pixW, pixH);
    scenePass.setSize(scenePass.depthPipelineEnabled ? pixW : 4, scenePass.depthPipelineEnabled ? pixH : 4);
    atmoPass.setSize(atmoPass.enabled ? pixW : 2, atmoPass.enabled ? pixH : 2);
    taaPass.setSize(taaPass.enabled ? pixW : 2, taaPass.enabled ? pixH : 2);
    gtaoPass.setSize(
      profile.gtaoEnabled ? Math.max(2, Math.floor(pixW * profile.gtaoScale)) : 2,
      profile.gtaoEnabled ? Math.max(2, Math.floor(pixH * profile.gtaoScale)) : 2,
    );
    bloom.setSize(
      profile.bloomEnabled ? Math.max(2, Math.floor(safeW * profile.bloomScale)) : 2,
      profile.bloomEnabled ? Math.max(2, Math.floor(safeH * profile.bloomScale)) : 2,
    );
    bokehPass.setSize(bokehPass.enabled ? pixW : 2, bokehPass.enabled ? pixH : 2);
    smaaPass?.setSize(smaaPass.enabled ? pixW : 2, smaaPass.enabled ? pixH : 2);
    gradePass.uniforms.uResolution.value.set(pixW, pixH);
    syncBloomFusion();
  };

  void currentMood;
  let lastRender = 0;
  let warmRT: THREE.WebGLRenderTarget | null = null;
  let warmEye: THREE.PerspectiveCamera | null = null;

  return {
    composer,
    bloom,
    gtaoPass,
    bokehPass,
    gradePass,
    sunLight,
    setMood,
    setWeather,
    setQuality,
    setPhotoParams,
    toggleAccentLights,
    refreshShadows: () => { renderer.shadowMap.needsUpdate = true; },
    refreshGtaoCache,
    resetTemporalHistory: () => taaPass.resetHistory(),
    setCarriedDepth: (metres) => { taaPass.carriedDepth = metres; },
    getAAAPipelineStats: () => ({
      hdriReady,
      taaEnabled: taaPass.enabled && taaPass.taaEnabled,
      smaaEnabled: smaaPass?.enabled ?? false,
      contactShadowStrength: atmoPass.enabled ? Number(atmoPass.uniforms.uContactStrength.value) : 0,
      atmosphericDepthEnabled: atmoPass.enabled,
      motionBlurStrength: taaPass.enabled ? taaPass.motionBlurStrength : 0,
      upgradedMaterials,
    }),
    resize,
    setResolutionScale: (scale: number) => {
      resolutionScale = scale;
      const sz = renderer.getSize(new THREE.Vector2());
      resize(sz.x, sz.y);
      env.forceLakeReflectorRefresh?.();
    },
    render: () => {
      adaptEye();
      // Mirrors draw the scene several times a frame; the matrices only change once.
      scene.matrixWorldAutoUpdate = false;
      updateSceneMatrices(scene, renderer.shadowMap.needsUpdate);
      camera.updateMatrixWorld();
      syncFastLights(renderer, scene);
      // The shadow map is drawn once and kept, so it needs every object
      trimSmallThings(camera.position, renderer.shadowMap.needsUpdate ? 0 : TIER_PROFILES[currentPreset].smallestDetail);
      const now = performance.now();
      renderRoomPictures(renderer, scene, camera, Math.min((now - lastRender) / 1000, 0.2));
      lastRender = now;
      renderMirrors(renderer, scene, camera);
      composer.render();
    },
    prepareModel: async (root) => {
      const maps = new Set<THREE.Texture>();
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (upgradeMaterialToAAA(m, microMaps)) upgradedMaterials++;
          for (const v of Object.values(m)) if (v instanceof THREE.Texture) maps.add(v);
        }
      });
      const previousTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(scenePass.sceneRT);
      const compiled = renderer.compileAsync(root, camera, scene);
      renderer.setRenderTarget(previousTarget);
      await Promise.all([compiled, textures.uploadAll([...maps])]);
    },
    warm: (from, views = 4) => {
      warmRT ??= new THREE.WebGLRenderTarget(48, 48, { type: THREE.HalfFloatType });
      warmEye ??= new THREE.PerspectiveCamera(100, 1, camera.near, camera.far);
      warmEye.near = camera.near;
      warmEye.far = camera.far;
      warmEye.updateProjectionMatrix();
      const count = Math.max(1, Math.round(views));
      const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate;
      renderer.shadowMap.needsUpdate = false;
      warmEye.position.copy(from);
      renderer.setRenderTarget(warmRT);
      for (let i = 0; i < count; i++) {
        warmEye.rotation.y = (i * Math.PI * 2) / count;
        warmEye.updateMatrixWorld();
        renderer.render(scene, warmEye);
      }
      renderer.setRenderTarget(before);
      renderer.shadowMap.needsUpdate = shadows;
    },
    precompile: async (onProgress) => {
      // The procedural environment and the HDR use identical shader variants.
      if (currentPreset !== 'mobile') await environmentReady;
      if (disposed) return;
      const lit = secondaryFillLights[0].visible;
      await compileScene(onProgress);
      compiledFor.add(lit);
      sceneCompiled = true;
      onProgress?.(1);
    },
    dispose: () => {
      disposed = true;
      registerPHMaterialUpgrader(null);
      releaseFastLights(renderer);
      warmRT?.dispose();
      envRT.dispose();
      hdriRT?.dispose();
      pmrem.dispose();
      microMaps.dispose();
      scenePass.dispose();
      atmoPass.dispose();
      taaPass.dispose();
      gtaoPass.dispose();
      bokehPass.dispose();
      smaaPass?.dispose();
      composer.dispose();
      bloom.dispose();
      sunLight.shadow.dispose();
    },
  };
}
