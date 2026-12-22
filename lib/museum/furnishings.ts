import * as THREE from 'three';
import { VITRINES, LECTERNS } from './architecture-spec.ts';
import type { MaterialLibrary } from './materials.ts';

export interface FurnishingsSystem {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

function makeLecternPageTexture(title: string, subtitle: string, dark: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = dark ? '#1c2027' : '#f4efe6';
  ctx.fillRect(0, 0, c.width, c.height);

  // Elegant spread spine crease
  const sg = ctx.createLinearGradient(246, 0, 266, 0);
  sg.addColorStop(0, 'rgba(0,0,0,0)');
  sg.addColorStop(0.5, dark ? 'rgba(0,0,0,0.45)' : 'rgba(40,35,28,0.16)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(246, 0, 20, c.height);

  // Left page: typographic header
  ctx.fillStyle = '#b49055';
  ctx.fillRect(36, 48, 48, 4);
  ctx.fillStyle = dark ? '#f5efe6' : '#1b1f1c';
  ctx.font = '500 28px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, 36, 98, 196);
  ctx.fillStyle = dark ? '#c2b39a' : '#5f5648';
  ctx.font = '400 14px Inter, Arial, sans-serif';
  ctx.fillText(subtitle, 36, 130, 196);

  // Simulated crisp body lines
  ctx.fillStyle = dark ? 'rgba(235,228,216,0.34)' : 'rgba(30,32,30,0.28)';
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(36, 174 + i * 18, 175 - (i % 3) * 28, 3);
  }

  // Right page: delicate architectural floorplan diagram plate
  ctx.strokeStyle = dark ? '#c4a165' : '#8a7e6e';
  ctx.lineWidth = 2;
  ctx.strokeRect(292, 58, 180, 180);
  ctx.beginPath();
  ctx.arc(382, 148, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(306, 114, 24, 68);
  ctx.strokeRect(434, 114, 24, 68);

  ctx.fillStyle = dark ? '#d2c09e' : '#5e5548';
  ctx.font = '500 12px Inter, Arial, sans-serif';
  ctx.fillText('GRUNDRISS · EG / MEZZANIN', 292, 266);
  ctx.fillStyle = dark ? 'rgba(235,228,216,0.30)' : 'rgba(30,32,30,0.24)';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(292, 286 + i * 16, 170 - (i % 2) * 35, 3);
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

  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const vitrineGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#e6f0f2',
      transparent: true,
      opacity: 0.04,
      roughness: 0.22,
      metalness: 0.0,
      reflectivity: 0.18,
      depthWrite: false,
      envMapIntensity: 0.12,
      side: THREE.DoubleSide,
    }),
  );

  const glowLensMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fff4df',
      emissive: '#ffdca8',
      emissiveIntensity: 1.05,
      roughness: 0.35,
    }),
  );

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

    const plinthGeo = track(new THREE.BoxGeometry(v.w, v.plinthH - 0.08, v.d));
    const plinth = new THREE.Mesh(plinthGeo, isDark ? mats.valserQuartzite : mats.travertineSmooth);
    plinth.position.y = 0.08 + (v.plinthH - 0.08) / 2;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const brassBandGeo = track(new THREE.BoxGeometry(v.w + 0.02, 0.035, v.d + 0.02));
    const brassBand = new THREE.Mesh(brassBandGeo, mats.brass);
    brassBand.position.y = v.plinthH + 0.015;
    g.add(brassBand);

    // Glass vitrine hood (skipGTAO = true so glass stays crystal-clear!)
    const hoodGeo = track(new THREE.BoxGeometry(v.w - 0.04, v.glassH, v.d - 0.04));
    const hood = new THREE.Mesh(hoodGeo, vitrineGlassMat);
    hood.position.y = v.plinthH + 0.03 + v.glassH / 2;
    hood.userData.skipGTAO = true;
    g.add(hood);

    // Fine blackened-bronze corner frame posts + top canopy cap with recessed micro-spotlight
    const postGeo = track(new THREE.BoxGeometry(0.028, v.glassH + 0.04, 0.028));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, mats.bronzeDark);
        post.position.set(sx * (v.w / 2 - 0.025), v.plinthH + 0.03 + v.glassH / 2, sz * (v.d / 2 - 0.025));
        g.add(post);
      }
    }
    const capGeo = track(new THREE.BoxGeometry(v.w, 0.075, v.d));
    const cap = new THREE.Mesh(capGeo, mats.bronzeDark);
    cap.position.y = v.plinthH + 0.03 + v.glassH + 0.035;
    cap.castShadow = true;
    g.add(cap);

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
    const riser = new THREE.Mesh(riserGeo, isDark ? mats.basaltWall : mats.travertineSmooth);
    riser.position.y = -0.06;
    artPivot.add(riser);

    if (v.artifact === 'crystal') {
      // Crisp specular crystal without heavy per-frame transmission pass!
      const cMat = track(new THREE.MeshPhysicalMaterial({
        color: '#d7eef5', transparent: true, opacity: 0.72, roughness: 0.08,
        metalness: 0.06, clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.8,
      }));
      for (const [ox, oz, h, rx, rz] of [[0, 0, 0.58, 0.06, -0.05], [0.12, 0.07, 0.36, -0.25, 0.28], [-0.11, 0.08, 0.32, 0.2, -0.32]]) {
        const crGeo = track(new THREE.CylinderGeometry(0.015, 0.075, h, 6));
        const cr = new THREE.Mesh(crGeo, cMat);
        cr.position.set(ox, h * 0.42, oz);
        cr.rotation.set(rx, ox * 4, rz);
        cr.userData.skipGTAO = true;
        artPivot.add(cr);
      }
    } else if (v.artifact === 'astrolabe') {
      const ringGeo1 = track(new THREE.TorusGeometry(0.28, 0.018, 12, 48));
      const ringGeo2 = track(new THREE.TorusGeometry(0.22, 0.014, 12, 48));
      const r1 = new THREE.Mesh(ringGeo1, mats.brass);
      const r2 = new THREE.Mesh(ringGeo2, mats.bronze);
      r1.position.y = 0.34;
      r2.position.y = 0.34;
      r2.rotation.y = Math.PI / 2;
      const coreGeo = track(new THREE.SphereGeometry(0.07, 24, 16));
      const core = new THREE.Mesh(coreGeo, mats.brass);
      core.position.y = 0.34;
      artPivot.add(r1, r2, core);
    } else if (v.artifact === 'vessel') {
      const pts = [
        new THREE.Vector2(0.08, 0.0), new THREE.Vector2(0.14, 0.08), new THREE.Vector2(0.20, 0.20),
        new THREE.Vector2(0.22, 0.30), new THREE.Vector2(0.19, 0.40), new THREE.Vector2(0.13, 0.50),
        new THREE.Vector2(0.085, 0.57), new THREE.Vector2(0.105, 0.62),
      ];
      const latheGeo = track(new THREE.LatheGeometry(pts, 64));
      const vessel = new THREE.Mesh(latheGeo, mats.valserQuartzite);
      const rimGeo = track(new THREE.TorusGeometry(0.105, 0.012, 10, 40));
      rimGeo.rotateX(Math.PI / 2);
      const rim = new THREE.Mesh(rimGeo, mats.brass);
      rim.position.y = 0.61;
      artPivot.add(vessel, rim);
    } else {
      const coilGeo = track(new THREE.TorusKnotGeometry(0.19, 0.048, 72, 14, 2, 3));
      const coil = new THREE.Mesh(coilGeo, mats.travertineSmooth);
      coil.position.y = 0.34;
      artPivot.add(coil);
    }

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

    const stemGeo = track(new THREE.BoxGeometry(0.075, 1.04, 0.075));
    const stem = new THREE.Mesh(stemGeo, mats.bronze);
    stem.position.y = 0.54;
    stem.castShadow = true;
    g.add(stem);

    const desk = new THREE.Group();
    desk.position.set(0, 1.06, 0.02);
    desk.rotation.x = -0.52;

    const trayGeo = track(new THREE.BoxGeometry(0.68, 0.035, 0.50));
    const tray = new THREE.Mesh(trayGeo, mats.bronze);
    desk.add(tray);

    const rimGeo = track(new THREE.BoxGeometry(0.68, 0.025, 0.025));
    const rim = new THREE.Mesh(rimGeo, mats.brass);
    rim.position.set(0, 0.025, 0.24);
    desk.add(rim);

    const pageTex = track(makeLecternPageTexture(lec.title, lec.subtitle, isDark));
    const pageGeo = track(new THREE.PlaneGeometry(0.60, 0.44));
    pageGeo.rotateX(-Math.PI / 2);
    const pageMat = track(
      new THREE.MeshStandardMaterial({
        map: pageTex,
        emissiveMap: pageTex,
        emissive: '#ffffff',
        emissiveIntensity: 0.09,
        roughness: 0.88,
      }),
    );
    const page = new THREE.Mesh(pageGeo, pageMat);
    page.position.y = 0.022;
    desk.add(page);

    g.add(desk);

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
