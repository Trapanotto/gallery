import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { PAINTING_SLOTS, SCULPTURES, DIMENSIONS, type PaintingSlot } from './architecture-spec.ts';
import type { MaterialLibrary } from './materials.ts';
import { swissSculpture } from '../swiss-sculptures.ts';
import { assetUrl } from '../assets.ts';

export interface ArtItem {
  id: string;
  category: number;
  title: string;
  src: string;
  thumb?: string;
  description?: string;
}

export interface MountedPainting {
  slot: PaintingSlot;
  art: ArtItem;
  mesh: THREE.Mesh; // raycastable canvas surface
  material: THREE.MeshStandardMaterial;
  loadedLevel: 'none' | 'thumb' | 'full';
}

export interface ArtworksSystem {
  group: THREE.Group;
  paintings: MountedPainting[];
  pickables: THREE.Object3D[];
  rotatingSculptures: THREE.Object3D[];
  updateProgressiveTextures: (playerPos: THREE.Vector3) => void;
  updateAnimations: (time: number) => void;
  getLoadedStats: () => { thumbs: number; full: number; total: number };
  dispose: () => void;
}

function makePlacardTexture(title: string, catalogCode: string, dark: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = dark ? '#1a1e25' : '#eae4d8';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = dark ? '#8d7854' : '#b4ac9e';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, c.width - 8, c.height - 8);

  ctx.fillStyle = dark ? '#d1be98' : '#585044';
  ctx.font = '600 24px Inter, Arial, sans-serif';
  ctx.fillText(catalogCode, 24, 50);

  ctx.fillStyle = dark ? '#f6f1e8' : '#181b19';
  ctx.font = '600 34px "Cormorant Garamond", Georgia, serif';
  // Simple two-line wrap for long titles
  const words = title.split(' ');
  let line = '';
  let y = 98;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > 460 && line) {
      ctx.fillText(line, 24, y);
      line = word;
      y += 38;
      if (y > 165) break;
    } else {
      line = test;
    }
  }
  if (line && y <= 170) ctx.fillText(line, 24, y);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export async function buildArtworksAndSculptures(
  renderer: THREE.WebGLRenderer,
  mats: MaterialLibrary,
  onProgress?: (pct: number) => void,
): Promise<ArtworksSystem> {
  const group = new THREE.Group();
  const paintings: MountedPainting[] = [];
  const pickables: THREE.Object3D[] = [];
  const rotatingSculptures: THREE.Object3D[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const manifestRes = await fetch(assetUrl('/art/manifest.json'));
  const manifest = (await manifestRes.json()) as ArtItem[];

  // Group manifest items by category preserving order
  const byCat = new Map<number, ArtItem[]>();
  for (const item of manifest) {
    if (!byCat.has(item.category)) byCat.set(item.category, []);
    byCat.get(item.category)!.push(item);
  }

  // Shared geometries for all 200 framed museum paintings
  const fw = DIMENSIONS.ART_FRAME_W;
  const fh = DIMENSIONS.ART_FRAME_H;
  const canvasGeo = new THREE.PlaneGeometry(fw, fh);
  const backingGeo = new THREE.BoxGeometry(fw + 0.16, fh + 0.16, 0.055);
  const frameTopBotGeo = new THREE.BoxGeometry(fw + 0.22, 0.065, 0.105);
  const frameSideGeo = new THREE.BoxGeometry(0.065, fh + 0.10, 0.105);
  const revealMat = new THREE.MeshStandardMaterial({ color: '#e9e2d4', roughness: 0.9 });
  const darkRevealMat = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.85 });
  const placardGeo = new THREE.PlaneGeometry(0.46, 0.175);
  disposables.push(canvasGeo, backingGeo, frameTopBotGeo, frameSideGeo, revealMat, darkRevealMat, placardGeo);

  const frameOakMat = mats.oakBench;
  const frameBronzeMat = mats.bronze;

  for (const slot of PAINTING_SLOTS) {
    const catList = byCat.get(slot.category) ?? [];
    const art = catList[slot.indexInCategory];
    if (!art) continue;

    const isDark = slot.wing === 'oneiric';
    const holder = new THREE.Group();
    holder.position.set(...slot.position);
    holder.rotation.y = Math.atan2(slot.normal[0], slot.normal[2]);

    // Recessed backing shadow-box panel + crisp wall contact AO margin
    const backing = new THREE.Mesh(backingGeo, isDark ? darkRevealMat : revealMat);
    backing.position.z = -0.028;
    backing.castShadow = true;
    backing.receiveShadow = true;
    holder.add(backing);

    // Subtle dark recessed rabbet border giving strong gallery wall grounding
    const frameShadowGeo = new THREE.BoxGeometry(fw + 0.25, fh + 0.25, 0.02);
    const frameShadowMat = new THREE.MeshBasicMaterial({ color: '#141518', transparent: true, opacity: isDark ? 0.45 : 0.22 });
    disposables.push(frameShadowGeo, frameShadowMat);
    const fShadow = new THREE.Mesh(frameShadowGeo, frameShadowMat);
    fShadow.position.z = -0.049;
    fShadow.userData.skipGTAO = true;
    holder.add(fShadow);

    // Subtle parabolic museum IES wall-wash light scallop descending over every painting bay
    const iesGeo = new THREE.PlaneGeometry(fw + 1.15, fh + 2.05);
    const iesMat = new THREE.MeshBasicMaterial({
      map: mats.iesLightWashTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: isDark ? 0.26 : 0.11,
      color: isDark ? '#ffd498' : '#fff0d4',
    });
    disposables.push(iesGeo, iesMat);
    const iesWash = new THREE.Mesh(iesGeo, iesMat);
    iesWash.position.set(0, 0.44, -0.042);
    iesWash.userData.skipGTAO = true;
    holder.add(iesWash);

    // Outer museum frame moulding (4 miter-style crisp beveled bars)
    const fMat = slot.frameStyle === 'oak' ? frameOakMat : frameBronzeMat;
    const top = new THREE.Mesh(frameTopBotGeo, fMat);
    top.position.set(0, fh / 2 + 0.08, 0.008);
    const bot = new THREE.Mesh(frameTopBotGeo, fMat);
    bot.position.set(0, -fh / 2 - 0.08, 0.008);
    const left = new THREE.Mesh(frameSideGeo, fMat);
    left.position.set(-fw / 2 - 0.08, 0, 0.008);
    const right = new THREE.Mesh(frameSideGeo, fMat);
    right.position.set(fw / 2 + 0.08, 0, 0.008);
    holder.add(top, bot, left, right);

    // Canvas material with subtle stretched linen normal map
    const canvasMat = new THREE.MeshStandardMaterial({
      color: isDark ? '#4a4d54' : '#c8c3b8',
      roughness: 0.78,
      metalness: 0.0,
      normalMap: mats.canvasNormal,
      normalScale: new THREE.Vector2(0.16, 0.16),
      emissive: '#000000',
      emissiveIntensity: isDark ? 0.14 : 0.06,
    });
    disposables.push(canvasMat);

    const canvasMesh = new THREE.Mesh(canvasGeo, canvasMat);
    canvasMesh.position.z = 0.004;
    canvasMesh.userData.art = art;
    canvasMesh.userData.slot = slot;
    holder.add(canvasMesh);

    // Museum wall placard centered CLEANLY BELOW each frame (ZERO clipping against neighbor frames!)
    const pTex = makePlacardTexture(
      art.title,
      `KT-${String(slot.category + 1).padStart(2, '0')}.${String(slot.indexInCategory + 1).padStart(2, '0')}`,
      isDark,
    );
    disposables.push(pTex);
    const pMat = new THREE.MeshBasicMaterial({ map: pTex });
    disposables.push(pMat);
    const placard = new THREE.Mesh(placardGeo, pMat);
    placard.position.set(0, -fh / 2 - 0.27, -0.04);
    placard.userData.skipGTAO = true;
    holder.add(placard);

    group.add(holder);
    paintings.push({ slot, art, mesh: canvasMesh, material: canvasMat, loadedLevel: 'none' });
    pickables.push(canvasMesh);
  }

  onProgress?.(45);

  // Load & mount all 6 real GLB sculptures + curated procedural sculptures on honed pedestals
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const loadPromises = SCULPTURES.map(async (spec) => {
    const scGroup = new THREE.Group();
    scGroup.position.set(spec.x, spec.y, spec.z);

    // Pedestal (if grounded)
    if (spec.pedestalH > 0) {
      const pMat =
        spec.pedestalStyle === 'basalt'
          ? mats.basaltWall
          : spec.pedestalStyle === 'marble'
            ? mats.travertineSmooth
            : mats.travertineSmooth;
      const pedGeo = new THREE.CylinderGeometry(spec.pedestalR * 0.96, spec.pedestalR, spec.pedestalH, 64);
      disposables.push(pedGeo);
      const ped = new THREE.Mesh(pedGeo, pMat);
      ped.position.y = spec.pedestalH / 2;
      ped.castShadow = true;
      ped.receiveShadow = true;
      scGroup.add(ped);

      // Subtle brass base & top collar
      const collarGeo = new THREE.TorusGeometry(spec.pedestalR * 0.97, 0.022, 8, 32);
      collarGeo.rotateX(Math.PI / 2);
      disposables.push(collarGeo);
      const cTop = new THREE.Mesh(collarGeo, mats.brass);
      cTop.position.y = spec.pedestalH;
      const cBot = new THREE.Mesh(collarGeo, mats.brass);
      cBot.position.y = 0.02;
      scGroup.add(cTop, cBot);

      // Grounding contact shadow under pedestal
      const csGeo = new THREE.PlaneGeometry(spec.pedestalR * 3.1, spec.pedestalR * 3.1);
      csGeo.rotateX(-Math.PI / 2);
      const csMat = new THREE.MeshBasicMaterial({
        map: mats.contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      });
      disposables.push(csGeo, csMat);
      const cs = new THREE.Mesh(csGeo, csMat);
      cs.position.y = 0.008;
      scGroup.add(cs);
    }

    const mountPivot = new THREE.Group();
    mountPivot.position.y = spec.pedestalH;
    scGroup.add(mountPivot);

    try {
      let modelRoot: THREE.Object3D;
      if (spec.id === 'hero-glacial') {
        // Bespoke museum-grade Rotunda Centerpiece: interlocking brushed bronze armillary torus rings
        // orbiting a suspended honed alabaster sphere above a fluted Nero Assoluto monolith!
        const hero = new THREE.Group();
        const baseMonoGeo = new THREE.CylinderGeometry(0.42, 0.56, 0.72, 48);
        const baseMono = new THREE.Mesh(baseMonoGeo, mats.basaltWall);
        baseMono.position.y = 0.36;
        const neckGeo = new THREE.CylinderGeometry(0.14, 0.24, 0.48, 32);
        const neck = new THREE.Mesh(neckGeo, mats.brass);
        neck.position.y = 0.88;
        const coreGeo = new THREE.SphereGeometry(0.52, 48, 32);
        const coreMat = mats.travertineSmooth.clone();
        coreMat.roughness = 0.34;
        coreMat.color.set('#f0ebe1');
        const core = new THREE.Mesh(coreGeo, coreMat);
        core.position.y = 1.88;

        const r1Geo = new THREE.TorusGeometry(0.92, 0.048, 18, 84);
        const r1 = new THREE.Mesh(r1Geo, mats.bronze);
        r1.position.y = 1.88;
        r1.rotation.set(0.52, 0.35, 0.18);

        const r2Geo = new THREE.TorusGeometry(1.16, 0.036, 18, 96);
        const r2 = new THREE.Mesh(r2Geo, mats.brass);
        r2.position.y = 1.88;
        r2.rotation.set(-0.68, 0.92, 0.42);

        const r3Geo = new THREE.TorusGeometry(1.38, 0.024, 16, 96);
        const r3 = new THREE.Mesh(r3Geo, mats.bronzeDark);
        r3.position.y = 1.88;
        r3.rotation.set(1.12, -0.45, 0.28);

        // Delicate meridian pin nodes connecting rings subtly
        const nodeGeo = new THREE.SphereGeometry(0.068, 24, 16);
        for (const a of [0, Math.PI]) {
          const n = new THREE.Mesh(nodeGeo, mats.brass);
          n.position.set(Math.cos(a) * 1.16, 1.88 + Math.sin(a * 0.5) * 0.1, Math.sin(a) * 0.55);
          hero.add(n);
        }

        disposables.push(baseMonoGeo, neckGeo, coreGeo, coreMat, r1Geo, r2Geo, r3Geo, nodeGeo);
        hero.add(baseMono, neck, core, r1, r2, r3);
        modelRoot = hero;
      } else if (spec.kind === 'glb' && spec.url) {
        const gltf = await loader.loadAsync(assetUrl(spec.url));
        modelRoot = gltf.scene;
      } else {
        modelRoot = swissSculpture(spec.proceduralCategory ?? 0);
      }

      // Normalize height & ground bottom flush on pedestal
      const box = new THREE.Box3().setFromObject(modelRoot);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.y, 0.001);
      const scale = spec.targetHeight / maxDim;
      modelRoot.scale.setScalar(scale);
      const scaledBox = new THREE.Box3().setFromObject(modelRoot);
      const center = scaledBox.getCenter(new THREE.Vector3());
      modelRoot.position.x -= center.x;
      modelRoot.position.z -= center.z;
      modelRoot.position.y -= scaledBox.min.y;

      modelRoot.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) {
            if (m instanceof THREE.MeshStandardMaterial) {
              m.envMapIntensity = 1.25;
            }
          }
        }
      });

      mountPivot.add(modelRoot);
      // Orient key & clock sculptures toward main approach sightline and preserve base rotation during turntable animation
      let baseRotY = 0;
      if (spec.id === 'apse-key') baseRotY = Math.PI * 0.5;
      else if (spec.id === 'oneiric-clock') baseRotY = -Math.PI * 0.62;
      else if (spec.id === 'hero-glacial') baseRotY = Math.PI * 0.14;
      mountPivot.rotation.y = baseRotY;
      mountPivot.userData.baseRotY = baseRotY;
      if (spec.rotate) rotatingSculptures.push(mountPivot);
    } catch (err) {
      // Fallback sculpted bronze ring if any external GLB fails
      console.warn(`Could not load sculpture ${spec.id}:`, err);
      const fallback = new THREE.Mesh(new THREE.TorusKnotGeometry(0.42, 0.12, 64, 14), mats.bronze);
      fallback.position.y = spec.targetHeight * 0.5;
      mountPivot.add(fallback);
      if (spec.rotate) rotatingSculptures.push(mountPivot);
    }

    group.add(scGroup);
  });

  await Promise.all(loadPromises);
  onProgress?.(80);

  // Progressive texture loader with fast concurrency so walls are richly populated immediately
  const texLoader = new THREE.TextureLoader();
  let inFlight = 0;
  const maxConcurrent = 14;
  const pendingSet = new Set<string>();
  let thumbsCount = 0;
  let fullCount = 0;

  const loadTextureForPainting = (mp: MountedPainting, target: 'thumb' | 'full') => {
    const key = `${mp.art.id}:${target}`;
    if (pendingSet.has(key)) return;
    if (target === 'thumb' && mp.loadedLevel !== 'none') return;
    if (target === 'full' && mp.loadedLevel === 'full') return;

    const url = target === 'thumb' && mp.art.thumb ? assetUrl(mp.art.thumb) : assetUrl(mp.art.src);
    pendingSet.add(key);
    inFlight++;

    texLoader.load(
      url,
      (tex) => {
        inFlight--;
        pendingSet.delete(key);
        if (target === 'thumb' && mp.loadedLevel === 'full') {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = target === 'full' ? aniso : Math.min(4, aniso);
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;

        const oldMap = mp.material.map;
        mp.material.map = tex;
        mp.material.emissiveMap = tex;
        mp.material.color.set('#f0ede7');
        mp.material.emissive.set('#ffffff');
        mp.material.emissiveIntensity = mp.slot.wing === 'oneiric' ? 0.16 : 0.055;
        mp.material.needsUpdate = true;
        if (oldMap) oldMap.dispose();

        if (target === 'thumb' && mp.loadedLevel === 'none') thumbsCount++;
        if (target === 'full' && mp.loadedLevel !== 'full') {
          if (mp.loadedLevel === 'thumb') thumbsCount = Math.max(0, thumbsCount - 1);
          fullCount++;
        }
        mp.loadedLevel = target;
      },
      undefined,
      () => {
        inFlight--;
        pendingSet.delete(key);
      },
    );
  };

  let lastUpdateMs = 0;
  const updateProgressiveTextures = (playerPos: THREE.Vector3) => {
    const now = performance.now();
    if (now - lastUpdateMs < 140 && thumbsCount + fullCount > 36) return;
    lastUpdateMs = now;
    if (inFlight >= maxConcurrent) return;

    // Sort paintings by distance to visitor; prioritize full-res nearby, thumbs everywhere else
    const candidates = paintings
      .map((mp) => {
        const dx = mp.slot.position[0] - playerPos.x;
        const dy = mp.slot.position[1] - playerPos.y;
        const dz = mp.slot.position[2] - playerPos.z;
        const dist = Math.hypot(dx, dy * 1.8, dz);
        return { mp, dist };
      })
      .sort((a, b) => a.dist - b.dist);

    for (const { mp, dist } of candidates) {
      if (inFlight >= maxConcurrent) break;
      if (mp.loadedLevel === 'none') {
        loadTextureForPainting(mp, dist < 18 ? 'full' : 'thumb');
      } else if (mp.loadedLevel === 'thumb' && dist < 24) {
        loadTextureForPainting(mp, 'full');
      }
    }
  };

  // Kick off initial fast thumbnail wave around visible entrance
  updateProgressiveTextures(new THREE.Vector3(-24, 1.7, 0));

  return {
    group,
    paintings,
    pickables,
    rotatingSculptures,
    updateProgressiveTextures,
    updateAnimations: (time: number) => {
      for (let i = 0; i < rotatingSculptures.length; i++) {
        const sc = rotatingSculptures[i];
        const base = (sc.userData.baseRotY as number | undefined) ?? 0;
        sc.rotation.y = base + time * (0.09 + (i % 3) * 0.02);
      }
    },
    getLoadedStats: () => ({ thumbs: thumbsCount, full: fullCount, total: paintings.length }),
    dispose: () => {
      for (const mp of paintings) {
        mp.material.map?.dispose();
      }
      disposables.forEach((d) => d.dispose());
    },
  };
}
