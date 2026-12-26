import * as THREE from 'three';
import { textures } from './texture-stream.ts';

export interface MaterialLibrary {
  travertine: THREE.MeshStandardMaterial;
  travertineDark: THREE.MeshStandardMaterial;
  travertineSmooth: THREE.MeshStandardMaterial;
  travertineFloor: THREE.MeshPhysicalMaterial;
  valserQuartzite: THREE.MeshPhysicalMaterial;
  valserMonolith: THREE.MeshPhysicalMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  plasterDark: THREE.MeshStandardMaterial;
  oakParquet: THREE.MeshPhysicalMaterial;
  oakBench: THREE.MeshStandardMaterial;
  oakFrame: THREE.MeshStandardMaterial;
  basaltFloor: THREE.MeshPhysicalMaterial;
  basaltWall: THREE.MeshStandardMaterial;
  bronze: THREE.MeshPhysicalMaterial;
  bronzeDark: THREE.MeshStandardMaterial;
  brass: THREE.MeshPhysicalMaterial;
  glassLowIron: THREE.MeshPhysicalMaterial;
  glassSkylight: THREE.MeshPhysicalMaterial;
  cofferedConcrete: THREE.MeshStandardMaterial;
  louverOak: THREE.MeshStandardMaterial;
  canvasNormal: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  iesLightWashTex: THREE.CanvasTexture;
  gravel: THREE.MeshStandardMaterial;
  barkOlive: THREE.MeshStandardMaterial;
  barkBirch: THREE.MeshStandardMaterial;
  pebbleBed: THREE.MeshStandardMaterial;
  boulderStone: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function makeCanvasTex(size: number, painter: (ctx: CanvasRenderingContext2D, size: number) => void, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  painter(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function configTex<T extends THREE.Texture>(tex: T, rx: number, ry: number, aniso: number): T {
  tex.repeat.set(rx, ry);
  tex.anisotropy = aniso;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Albedo, normal and AO/roughness/metal maps of one surface, streamed in place. */
/** `colour` swaps the albedo while keeping the relief of the scanned surface. */
function pbr(name: string, rx: number, ry: number, colour = name) {
  return { map: textures.get(`${colour}_albedo`, { srgb: true, repeat: [rx, ry] }), ...relief(name, rx, ry) };
}

function relief(name: string, rx: number, ry: number) {
  return {
    normalMap: textures.get(`${name}_normal`, { repeat: [rx, ry] }),
    roughnessMap: textures.get(`${name}_arm`, { repeat: [rx, ry] }),
  };
}

export function createMaterialLibrary(renderer: THREE.WebGLRenderer): MaterialLibrary {
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const disposables: Array<{ dispose: () => void }> = [];
  const disposableSet = new Set<{ dispose: () => void }>();
  const track = <T extends { dispose: () => void }>(x: T): T => {
    if (!disposableSet.has(x)) {
      disposableSet.add(x);
      disposables.push(x);
    }
    return x;
  };

  const canvasNormal = track(
    makeCanvasTex(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#8080ff';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 2) {
          for (let x = 0; x < s; x += 2) {
            const weave = ((x + y) % 4 === 0) ? 14 : -14;
            const r = 128 + ((x % 4 === 0) ? 12 : -12);
            const g = 128 + weave;
            ctx.fillStyle = `rgb(${r},${g},248)`;
            ctx.fillRect(x, y, 2, 2);
          }
        }
      },
      false,
    ),
  );
  configTex(canvasNormal, 10, 10, aniso);

  const contactShadowTex = track(
    makeCanvasTex(
      128,
      (ctx, s) => {
        const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.08, s / 2, s / 2, s * 0.5);
        g.addColorStop(0, 'rgba(8,10,14,0.74)');
        g.addColorStop(0.28, 'rgba(8,10,14,0.46)');
        g.addColorStop(0.62, 'rgba(8,10,14,0.16)');
        g.addColorStop(1, 'rgba(8,10,14,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
      },
      true,
    ),
  );
  contactShadowTex.wrapS = contactShadowTex.wrapT = THREE.ClampToEdgeWrapping;

  // True soft elliptical museum halogen wall-wash light scallop (zero sharp pointed Gothic edges!)
  const iesLightWashTex = track(
    makeCanvasTex(
      256,
      (ctx, s) => {
        ctx.clearRect(0, 0, s, s);
        ctx.save();
        ctx.translate(s * 0.5, s * 0.42);
        ctx.scale(1.0, 1.38);
        const g = ctx.createRadialGradient(0, 0, s * 0.02, 0, 0, s * 0.46);
        g.addColorStop(0.0, 'rgba(255,230,192,0.42)');
        g.addColorStop(0.32, 'rgba(255,218,168,0.20)');
        g.addColorStop(0.65, 'rgba(255,208,150,0.06)');
        g.addColorStop(1.0, 'rgba(255,204,144,0.0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.46, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      },
      true,
    ),
  );
  iesLightWashTex.wrapS = iesLightWashTex.wrapT = THREE.ClampToEdgeWrapping;

  const valserQuartzite = track(
    new THREE.MeshPhysicalMaterial({
      ...pbr('valser_slab', 1.2, 1.2),
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.74,
      metalness: 0.06,
      clearcoat: 0.04,
      clearcoatRoughness: 0.52,
      envMapIntensity: 0.42,
    }),
  );
  const valserMonolith = track(
    new THREE.MeshPhysicalMaterial({
      ...pbr('valser_mono', 1, 1),
      normalScale: new THREE.Vector2(0.52, 0.52),
      roughness: 0.68,
      metalness: 0.07,
      clearcoat: 0.06,
      clearcoatRoughness: 0.48,
      envMapIntensity: 0.44,
    }),
  );

  const travertine = track(
    new THREE.MeshStandardMaterial({
      ...pbr('travertine', 1.4, 1.4, 'jura'),
      color: '#ebe2d2',
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughness: 0.8,
      metalness: 0.02,
      envMapIntensity: 0.48,
    }),
  );
  const travertineDark = track(
    new THREE.MeshStandardMaterial({
      ...pbr('travertine', 1.4, 1.4, 'jura'),
      color: '#c8bcab',
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughness: 0.74,
      metalness: 0.03,
      envMapIntensity: 0.52,
    }),
  );
  const travertineSmooth = track(
    new THREE.MeshStandardMaterial({
      ...pbr('plaster', 2, 2),
      color: '#b4a896',
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.74,
      metalness: 0.02,
      envMapIntensity: 0.42,
    }),
  );
  const travertineFloor = track(
    new THREE.MeshPhysicalMaterial({
      ...pbr('travertine', 4.5, 4.5, 'jura'),
      color: '#e2dacb',
      normalScale: new THREE.Vector2(0.34, 0.34),
      roughness: 0.56,
      metalness: 0.02,
      clearcoat: 0.06,
      clearcoatRoughness: 0.52,
      envMapIntensity: 0.34,
    }),
  );
  const plasterWarm = track(
    new THREE.MeshStandardMaterial({
      ...pbr('plaster', 3.2, 2.2, 'limewash'),
      color: '#d3cfc7',
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.35,
    }),
  );
  const plasterDark = track(
    new THREE.MeshStandardMaterial({
      ...pbr('plaster', 3.2, 2.2, 'limewash'),
      color: '#454c5c',
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.60,
    }),
  );
  const oakParquet = track(
    new THREE.MeshPhysicalMaterial({
      ...pbr('parquet', 5, 6, 'oak_pale'),
      color: new THREE.Color(1.35, 1.28, 1.18),
      normalScale: new THREE.Vector2(0.56, 0.56),
      roughness: 0.8,
      metalness: 0.0,
      clearcoat: 0.08,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.22,
    }),
  );
  const oakBench = track(
    new THREE.MeshStandardMaterial({
      ...pbr('oak', 1.2, 1),
      color: '#86705a',
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.54,
      metalness: 0.01,
      envMapIntensity: 0.35,
    }),
  );
  const oakFrame = track(
    new THREE.MeshStandardMaterial({
      ...pbr('oak', 1.2, 1, 'oak_pale'),
      color: '#b39a78',
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.62,
      metalness: 0,
      envMapIntensity: 0.4,
    }),
  );
  const basaltFloor = track(
    new THREE.MeshPhysicalMaterial({
      ...pbr('basalt_tile', 6, 7),
      color: '#8891a2',
      normalScale: new THREE.Vector2(0.065, 0.065),
      roughness: 0.86,
      metalness: 0.02,
      clearcoat: 0.0,
      envMapIntensity: 0.14,
    }),
  );
  const basaltWall = track(
    new THREE.MeshStandardMaterial({
      ...pbr('basalt_wall', 2, 2),
      color: '#3e4452',
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.62,
      metalness: 0.04,
      envMapIntensity: 0.48,
    }),
  );
  const microNormTex = track(textures.get('micro_normal'));

  // Safe multi-scale micro-detail + macro-patina + optional wall-base contact darkening / floor wear modulation
  const attachMicroDetail = (mat: THREE.MeshStandardMaterial, scale = 14.0, strength = 0.24, wallBasePatina = false, floorWear = false, softenJoints = 0) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMicroNorm = { value: microNormTex };
      shader.uniforms.uMicroScale = { value: scale };
      shader.uniforms.uMicroStrength = { value: strength };
      shader.uniforms.uWallBase = { value: wallBasePatina ? 1.0 : 0.0 };
      shader.uniforms.uFloorWear = { value: floorWear ? 1.0 : 0.0 };
      shader.uniforms.uSoftenJoints = { value: softenJoints };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vMicroWPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vMicroWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
           #else
             vMicroWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           #endif`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uMicroNorm;
           uniform float uMicroScale;
           uniform float uMicroStrength;
           uniform float uWallBase;
           uniform float uFloorWear;
           uniform float uSoftenJoints;
           varying vec3 vMicroWPos;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           if (uSoftenJoints > 0.001) {
             float mLum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
             diffuseColor.rgb = mix(diffuseColor.rgb, max(diffuseColor.rgb, vec3(0.155, 0.168, 0.194)), uSoftenJoints * (1.0 - smoothstep(0.04, 0.28, mLum)));
           }
           if (uWallBase > 0.5) {
             float localH = vMicroWPos.y > 5.4 ? (vMicroWPos.y - 5.6) : vMicroWPos.y;
             float baseAO = mix(0.84, 1.0, smoothstep(0.0, 0.48, max(0.0, localH)));
             diffuseColor.rgb *= baseAO;
           }
           if (uFloorWear > 0.5) {
             float wNoise = sin(vMicroWPos.x * 0.27 + sin(vMicroWPos.z * 0.19) * 1.4) * cos(vMicroWPos.z * 0.23 - vMicroWPos.x * 0.13);
             diffuseColor.rgb *= 1.0 + wNoise * 0.032;
           }`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           #ifdef USE_MAP
             vec3 microN = texture2D(uMicroNorm, vMapUv * uMicroScale).xyz * 2.0 - 1.0;
             normal = normalize(normal + vec3(microN.xy, 0.0) * uMicroStrength);
             float macroP = sin(vMicroWPos.x * 0.65 + vMicroWPos.z * 0.55) * cos(vMicroWPos.y * 0.85 - vMicroWPos.x * 0.35);
             float wearMod = 0.0;
             if (uFloorWear > 0.5) {
               wearMod = sin(vMicroWPos.x * 0.31 + cos(vMicroWPos.z * 0.27) * 1.8) * cos(vMicroWPos.z * 0.29 + vMicroWPos.x * 0.17) * 0.14;
             }
             roughnessFactor = clamp(roughnessFactor + microN.x * 0.09 + macroP * 0.06 + wearMod, 0.14, 0.98);
           #endif`,
        );
    };
  };

  // Anisotropic 256×256 brushed-metal Normal & Roughness maps for brass, bronze & dark anodized bronze!
  const brushedMetalNorm = track(textures.get('brushed_normal', { repeat: [5, 5] }));
  const brushedMetalRough = track(textures.get('brushed_arm', { repeat: [5, 5] }));

  const bronze = track(
    new THREE.MeshPhysicalMaterial({
      color: '#a88248',
      normalMap: brushedMetalNorm,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: brushedMetalRough,
      metalness: 0.90,
      roughness: 0.28,
      clearcoat: 0.2,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.25,
    }),
  );
  const bronzeDark = track(
    new THREE.MeshStandardMaterial({
      color: '#3a3835',
      emissive: '#100f0e',
      emissiveIntensity: 0.45,
      metalness: 0.84,
      roughness: 0.44,
      envMapIntensity: 1.0,
    }),
  );
  bronzeDark.userData.skipAutoPbr = true; // blackened and waxed: a grain map read as timber
  const brass = track(
    new THREE.MeshPhysicalMaterial({
      color: '#cfa660',
      normalMap: brushedMetalNorm,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughnessMap: brushedMetalRough,
      metalness: 0.94,
      roughness: 0.27,
      clearcoat: 0.20,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.30,
    }),
  );
  // Ultra-clear low-iron museum glazing — crystal clear with crisp whisper edge reflection (zero milky haze or sun-blob!)
  const glassLowIron = track(
    new THREE.MeshPhysicalMaterial({
      color: '#d8ecef',
      transparent: true,
      opacity: 0.018,
      roughness: 0.008,
      metalness: 0.0,
      clearcoat: 0.0,
      reflectivity: 0.08,
      depthWrite: false,
      envMapIntensity: 0.06,
      side: THREE.DoubleSide,
    }),
  );
  const glassSkylight = track(
    new THREE.MeshPhysicalMaterial({
      color: '#dce9f2',
      transparent: true,
      opacity: 0.22,
      roughness: 0.18,
      metalness: 0.0,
      emissive: '#cfe0ee',
      emissiveIntensity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const cofferedConcrete = track(
    new THREE.MeshStandardMaterial({
      ...pbr('concrete', 3.5, 2),
      color: '#d5cbb9',
      normalScale: new THREE.Vector2(0.78, 0.78),
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.42,
      side: THREE.DoubleSide,
    }),
  );
  const louverOak = track(
    new THREE.MeshStandardMaterial({
      color: '#7b7467',
      ...relief('oak', 1.5, 1),
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughness: 0.74,
      metalness: 0.02,
      envMapIntensity: 0.42,
    }),
  );
  const gravel = track(
    new THREE.MeshStandardMaterial({
      ...pbr('pebbles', 5.5, 6.5),
      color: '#8d8472',
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
  );
  const pebbleBed = track(
    new THREE.MeshStandardMaterial({
      ...pbr('pebbles', 3.5, 3.5),
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.62,
      metalness: 0.04,
    }),
  );
  const boulderStone = track(
    new THREE.MeshStandardMaterial({
      ...pbr('basalt', 2.2, 2.2),
      color: '#9a9e96',
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  const barkOlive = track(
    new THREE.MeshStandardMaterial({
      ...pbr('bark', 2, 4),
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  const barkBirch = track(
    new THREE.MeshStandardMaterial({
      ...pbr('birch', 1.0, 1.0),
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.82,
      metalness: 0.0,
      vertexColors: true, // dark young twigs
    }),
  );
  // The scan darkens towards its foot; mirrored and cropped it repeats without rings
  barkBirch.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBark;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBark = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBark;
        float barkNoise( vec2 p ) { return sin( p.x * 5.1 + sin( p.y * 2.3 ) * 1.7 ) * sin( p.y * 3.7 + sin( p.x * 3.1 ) * 1.3 ); }
        vec2 barkUv( vec2 uv ) { return vec2( uv.x, 0.20 + 0.79 * abs( fract( uv.y * 0.5 ) * 2.0 - 1.0 ) ); }`)
      .replace('#include <map_fragment>', `diffuseColor.rgb *= pow( texture2D( map, barkUv( vMapUv ) ).rgb, vec3( 1.25 ) );
        float a = atan( vBark.z, vBark.x );
        // Short lenticels, black cracked plates low on the trunk, a warm blush higher up
        float row = floor( vBark.y * 34.0 ), h = fract( sin( row * 91.7 ) * 4375.5 );
        float dash = smoothstep( 0.80, 0.95, sin( a * ( 2.0 + floor( h * 3.0 ) ) + h * 40.0 ) ) * step( 0.55, h ) * smoothstep( 0.5, 0.2, abs( fract( vBark.y * 34.0 ) - 0.5 ) );
        diffuseColor.rgb *= 1.0 - 0.55 * dash;
        float crack = smoothstep( 0.25, 0.75, barkNoise( vec2( a * 1.6, vBark.y * 2.6 ) ) + 0.75 - vBark.y * 0.55 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.050, 0.042, 0.036 ), crack * 0.86 );
        diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.93, 0.84, 0.75 ), smoothstep( -0.4, 0.7, barkNoise( vBark.xy * 1.3 + 4.0 ) ) );`)
      .replace('texture2D( normalMap, vNormalMapUv )', 'texture2D( normalMap, barkUv( vNormalMapUv ) )');
  };

  for (const m of [valserQuartzite, valserMonolith, travertine, travertineDark, travertineSmooth, travertineFloor, plasterWarm, plasterDark, oakParquet, oakBench, basaltFloor, basaltWall, cofferedConcrete, louverOak, gravel, pebbleBed, boulderStone, barkOlive, barkBirch]) {
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) track(t);
  }

  // Attach crisp multi-scale mineral micro-detail + macro-patina (+ wall-base contact patina on vertical walls!)
  attachMicroDetail(travertine, 14.0, 0.24, true);
  attachMicroDetail(travertineDark, 14.0, 0.24, true);
  attachMicroDetail(travertineSmooth, 12.0, 0.20, false);
  attachMicroDetail(travertineFloor, 18.0, 0.18, false, true);
  attachMicroDetail(valserQuartzite, 14.0, 0.28, true);
  attachMicroDetail(valserMonolith, 12.0, 0.26, false);
  attachMicroDetail(basaltFloor, 16.0, 0.22, false, true, 0.86);
  attachMicroDetail(basaltWall, 12.0, 0.26, true);
  attachMicroDetail(plasterWarm, 16.0, 0.20, true);
  attachMicroDetail(plasterDark, 16.0, 0.22, true);
  attachMicroDetail(cofferedConcrete, 14.0, 0.26, false);
  attachMicroDetail(oakParquet, 10.0, 0.14, false, true);

  return {
    travertine,
    travertineDark,
    travertineSmooth,
    travertineFloor,
    valserQuartzite,
    valserMonolith,
    plasterWarm,
    plasterDark,
    oakParquet,
    oakBench,
    oakFrame,
    basaltFloor,
    basaltWall,
    bronze,
    bronzeDark,
    brass,
    glassLowIron,
    glassSkylight,
    cofferedConcrete,
    louverOak,
    canvasNormal,
    contactShadowTex,
    iesLightWashTex,
    gravel,
    barkOlive,
    barkBirch,
    pebbleBed,
    boulderStone,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
