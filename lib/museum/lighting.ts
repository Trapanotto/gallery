import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { LightingMood, QualityPreset, WeatherMode } from './architecture-spec.ts';
import type { BuiltArchitecture } from './builder.ts';
import type { EnvironmentSystem } from './environment.ts';

export interface PhotoParams {
  dofEnabled: boolean;
  focus: number;
  aperture: number; // 0..0.004
  exposure: number; // 0.5..1.4
  fov: number; // 32..75
}

export interface LightingSystem {
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  gtaoPass: GTAOPass;
  bokehPass: BokehPass;
  gradePass: ShaderPass;
  smaaPass: SMAAPass;
  sunLight: THREE.DirectionalLight;
  setMood: (mood: LightingMood) => { sunDir: THREE.Vector3; sunColor: THREE.Color };
  setWeather: (mode: WeatherMode) => void;
  setQuality: (preset: QualityPreset) => void;
  setPhotoParams: (params: Partial<PhotoParams>) => void;
  refreshShadows: () => void;
  refreshGtaoCache: () => void;
  resize: (w: number, h: number) => void;
  render: () => void;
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
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // Whisper-fine optical chromatic nuance at far corners only
      vec2 offset = centered * r2 * uCA * 4.0;
      float cr = texture2D(tDiffuse, vUv + offset).r;
      vec4 base = texture2D(tDiffuse, vUv);
      float cb = texture2D(tDiffuse, vUv - offset).b;
      vec3 col = uCA > 0.00001 ? vec3(cr, base.g, cb) : base.rgb;

      // Subtle split toning (cool architectural shadows, warm sunlit highlights)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= mix(uCoolShadow, uWarmTint, smoothstep(0.18, 0.78, luma));

      // Gentle photographic contrast & saturation (preserves oil-paint accuracy)
      col = (col - 0.18) * uContrast + 0.18;
      col = max(col, vec3(0.0));
      float newLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(newLuma), col, uSaturation);

      // Soft optical edge vignette drawing the eye toward the framed sightline
      float vig = 1.0 - r2 * uVignette * 2.1;
      col *= clamp(vig, 0.55, 1.0);

      gl_FragColor = vec4(col, base.a);
    }
  `,
};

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
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = buildMoodPMREM(pmrem, 'morning');
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.36;

  const hemi = new THREE.HemisphereLight('#c8dcef', '#5e4f3c', 0.34);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight('#fff1d6', 1.85);
  sunLight.position.set(28, 36, -28);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 130;
  const d = 56;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.032;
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
    addPoint('#fff0d6', 32, 46, -36, 4.8, -6, 1.35),
    addPoint('#fff0d6', 34, 46, -36, 10.2, -6, 1.35),
  ];

  const oneiricLights: THREE.PointLight[] = [
    addPoint('#ffd29c', 22, 44, 36, 4.6, -6, 1.45),
    addPoint('#ffd29c', 24, 44, 36, 10.0, -6, 1.45),
  ];
  const oneiricVaultSpot = new THREE.SpotLight('#ffe0b5', 165, 26, Math.PI * 0.25, 0.58, 2.0);
  oneiricVaultSpot.position.set(36, 11.2, -6);
  oneiricVaultSpot.target.position.set(36, 1.4, -6);
  scene.add(oneiricVaultSpot, oneiricVaultSpot.target);

  // Full Modern Post-Processing Stack
  const w = Math.max(renderer.domElement.width, 1);
  const h = Math.max(renderer.domElement.height, 1);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  // Half-res real-time GTAO with pre-cached skipGTAO array (4× faster, zero per-frame traverse!)
  const gtaoPass = new GTAOPass(scene, camera, Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  gtaoPass.blendIntensity = 0.62;
  gtaoPass.updateGtaoMaterial({
    radius: 0.48,
    distanceExponent: 1.85,
    thickness: 1.0,
    scale: 1.0,
    samples: 8,
  });
  gtaoPass.updatePdMaterial({
    lumaPhi: 10,
    depthPhi: 2,
    normalPhi: 3,
    radius: 3,
    rings: 2,
    samples: 8,
  });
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

  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.08, 0.30, 1.45);
  composer.addPass(bloom);

  const bokehPass = new BokehPass(scene, camera, {
    focus: 11.4,
    aperture: 0.00028,
    maxblur: 0.0048,
  });
  bokehPass.enabled = false;
  composer.addPass(bokehPass);

  const gradePass = new ShaderPass(CinematicGradeShader);
  composer.addPass(gradePass);

  const smaaPass = new SMAAPass();
  smaaPass.setSize(w, h);
  composer.addPass(smaaPass);

  composer.addPass(new OutputPass());

  let currentPreset: QualityPreset = 'high';
  let currentMood: LightingMood = 'morning';
  let moodBaseExposure = 0.88;

  const setQuality = (preset: QualityPreset) => {
    currentPreset = preset;
    if (preset === 'ultra') {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      gtaoPass.enabled = true;
      gtaoPass.blendIntensity = 0.66;
      gtaoPass.updateGtaoMaterial({ samples: 12 });
      smaaPass.enabled = true;
      gradePass.uniforms.uCA.value = 0.00035;
      arch.setFloorReflectionsVisible?.(true);
    } else if (preset === 'high') {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      gtaoPass.enabled = true;
      gtaoPass.blendIntensity = 0.56;
      gtaoPass.updateGtaoMaterial({ samples: 8 });
      smaaPass.enabled = false;
      gradePass.uniforms.uCA.value = 0.0;
      arch.setFloorReflectionsVisible?.(true);
    } else {
      renderer.setPixelRatio(1);
      gtaoPass.enabled = false;
      smaaPass.enabled = false;
      gradePass.uniforms.uCA.value = 0.0;
      arch.setFloorReflectionsVisible?.(false);
    }
    const sz = renderer.getSize(new THREE.Vector2());
    resize(sz.x, sz.y);
  };

  const setWeather = (mode: WeatherMode) => {
    env.setWeather(mode);
    if (scene.fog instanceof THREE.Fog) {
      if (mode === 'mist') {
        scene.fog.near = 24;
        scene.fog.far = 148;
      } else if (mode === 'snow') {
        scene.fog.near = 48;
        scene.fog.far = 235;
      } else {
        scene.fog.near = 115;
        scene.fog.far = 420;
      }
    }
  };

  const setMood = (mood: LightingMood) => {
    currentMood = mood;
    const envColors = env.setMood(mood);
    sunLight.position.copy(envColors.sunDir).multiplyScalar(58);
    sunLight.color.copy(envColors.sunColor);

    const oldRT = envRT;
    envRT = buildMoodPMREM(pmrem, mood);
    scene.environment = envRT.texture;
    oldRT.dispose();

    if (mood === 'morning') {
      moodBaseExposure = 0.88;
      renderer.toneMappingExposure = moodBaseExposure;
      sunLight.intensity = 1.85;
      hemi.color.set('#c8dcef');
      hemi.groundColor.set('#5e4f3c');
      hemi.intensity = 0.34;
      scene.environmentIntensity = 0.36;
      arch.godRayMat.uniforms.uColor.value.set('#fff0d2');
      arch.godRayMat.uniforms.uOpacity.value = 0.055;
      arch.skylightGlowMat.emissiveIntensity = 0.44;
      entryLight.intensity = 28;
      wcLight.intensity = 26;
      rotHeroSpot.intensity = 210;
      rotWarmRing.forEach((l) => { l.color.set('#ffebd0'); l.intensity = 36; });
      apseLights.forEach((l) => { l.color.set('#e6eff7'); l.intensity = 42; });
      helvLights.forEach((l) => { l.color.set('#fff0d6'); l.intensity = 32; });
      oneiricLights.forEach((l) => { l.color.set('#e4e8f0'); l.intensity = 20; });
      oneiricVaultSpot.color.set('#fff1dc');
      oneiricVaultSpot.intensity = 148;
      arch.coveMaterials.forEach((m) => { m.emissiveIntensity = 0.72; });
      gradePass.uniforms.uWarmTint.value.set(1.01, 1.0, 0.97);
      gradePass.uniforms.uCoolShadow.value.set(0.97, 0.99, 1.03);
      gradePass.uniforms.uContrast.value = 1.07;
      gradePass.uniforms.uSaturation.value = 1.05;
      bloom.strength = 0.075;
      bloom.threshold = 1.48;
    } else if (mood === 'golden') {
      moodBaseExposure = 0.88;
      renderer.toneMappingExposure = moodBaseExposure;
      sunLight.intensity = 2.65;
      sunLight.color.set('#ffa64d');
      // Rich cool north-sky blue shadow fill creating true warm-amber vs cool-slate chiaroscuro!
      hemi.color.set('#7398cc');
      hemi.groundColor.set('#403428');
      hemi.intensity = 0.36;
      scene.environmentIntensity = 0.32;
      arch.godRayMat.uniforms.uColor.value.set('#ffb466');
      arch.godRayMat.uniforms.uOpacity.value = 0.085;
      arch.skylightGlowMat.emissiveIntensity = 0.30;
      entryLight.intensity = 34;
      wcLight.intensity = 30;
      rotHeroSpot.color.set('#ffc884');
      rotHeroSpot.intensity = 240;
      rotWarmRing.forEach((l) => { l.color.set('#ffbe78'); l.intensity = 40; });
      apseLights.forEach((l) => { l.color.set('#b4cce8'); l.intensity = 36; });
      helvLights.forEach((l) => { l.color.set('#ffd4a4'); l.intensity = 34; });
      oneiricLights.forEach((l) => { l.color.set('#ffbe7a'); l.intensity = 28; });
      oneiricVaultSpot.color.set('#ffc684');
      oneiricVaultSpot.intensity = 175;
      arch.coveMaterials.forEach((m) => { m.emissiveIntensity = 1.05; });
      gradePass.uniforms.uWarmTint.value.set(1.04, 0.99, 0.93);
      gradePass.uniforms.uCoolShadow.value.set(0.90, 0.96, 1.09);
      gradePass.uniforms.uContrast.value = 1.08;
      gradePass.uniforms.uSaturation.value = 1.09;
      bloom.strength = 0.085;
      bloom.threshold = 1.42;
    } else {
      // Lifted Evening Vernissage: velvety rich twilight gala — ZERO dead #000000 crushed black!
      moodBaseExposure = 0.92;
      renderer.toneMappingExposure = moodBaseExposure;
      sunLight.intensity = 0.45;
      hemi.color.set('#4f6d9e');
      hemi.groundColor.set('#3f3224');
      hemi.intensity = 0.44;
      scene.environmentIntensity = 0.38;
      arch.godRayMat.uniforms.uColor.value.set('#84a8d9');
      arch.godRayMat.uniforms.uOpacity.value = 0.032;
      arch.skylightGlowMat.emissiveIntensity = 0.10;
      entryLight.intensity = 42;
      wcLight.intensity = 34;
      rotHeroSpot.color.set('#ffd498');
      rotHeroSpot.intensity = 265;
      rotWarmRing.forEach((l) => { l.color.set('#ffba70'); l.intensity = 52; });
      apseLights.forEach((l) => { l.color.set('#7fa0cc'); l.intensity = 34; });
      helvLights.forEach((l) => { l.color.set('#ffd096'); l.intensity = 42; });
      oneiricLights.forEach((l) => { l.color.set('#ffbc78'); l.intensity = 46; });
      oneiricVaultSpot.color.set('#ffda9e');
      oneiricVaultSpot.intensity = 240;
      arch.coveMaterials.forEach((m) => { m.emissiveIntensity = 1.45; });
      gradePass.uniforms.uWarmTint.value.set(1.04, 0.99, 0.92);
      gradePass.uniforms.uCoolShadow.value.set(0.94, 0.98, 1.06);
      gradePass.uniforms.uContrast.value = 1.03;
      gradePass.uniforms.uSaturation.value = 1.06;
      bloom.strength = 0.09;
      bloom.threshold = 1.48;
    }

    renderer.shadowMap.needsUpdate = true;
    arch.forceReflectorsRefresh?.();
    return { sunDir: envColors.sunDir, sunColor: envColors.sunColor };
  };

  const setPhotoParams = (params: Partial<PhotoParams>) => {
    const uniforms = bokehPass.uniforms as Record<string, { value: number }>;
    if (params.dofEnabled !== undefined) bokehPass.enabled = params.dofEnabled;
    if (params.focus !== undefined && uniforms.focus) uniforms.focus.value = params.focus;
    if (params.aperture !== undefined && uniforms.aperture) uniforms.aperture.value = params.aperture;
    if (params.exposure !== undefined) {
      renderer.toneMappingExposure = moodBaseExposure * params.exposure;
    }
    if (params.fov !== undefined) {
      camera.fov = params.fov;
      camera.updateProjectionMatrix();
    }
  };

  const resize = (rw: number, rh: number) => {
    const safeW = Math.max(1, Math.round(rw));
    const safeH = Math.max(1, Math.round(rh));
    const dpr = renderer.getPixelRatio();
    composer.setSize(safeW, safeH);
    gtaoPass.setSize(Math.max(1, Math.floor(safeW * dpr * 0.5)), Math.max(1, Math.floor(safeH * dpr * 0.5)));
    bloom.setSize(Math.max(1, Math.floor(safeW * 0.5)), Math.max(1, Math.floor(safeH * 0.5)));
    smaaPass.setSize(safeW * dpr, safeH * dpr);
  };

  void currentPreset;
  void currentMood;

  return {
    composer,
    bloom,
    gtaoPass,
    bokehPass,
    gradePass,
    smaaPass,
    sunLight,
    setMood,
    setWeather,
    setQuality,
    setPhotoParams,
    refreshShadows: () => { renderer.shadowMap.needsUpdate = true; },
    refreshGtaoCache,
    resize,
    render: () => composer.render(),
    dispose: () => {
      envRT.dispose();
      pmrem.dispose();
      gtaoPass.dispose();
      bokehPass.dispose();
      composer.dispose();
      bloom.dispose();
      sunLight.shadow.dispose();
    },
  };
}
