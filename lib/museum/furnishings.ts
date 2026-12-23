import * as THREE from 'three';
import { VITRINES, LECTERNS } from './architecture-spec.ts';
import { loadPHModel } from './ph-models.ts';
import type { MaterialLibrary } from './materials.ts';
import type { InteractiveTarget } from './sanctuary.ts';

export interface FurnishingsSystem {
  group: THREE.Group;
  interactables: InteractiveTarget[];
  setCatalogCallback: (cb: (catalogId: string) => void) => void;
  update: (time: number) => void;
  dispose: () => void;
}

function makeLecternPageTexture(title: string, subtitle: string, dark: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = dark ? '#1c2027' : '#e2dacb';
  ctx.fillRect(0, 0, c.width, c.height);

  // Elegant spread spine crease
  const sg = ctx.createLinearGradient(246, 0, 266, 0);
  sg.addColorStop(0, 'rgba(0,0,0,0)');
  sg.addColorStop(0.5, dark ? 'rgba(0,0,0,0.45)' : 'rgba(40,35,28,0.16)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(246, 0, 20, c.height);

  // Left page: typographic header
  ctx.fillStyle = '#9b7438';
  ctx.fillRect(36, 48, 56, 5);
  ctx.fillStyle = dark ? '#f5efe6' : '#161916';
  ctx.font = '600 30px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, 36, 98, 198);
  ctx.fillStyle = dark ? '#c2b39a' : '#3e362a';
  ctx.font = '500 15px Inter, Arial, sans-serif';
  ctx.fillText(subtitle, 36, 130, 198);

  // Simulated crisp body lines
  ctx.fillStyle = dark ? 'rgba(235,228,216,0.42)' : 'rgba(24,26,24,0.52)';
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(36, 174 + i * 18, 175 - (i % 3) * 28, 3.5);
  }

  // Right page: crisp architectural floorplan diagram plate
  ctx.strokeStyle = dark ? '#c4a165' : '#4a4134';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(292, 58, 180, 180);
  ctx.beginPath();
  ctx.arc(382, 148, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(306, 114, 24, 68);
  ctx.strokeRect(434, 114, 24, 68);

  ctx.fillStyle = dark ? '#d2c09e' : '#3b3328';
  ctx.font = '600 12px Inter, Arial, sans-serif';
  ctx.fillText('GRUNDRISS · EG / MEZZANIN', 292, 266);
  ctx.fillStyle = dark ? 'rgba(235,228,216,0.36)' : 'rgba(24,26,24,0.44)';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(292, 286 + i * 16, 170 - (i % 2) * 35, 3.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeVitrineLabelTexture(label: string, dark: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = dark ? '#161920' : '#ebe4d8';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#b49055';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, c.width - 6, c.height - 6);
  ctx.fillStyle = dark ? '#f4efe6' : '#1f2321';
  ctx.font = '500 28px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, c.width / 2, c.height / 2 + 2, 480);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createMuseumFurnishings(mats: MaterialLibrary): FurnishingsSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const animatedArtifacts: THREE.Object3D[] = [];
  const interactables: InteractiveTarget[] = [];
  let onOpenCatalog: ((catalogId: string) => void) | null = null;

  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const vitrineGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#a8d8d2',
      transparent: true,
      opacity: 0.025,
      roughness: 0.05,
      metalness: 0.08,
      clearcoat: 0.4,
      clearcoatRoughness: 0.06,
      reflectivity: 0.72,
      depthWrite: false,
      envMapIntensity: 0.55,
      side: THREE.FrontSide,
    }),
  );

  const glowLensMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffecc8',
      emissive: '#ffcf86',
      emissiveIntensity: 0.72,
      roughness: 0.42,
    }),
  );

  // Dedicated 512x512 procedural honed Swiss slate-limestone grain for close-up vitrine plinths!
  const plCan = document.createElement('canvas');
  plCan.width = plCan.height = 512;
  const plCtx = plCan.getContext('2d')!;
  plCtx.fillStyle = '#4a525e';
  plCtx.fillRect(0, 0, 512, 512);
  let pSeed = 4219;
  const pRand = () => { pSeed = (pSeed * 16807) % 2147483647; return (pSeed - 1) / 2147483646; };
  // Broad soft cloudy limestone mineral mottling (reduces artificial horizontal banding!)
  for (let i = 0; i < 65; i++) {
    const cx = pRand() * 512;
    const cy = pRand() * 512;
    const rad = 42 + pRand() * 96;
    const g = plCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    const bright = pRand() > 0.48;
    g.addColorStop(0, bright ? 'rgba(138,148,162,0.11)' : 'rgba(26,30,36,0.13)');
    g.addColorStop(1, 'rgba(74,82,94,0.0)');
    plCtx.fillStyle = g;
    plCtx.fillRect(0, 0, 512, 512);
  }
  for (let i = 0; i < 420; i++) {
    const y = pRand() * 512;
    const h = 1 + pRand() * 6;
    const light = pRand() > 0.45;
    plCtx.fillStyle = light ? `rgba(182,190,202,${0.018 + pRand() * 0.036})` : `rgba(28,32,38,${0.022 + pRand() * 0.05})`;
    plCtx.fillRect(0, y, 512, h);
  }
  for (let i = 0; i < 3600; i++) {
    const fx = pRand() * 512;
    const fy = pRand() * 512;
    const dark = pRand() > 0.46;
    plCtx.fillStyle = dark ? 'rgba(20,24,30,0.22)' : 'rgba(210,218,228,0.18)';
    plCtx.fillRect(fx, fy, 1.5 + pRand() * 3.5, 1 + pRand() * 2);
  }
  const plImg = plCtx.getImageData(0, 0, 512, 512).data;
  const plNCan = document.createElement('canvas');
  plNCan.width = plNCan.height = 512;
  const plNCtx = plNCan.getContext('2d')!;
  const plNImg = plNCtx.createImageData(512, 512);
  const plND = plNImg.data;
  const sPl = (x: number, y: number) => plImg[((y & 511) * 512 + (x & 511)) * 4] / 255;
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const gx = (sPl(x + 1, y) - sPl(x - 1, y)) * 2.8;
      const gy = (sPl(x, y + 1) - sPl(x, y - 1)) * 2.8;
      const inv = 1 / Math.hypot(gx, gy, 1);
      const idx = (y * 512 + x) * 4;
      plND[idx] = Math.round((-gx * inv * 0.5 + 0.5) * 255);
      plND[idx + 1] = Math.round((-gy * inv * 0.5 + 0.5) * 255);
      plND[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      plND[idx + 3] = 255;
    }
  }
  plNCtx.putImageData(plNImg, 0, 0);
  const plinthTex = track(new THREE.CanvasTexture(plCan));
  plinthTex.colorSpace = THREE.SRGBColorSpace;
  plinthTex.wrapS = plinthTex.wrapT = THREE.RepeatWrapping;
  plinthTex.anisotropy = 4;
  const plinthNorm = track(new THREE.CanvasTexture(plNCan));
  plinthNorm.wrapS = plinthNorm.wrapT = THREE.RepeatWrapping;
  plinthNorm.anisotropy = 4;
  const darkPlinthMat = track(new THREE.MeshStandardMaterial({
    map: plinthTex,
    normalMap: plinthNorm,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: '#9aa2ae',
    roughness: 0.72,
    metalness: 0.04,
    envMapIntensity: 0.42,
  }));
  const vitrineCapMat = track(mats.bronzeDark.clone());
  vitrineCapMat.color.set('#454850');
  vitrineCapMat.emissive.set('#1a1c22');
  vitrineCapMat.emissiveIntensity = 0.56;

  // 1. Illuminated Low-Iron Glass Display Vitrines
  for (const v of VITRINES) {
    const isDark = v.wing === 'oneiric';
    const g = new THREE.Group();
    g.position.set(v.x, v.y, v.z);

    // Honed base plinth + recessed dark toe-kick + brass collar
    const toeGeo = track(new THREE.BoxGeometry(v.w - 0.12, 0.08, v.d - 0.12));
    const toe = new THREE.Mesh(toeGeo, mats.bronzeDark);
    toe.position.y = 0.04;
    g.add(toe);

    // Slim brushed-brass proud floor kickplate collar & seamless slate-marble plinth
    const kickGeo = track(new THREE.BoxGeometry(v.w + 0.015, 0.045, v.d + 0.015));
    const kick = new THREE.Mesh(kickGeo, mats.brass);
    kick.position.y = 0.025;
    g.add(kick);

    const plinthGeo = track(new THREE.BoxGeometry(v.w, v.plinthH - 0.095, v.d));
    const plinth = new THREE.Mesh(plinthGeo, isDark ? darkPlinthMat : mats.travertineSmooth);
    plinth.position.y = 0.095 + (v.plinthH - 0.095) / 2;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const brassBandGeo = track(new THREE.BoxGeometry(v.w + 0.025, 0.036, v.d + 0.025));
    const brassBand = new THREE.Mesh(brassBandGeo, mats.brass);
    brassBand.position.y = v.plinthH + 0.015;
    g.add(brassBand);

    // Recessed bronze deck seating glass hood crisply (eliminates lower front hairline bleed!)
    const deckGeo = track(new THREE.BoxGeometry(v.w - 0.05, 0.022, v.d - 0.05));
    const deck = new THREE.Mesh(deckGeo, mats.bronzeDark);
    deck.position.y = v.plinthH + 0.038;
    g.add(deck);

    // Glass vitrine hood (skipGTAO = true so glass stays crystal-clear!)
    const hoodGeo = track(new THREE.BoxGeometry(v.w - 0.04, v.glassH, v.d - 0.04));
    const hood = new THREE.Mesh(hoodGeo, vitrineGlassMat);
    hood.position.y = v.plinthH + 0.03 + v.glassH / 2;
    hood.userData.skipGTAO = true;
    g.add(hood);

    // Fine blackened-bronze corner frame posts + top/bottom glass perimeter rails + canopy cap
    const postGeo = track(new THREE.BoxGeometry(0.024, v.glassH + 0.04, 0.024));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, mats.bronzeDark);
        post.position.set(sx * (v.w / 2 - 0.025), v.plinthH + 0.03 + v.glassH / 2, sz * (v.d / 2 - 0.025));
        g.add(post);
      }
    }
    const railXGeo = track(new THREE.BoxGeometry(v.w - 0.02, 0.022, 0.028));
    const railZGeo = track(new THREE.BoxGeometry(0.028, 0.022, v.d - 0.02));
    for (const ry of [v.plinthH + 0.055, v.plinthH + 0.02 + v.glassH]) {
      for (const sz of [-1, 1]) {
        const rx = new THREE.Mesh(railXGeo, mats.bronzeDark);
        rx.position.set(0, ry, sz * (v.d / 2 - 0.025));
        g.add(rx);
      }
      for (const sx of [-1, 1]) {
        const rz = new THREE.Mesh(railZGeo, mats.bronzeDark);
        rz.position.set(sx * (v.w / 2 - 0.025), ry, 0);
        g.add(rz);
      }
    }
    const capGeo = track(new THREE.BoxGeometry(v.w, 0.075, v.d));
    const cap = new THREE.Mesh(capGeo, vitrineCapMat);
    cap.position.y = v.plinthH + 0.03 + v.glassH + 0.035;
    cap.castShadow = true;
    g.add(cap);

    const bezelGeo = track(new THREE.RingGeometry(0.11, 0.145, 24));
    bezelGeo.rotateX(Math.PI / 2);
    const bezel = new THREE.Mesh(bezelGeo, mats.brass);
    bezel.position.y = v.plinthH + 0.02 + v.glassH - 0.004;
    g.add(bezel);
    const lensGeo = track(new THREE.CircleGeometry(0.11, 20));
    lensGeo.rotateX(Math.PI / 2);
    const lens = new THREE.Mesh(lensGeo, glowLensMat);
    lens.position.y = v.plinthH + 0.02 + v.glassH - 0.005;
    lens.userData.skipGTAO = true;
    g.add(lens);

    // Engraved brass vitrine label on front plinth face
    const lTex = track(makeVitrineLabelTexture(v.label, isDark));
    const lGeo = track(new THREE.PlaneGeometry(0.76, 0.14));
    const lMat = track(new THREE.MeshBasicMaterial({ map: lTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const label = new THREE.Mesh(lGeo, lMat);
    label.position.set(0, v.plinthH - 0.18, v.d / 2 + 0.012);
    label.userData.skipGTAO = true;
    g.add(label);

    // Contact shadow decal on floor
    const csGeo = track(new THREE.PlaneGeometry(v.w + 1.0, v.d + 1.0));
    csGeo.rotateX(-Math.PI / 2);
    const csMat = track(new THREE.MeshBasicMaterial({
      map: mats.contactShadowTex, transparent: true, depthWrite: false, opacity: 0.72,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    const cs = new THREE.Mesh(csGeo, csMat);
    cs.position.y = 0.014;
    cs.userData.skipGTAO = true;
    g.add(cs);

    // Curated miniature museum artifact inside each vitrine
    const artPivot = new THREE.Group();
    artPivot.position.y = v.plinthH + 0.16;
    const riserGeo = track(new THREE.CylinderGeometry(0.24, 0.27, 0.12, 32));
    const riser = new THREE.Mesh(riserGeo, isDark ? mats.bronzeDark : mats.travertineSmooth);
    riser.position.y = -0.06;
    artPivot.add(riser);
    // Radial contact-shadow decal right beneath artifact foot grounding it solidly!
    const footCsGeo = track(new THREE.PlaneGeometry(0.42, 0.42));
    footCsGeo.rotateX(-Math.PI / 2);
    const footCsMat = track(new THREE.MeshBasicMaterial({
      map: mats.contactShadowTex, transparent: true, depthWrite: false, opacity: 0.85,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    const footCs = new THREE.Mesh(footCsGeo, footCsMat);
    footCs.position.y = 0.004;
    footCs.userData.skipGTAO = true;
    artPivot.add(footCs);

    const placeholder = new THREE.Group();
    artPivot.add(placeholder);
    const phId = v.artifact === 'vessel'
      ? 'brass_vase_01'
      : v.artifact === 'astrolabe'
        ? 'antique_ceramic_vase_01'
        : v.artifact === 'crystal'
          ? 'ceramic_vase_01'
          : 'bronze_whale_statue';
    const isCeramic = phId === 'antique_ceramic_vase_01' || phId === 'ceramic_vase_01';
    loadPHModel(phId, {
      targetHeight: phId === 'bronze_whale_statue' ? 0.56 : 0.68,
      castShadow: true,
      ...(isCeramic ? {
        materialOverride: (m: THREE.MeshStandardMaterial) => new THREE.MeshPhysicalMaterial({
          map: m.map,
          normalMap: m.normalMap,
          roughnessMap: m.roughnessMap,
          color: m.color,
          roughness: 0.16,
          metalness: 0.04,
          clearcoat: 0.95,
          clearcoatRoughness: 0.07,
          envMapIntensity: 1.2,
        }),
      } : {}),
    })
      .then((mdl) => {
        placeholder.add(mdl);
      })
      .catch(() => {});

    g.add(artPivot);
    animatedArtifacts.push(artPivot);
    group.add(g);
  }

  // 2. Illuminated Exhibition Catalog Reading Lecterns (Katalog-Pulte)
  for (const lec of LECTERNS) {
    const isDark = lec.wing === 'oneiric';
    const g = new THREE.Group();
    g.position.set(lec.x, lec.y, lec.z);
    g.rotation.y = lec.rotY;

    const baseGeo = track(new THREE.CylinderGeometry(0.26, 0.30, 0.045, 36));
    const base = new THREE.Mesh(baseGeo, mats.bronze);
    base.position.y = 0.022;
    g.add(base);

    const stemGeo = track(new THREE.BoxGeometry(0.075, 0.96, 0.075));
    const stem = new THREE.Mesh(stemGeo, mats.bronze);
    stem.position.y = 0.50;
    stem.castShadow = true;
    g.add(stem);

    const desk = new THREE.Group();
    desk.position.set(0, 1.06, 0.02);
    desk.rotation.x = -0.52;

    const trayGeo = track(new THREE.BoxGeometry(0.68, 0.035, 0.50));
    const tray = new THREE.Mesh(trayGeo, mats.bronze);
    desk.add(tray);

    const rimGeo = track(new THREE.BoxGeometry(0.68, 0.014, 0.018));
    const rim = new THREE.Mesh(rimGeo, mats.brass);
    rim.position.set(0, 0.008, 0.258);
    desk.add(rim);

    const pageTex = track(makeLecternPageTexture(lec.title, lec.subtitle, isDark));
    const pageGeo = track(new THREE.PlaneGeometry(0.60, 0.44));
    pageGeo.rotateX(-Math.PI / 2);
    pageGeo.rotateY(Math.PI); // Orient spread right-side-up toward viewer!
    const pageMat = track(
      new THREE.MeshStandardMaterial({
        map: pageTex,
        color: '#e8e1d5',
        emissiveIntensity: 0.0,
        roughness: 0.96,
        envMapIntensity: 0.10,
      }),
    );
    const page = new THREE.Mesh(pageGeo, pageMat);
    page.position.y = 0.022;
    desk.add(page);

    g.add(desk);

    const hitGeo = track(new THREE.BoxGeometry(0.86, 0.55, 0.72));
    const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.position.set(0, 1.15, 0.02);
    hit.userData.skipGTAO = true;
    hit.userData.skipReflector = true;
    g.add(hit);
    interactables.push({
      id: `catalog-${lec.wing}`,
      mesh: hit,
      title: lec.title,
      getLabel: () => 'Katalog aufschlagen',
      maxDist: 4.6,
      onInteract: () => onOpenCatalog?.(lec.wing),
    });

    const csGeo = track(new THREE.PlaneGeometry(0.95, 0.95));
    csGeo.rotateX(-Math.PI / 2);
    const csMat = track(new THREE.MeshBasicMaterial({
      map: mats.contactShadowTex, transparent: true, depthWrite: false, opacity: 0.65,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    const cs = new THREE.Mesh(csGeo, csMat);
    cs.position.y = 0.014;
    cs.userData.skipGTAO = true;
    g.add(cs);

    group.add(g);
  }

  return {
    group,
    interactables,
    setCatalogCallback: (cb) => { onOpenCatalog = cb; },
    update: (time: number) => {
      for (let i = 0; i < animatedArtifacts.length; i++) {
        animatedArtifacts[i].rotation.y = time * (0.22 + (i % 2) * 0.06);
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
