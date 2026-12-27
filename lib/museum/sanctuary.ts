import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { registerMirror } from './mirrors.ts';
import { createWCFlush } from '../wc-flush.ts';
import { loadPHModel } from './ph-models.ts';
import type { MaterialLibrary } from './materials.ts';
import type { SoundEffectKind } from './audio.ts';

export interface InteractiveTarget {
  id: string;
  mesh: THREE.Object3D;
  title: string;
  getLabel: () => string;
  maxDist?: number;
  onInteract: () => void;
}

export interface SanctuaryState {
  wcOpen: boolean;
  vaultOpen: boolean;
  vaultDiscovered: boolean;
  pedestalY: number;
}

export interface SanctuarySystem {
  group: THREE.Group;
  interactables: InteractiveTarget[];
  getState: () => SanctuaryState;
  setCallbacks: (cbs: { onSfx?: (k: SoundEffectKind) => void; onVaultDiscovered?: () => void }) => void;
  setMirrorConfig: (size: number, interval: number) => void;
  update: (dt: number, time: number, playerPos: THREE.Vector3) => void;
  dispose: () => void;
}

function makeBrassSign(kicker: string, title: string, dark = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = dark ? '#1a1b1f' : '#ebe4d8';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#c4a062';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, c.width - 8, c.height - 8);
  ctx.fillStyle = '#d3b67c';
  ctx.font = '600 18px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(kicker.toUpperCase(), c.width / 2, 54);
  ctx.fillStyle = dark ? '#f6f1e8' : '#1b1f1c';
  ctx.font = '500 42px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, c.width / 2, 114);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Builds two monumental side sanctuaries flanking the Grand Entry Portico:
 *  - EAST: WC-Monument "Thronsaal" (Valser Quartzite & gold halo dome, animated temple door,
 *    rising circular marble pedestal, tilting throne lid, real swirling flush vortex, live washbasin!)
 *  - WEST: Hidden VIP Vault "Schatzkammer" (opened via golden key medallion in Entry Hall!)
 */
export function createSanctuaryAndVault(mats: MaterialLibrary): SanctuarySystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const interactables: InteractiveTarget[] = [];

  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  let onSfx: ((k: SoundEffectKind) => void) | undefined;
  let onVaultDiscovered: (() => void) | undefined;

  const goldGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffe8b8',
      emissive: '#ffcf7f',
      emissiveIntensity: 1.35,
      roughness: 0.3,
      metalness: 0.2,
    }),
  );

  const ceramicMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#a9a7a2',
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 0.45,
      clearcoatRoughness: 0.10,
      envMapIntensity: 0.48,
    }),
  );

  // Authentic Peter Zumthor Valser Quartzite walls & dark honed charcoal slate floor
  const cloneValser = (rx: number, ry: number) => {
    const m = mats.valserQuartzite.clone();
    if (m.map) { m.map = m.map.clone(); m.map.repeat.set(rx, ry); m.map.needsUpdate = true; track(m.map); }
    if (m.normalMap) { m.normalMap = m.normalMap.clone(); m.normalMap.repeat.set(rx, ry); m.normalMap.needsUpdate = true; track(m.normalMap); }
    if (m.roughnessMap) { m.roughnessMap = m.roughnessMap.clone(); m.roughnessMap.repeat.set(rx, ry); m.roughnessMap.needsUpdate = true; track(m.roughnessMap); }
    m.roughness = 0.84;
    m.clearcoat = 0.0;
    m.envMapIntensity = 0.34;
    return track(m);
  };
  const wcWallWide = cloneValser(2.0, 1.3);
  const wcWallSide = cloneValser(1.8, 1.3);
  // A pale slab, so that the framed niche does not read as a blind mirror
  const wcNicheMat = track(mats.travertineSmooth.clone());
  for (const key of ['map', 'normalMap', 'roughnessMap'] as const) {
    const t = wcNicheMat[key];
    if (!t) continue;
    wcNicheMat[key] = track(t.clone());
    wcNicheMat[key]!.repeat.set(0.3, 0.62);
    wcNicheMat[key]!.needsUpdate = true;
  }
  const wcVanityMat = mats.valserMonolith;
  const wcSlateMat = mats.valserMonolith;
  const wcFloorMat = track(mats.basaltFloor.clone());
  if (wcFloorMat.map) { wcFloorMat.map = wcFloorMat.map.clone(); wcFloorMat.map.repeat.set(2.2, 2.2); wcFloorMat.map.needsUpdate = true; track(wcFloorMat.map); }
  if (wcFloorMat.normalMap) { wcFloorMat.normalMap = wcFloorMat.normalMap.clone(); wcFloorMat.normalMap.repeat.set(2.2, 2.2); wcFloorMat.normalMap.needsUpdate = true; track(wcFloorMat.normalMap); }
  if (wcFloorMat.roughnessMap) { wcFloorMat.roughnessMap = wcFloorMat.roughnessMap.clone(); wcFloorMat.roughnessMap.repeat.set(2.2, 2.2); wcFloorMat.roughnessMap.needsUpdate = true; track(wcFloorMat.roughnessMap); }
  wcFloorMat.color.set('#222a34');
  wcFloorMat.normalScale.set(0.55, 0.55);
  wcFloorMat.roughness = 0.78;
  wcFloorMat.clearcoat = 0.0;
  wcFloorMat.envMapIntensity = 0.14;
  // Matte honed slate specifically for Secret Vault floor (kills bright lower-right specular hotspot!)
  const vaultFloorMat = track(mats.basaltFloor.clone());
  if (vaultFloorMat.map) { vaultFloorMat.map = vaultFloorMat.map.clone(); vaultFloorMat.map.repeat.set(2.2, 2.2); vaultFloorMat.map.needsUpdate = true; track(vaultFloorMat.map); }
  if (vaultFloorMat.normalMap) { vaultFloorMat.normalMap = vaultFloorMat.normalMap.clone(); vaultFloorMat.normalMap.repeat.set(2.2, 2.2); vaultFloorMat.normalMap.needsUpdate = true; track(vaultFloorMat.normalMap); }
  if (vaultFloorMat.roughnessMap) { vaultFloorMat.roughnessMap = vaultFloorMat.roughnessMap.clone(); vaultFloorMat.roughnessMap.repeat.set(2.2, 2.2); vaultFloorMat.roughnessMap.needsUpdate = true; track(vaultFloorMat.roughnessMap); }
  vaultFloorMat.color.set('#242932');
  vaultFloorMat.roughness = 0.80;
  vaultFloorMat.clearcoat = 0.0;
  vaultFloorMat.envMapIntensity = 0.14;
  const vaultWallMat = track(mats.basaltWall.clone());
  vaultWallMat.color.set('#3d4554');
  vaultWallMat.roughness = 0.78;
  vaultWallMat.envMapIntensity = 0.45;
  const softVaultGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffe2ad',
      emissive: '#ffc973',
      emissiveIntensity: 0.35,
      roughness: 0.4,
    }),
  );

  const addBox = (
    w: number, h: number, d: number,
    x: number, y: number, z: number,
    mat: THREE.Material,
    cast = false, receive = true,
  ) => {
    const geo = track(new THREE.BoxGeometry(w, h, d));
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = receive;
    group.add(m);
    return m;
  };

  // =========================================================================
  // 1. EAST: WC-MONUMENT "THRONSAAL" (x in [8.5, 17.5], z in [17.0, 24.8])
  // =========================================================================
  const H = 5.6;
  // Floor & Ceiling (clean matte Swiss slate — zero UV smearing or light leaks!)
  addBox(9.0, 0.3, 8.0, 13.0, -0.15, 20.9, wcFloorMat, false, true);
  addBox(9.4, 0.36, 8.4, 13.0, H + 0.16, 20.9, wcWallWide, true, true); // closed roof: no sun inside

  // Unseen core in the middle of walls and roof: closes the joints against sun and moon
  const shade = track(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
  for (const sx of [13.0, -13.1]) {
    const core = new THREE.Mesh(track(new THREE.BoxGeometry(8.95, H + 0.4, 7.85)), shade);
    core.position.set(sx, H / 2, 20.92);
    core.castShadow = true;
    core.userData.skipGTAO = true;
    group.add(core);
  }

  // Outer enclosure walls — true horizontal Valser Quartzite strata + recessed brass dado reveals!
  addBox(9.0, H, 0.45, 13.0, H / 2, 17.0, wcWallWide, true, true); // North
  addBox(9.0, H, 0.45, 13.0, H / 2, 24.85, wcWallWide, true, true); // Inner South wall
  addBox(9.2, H + 0.1, 0.16, 13.0, H / 2, 25.18, mats.travertine, true, true); // Exterior South facade cladding
  addBox(0.45, H, 8.0, 17.5, H / 2, 20.9, wcWallSide, true, true); // East
  // Recessed horizontal brushed-brass architectural dado reveal strips
  for (const ry of [1.25, 4.10]) {
    addBox(8.6, 0.032, 0.035, 13.0, ry, 17.24, mats.brass);
    addBox(8.6, 0.032, 0.035, 13.0, ry, 24.62, mats.brass);
    addBox(0.035, 0.032, 7.6, 17.26, ry, 20.9, mats.brass);
  }
  // Full-height architectural recessed Valser Quartzite niche with slim vertical brass reveals & warm cove glow
  const nicheBack = new THREE.Mesh(track(new THREE.BoxGeometry(1.85, 3.8, 0.08)), wcNicheMat);
  nicheBack.position.set(11.8, 2.4, 17.24);
  group.add(nicheBack);
  for (const nx of [10.88, 12.72]) {
    addBox(0.045, 3.88, 0.07, nx, 2.4, 17.28, mats.brass);
    addBox(0.032, 3.74, 0.025, nx + (nx < 11.8 ? 0.045 : -0.045), 2.4, 17.292, goldGlowMat);
  }
  // West interior Valser Quartzite jamb cladding + matching brass dado reveals
  addBox(0.14, H, 2.45, 8.95, H / 2, 18.225, wcWallSide, false, true);
  addBox(0.14, H, 2.85, 8.95, H / 2, 23.225, wcWallSide, false, true);
  addBox(0.14, 2.04, 2.4, 8.95, 4.58, 20.6, wcWallSide, false, true);
  for (const ry of [1.25, 4.10]) {
    addBox(0.035, 0.032, 2.35, 9.03, ry, 18.225, mats.brass);
    addBox(0.035, 0.032, 2.75, 9.03, ry, 23.225, mats.brass);
  }
  addBox(1.88, 0.045, 0.08, 11.8, 4.32, 17.28, mats.brass);
  addBox(1.88, 0.045, 0.08, 11.8, 0.48, 17.28, mats.brass);
  // Recessed bronze ceiling shadow-gap trim sealing top corners cleanly
  addBox(8.8, 0.10, 0.10, 13.0, H - 0.04, 24.60, mats.bronzeDark);
  addBox(0.10, 0.10, 7.6, 17.25, H - 0.04, 20.9, mats.bronzeDark);

  // Four Valser Quartzite corner pilasters + brass collar inlays aligned 1:1 with dado reveals (1.25 & 4.10m)
  for (const [px, pz] of [[9.1, 17.45], [16.9, 17.45], [16.9, 24.35], [9.1, 24.35]]) {
    addBox(0.42, H, 0.42, px, H / 2, pz, wcWallSide, true, true);
    addBox(0.46, 0.055, 0.46, px, 1.25, pz, mats.brass);
    addBox(0.46, 0.055, 0.46, px, 4.10, pz, mats.brass);
  }

  // Golden Halo Ceiling Dome Coffer centered over the Throne Pedestal
  const haloOuter = new THREE.Mesh(track(new THREE.TorusGeometry(2.35, 0.075, 12, 64)), mats.brass);
  haloOuter.rotation.x = Math.PI / 2;
  haloOuter.position.set(13.6, H - 0.14, 20.9);
  group.add(haloOuter);
  const haloGlow = new THREE.Mesh(track(new THREE.TorusGeometry(2.12, 0.045, 8, 64)), goldGlowMat);
  haloGlow.rotation.x = Math.PI / 2;
  haloGlow.position.set(13.6, H - 0.16, 20.9);
  group.add(haloGlow);
  const haloInner = new THREE.Mesh(track(new THREE.TorusGeometry(1.45, 0.032, 8, 48)), mats.brass);
  haloInner.rotation.x = Math.PI / 2;
  haloInner.position.set(13.6, H - 0.08, 20.9);
  group.add(haloInner);

  // Soft Fresnel-faded golden volumetric light shaft shader (zero hard cylinder edges!)
  const shaftMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color('#ffe0a3') },
        uOpacity: { value: 0.14 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          float edge = pow(abs(dot(vNormalV, vViewDir)), 3.2);
          float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          gl_FragColor = vec4(uColor, edge * vert * 0.072);
        }
      `,
    }),
  );
  const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(1.5, 2.3, H - 0.2, 32, 1, true)), shaftMat);
  shaft.position.set(13.6, H / 2, 20.9);
  shaft.userData.skipGTAO = true;
  group.add(shaft);

  // Engraved Brass Doorway Sign visible from Entry Hall
  const wcSignTex = track(makeBrassSign('Sanctuarium', 'Thronsaal · WC', true));
  const wcSignMat = track(new THREE.MeshBasicMaterial({ map: wcSignTex, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  const wcSign = new THREE.Mesh(track(new THREE.PlaneGeometry(1.6, 0.5)), wcSignMat);
  wcSign.position.set(8.26, 4.18, 20.6);
  wcSign.rotation.y = -Math.PI / 2;
  wcSign.userData.skipGTAO = true;
  group.add(wcSign);

  // Animated Bronze Temple Door (hinged at x=8.62, z=19.45)
  const wcDoorPivot = new THREE.Group();
  wcDoorPivot.position.set(8.62, 0, 19.45);
  const doorSlab = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 3.56, 2.32)), mats.bronzeDark);
  doorSlab.position.set(0, 1.78, 1.16);
  doorSlab.castShadow = true;
  doorSlab.receiveShadow = true;
  const doorTrim = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 3.4, 0.06)), mats.brass);
  doorTrim.position.set(0, 1.78, 2.24);
  const doorHandle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 12)), mats.brass);
  doorHandle.position.set(-0.14, 1.28, 2.02);
  const doorHandleIn = new THREE.Mesh(track(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 12)), mats.brass);
  doorHandleIn.position.set(0.14, 1.28, 2.02);
  wcDoorPivot.add(doorSlab, doorTrim, doorHandle, doorHandleIn);
  group.add(wcDoorPivot);

  let wcOpen = false;
  let wcAngle = 0;
  interactables.push({
    id: 'wc-door',
    mesh: doorSlab,
    title: 'WC-Tempel · Thronsaal',
    getLabel: () => (wcOpen ? 'Tür schließen' : 'Tempel betreten'),
    maxDist: 5.5,
    onInteract: () => {
      wcOpen = !wcOpen;
      onSfx?.('door');
    },
  });

  // Sleek low dark-basalt stepped Throne Pedestal (widened r=1.48m + throne shifted forward -> clean visible margin behind cistern!)
  const pedestalGroup = new THREE.Group();
  pedestalGroup.position.set(13.6, 0.08, 20.9);
  const pedDisc = new THREE.Mesh(track(new THREE.CylinderGeometry(1.48, 1.54, 0.34, 64)), mats.basaltWall);
  pedDisc.position.y = -0.17; // Top sits flush at pedestalGroup.position.y!
  pedDisc.receiveShadow = true;
  pedDisc.castShadow = true;
  const pedRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.47, 0.026, 10, 64)), mats.brass);
  pedRing.rotation.x = Math.PI / 2;
  pedRing.position.y = 0.005;
  const pedGlow = new THREE.Mesh(track(new THREE.TorusGeometry(1.51, 0.018, 8, 64)), softVaultGlowMat);
  pedGlow.rotation.x = Math.PI / 2;
  pedGlow.position.y = -0.05;
  pedestalGroup.add(pedDisc, pedRing, pedGlow);

  // Monumental WC-Throne positioned forward so full unbroken brass ring clears cistern visibly!
  const throne = new THREE.Group();
  throne.position.set(-0.16, 0, 0);
  throne.rotation.y = -Math.PI / 2; // faces West toward entering visitor!
  // Tight high-opacity grounding contact-shadow texture so WC fixtures sit unmistakably solid on stone!
  const wcShadowCan = document.createElement('canvas');
  wcShadowCan.width = wcShadowCan.height = 128;
  const wsCtx = wcShadowCan.getContext('2d')!;
  const wsGrad = wsCtx.createRadialGradient(64, 64, 8, 64, 64, 64);
  wsGrad.addColorStop(0.0, 'rgba(0,0,0,0.92)');
  wsGrad.addColorStop(0.55, 'rgba(0,0,0,0.84)');
  wsGrad.addColorStop(0.84, 'rgba(0,0,0,0.38)');
  wsGrad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  wsCtx.fillStyle = wsGrad;
  wsCtx.fillRect(0, 0, 128, 128);
  const wcShadowTex = track(new THREE.CanvasTexture(wcShadowCan));
  wcShadowTex.wrapS = wcShadowTex.wrapT = THREE.ClampToEdgeWrapping;
  // Grounding contact-shadow disc beneath toilet foot on marble dais
  const wcFootCs = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.92, 1.18).rotateX(-Math.PI / 2)),
    track(new THREE.MeshBasicMaterial({ map: wcShadowTex, transparent: true, depthWrite: false, opacity: 0.78, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })),
  );
  wcFootCs.position.set(0, 0.012, 0.08);
  wcFootCs.renderOrder = 2;
  wcFootCs.userData.skipGTAO = true;
  throne.add(wcFootCs);

  // Sculpted Swiss Designer Architectural Porcelain Toilet (64-seg smooth undercut pedestal + softly domed lid!)
  const bowlProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.155, 0.0),
    new THREE.Vector2(0.165, 0.05),
    new THREE.Vector2(0.185, 0.14),
    new THREE.Vector2(0.228, 0.28),
    new THREE.Vector2(0.256, 0.40),
    new THREE.Vector2(0.252, 0.445),
    new THREE.Vector2(0.215, 0.455),
    new THREE.Vector2(0.182, 0.442),
    new THREE.Vector2(0.152, 0.31),
    new THREE.Vector2(0.08, 0.21),
  ];
  const bowlBase = new THREE.Mesh(track(new THREE.LatheGeometry(bowlProfile, 64)), ceramicMat);
  bowlBase.scale.set(0.92, 1.0, 1.22);
  bowlBase.position.set(0, 0, 0.14);
  bowlBase.castShadow = true;
  bowlBase.receiveShadow = true;
  // Closed pan running back to the service wall, so the bowl is no free-standing bucket
  const pan = (() => {
    const levels = [[0, 0.166, 0.345], [0.02, 0.172, 0.352], [0.14, 0.184, 0.374], [0.28, 0.217, 0.426], [0.38, 0.238, 0.456], [0.43, 0.241, 0.460], [0.452, 0.234, 0.453]];
    const outline = (w: number, front: number): Array<[number, number]> => {
      const o: Array<[number, number]> = [[-w, -0.2]];
      for (let i = 0; i <= 36; i++) {
        const a = Math.PI - (i / 36) * Math.PI;
        o.push([Math.cos(a) * w, 0.14 + Math.sin(a) * (front - 0.14)]);
      }
      o.push([w, -0.2]);
      return o;
    };
    const pos: number[] = [];
    const idx: number[] = [];
    const rows = levels.map(([y, w, front]) => outline(w, front).map(([x, z]) => [x, y, z]));
    const n = rows[0].length;
    rows.forEach((row) => row.forEach((p) => pos.push(...p)));
    for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < n - 1; i++) {
      const k = r * n + i;
      idx.push(k, k + 1, k + n, k + 1, k + n + 1, k + n);
    }
    const side = new THREE.BufferGeometry();
    side.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    side.setIndex(idx);
    side.computeVertexNormals();
    const deck = new THREE.Shape(outline(0.234, 0.453).map(([x, z]) => new THREE.Vector2(x, -z)));
    const hole = new THREE.Path();
    hole.absellipse(0, -0.14, 0.196, 0.26, 0, Math.PI * 2, true, 0);
    deck.holes.push(hole);
    return [side, new THREE.ShapeGeometry(deck, 40).rotateX(-Math.PI / 2).translate(0, 0.452, 0)];
  })();
  const panMat = track(ceramicMat.clone());
  panMat.side = THREE.DoubleSide;
  panMat.userData.skipAutoPbr = true;
  for (const g of pan) {
    const m = new THREE.Mesh(track(g), panMat);
    m.castShadow = true;
    throne.add(m);
  }
  const bowlRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.220, 0.030, 18, 64)), ceramicMat);
  bowlRim.rotation.x = Math.PI / 2;
  bowlRim.scale.set(0.92, 1.22, 1.0);
  bowlRim.position.set(0, 0.454, 0.14);
  const innerDark = new THREE.Mesh(track(new THREE.CylinderGeometry(0.146, 0.072, 0.11, 24)), track(new THREE.MeshPhysicalMaterial({ color: '#1b3540', roughness: 0.06, metalness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 0.9 })));
  innerDark.position.set(0, 0.265, 0.14);

  // Real WC swirling water flush vortex scaled neatly inside bowl rim!
  const flushHolder = new THREE.Group();
  flushHolder.position.set(0, 0.31, 0.14);
  flushHolder.scale.setScalar(0.68);
  const waterAnchor = new THREE.Object3D();
  waterAnchor.position.set(0, 0, 0);
  flushHolder.add(waterAnchor);
  throne.add(flushHolder);
  const flushEffect = createWCFlush(waterAnchor);

  // Architectural Valser-stone recessed service wall pier + brushed-brass dual-flush actuator plate
  const cistern = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 1.22, 0.30)), wcVanityMat);
  cistern.position.set(0, 0.61, -0.34);
  cistern.castShadow = true;
  const cisternPlinth = new THREE.Mesh(track(new THREE.BoxGeometry(0.955, 0.048, 0.335)), mats.bronzeDark);
  cisternPlinth.position.set(0, 0.024, -0.34);
  throne.add(cisternPlinth);
  const cisternCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.94, 0.036, 0.32)), mats.brass);
  cisternCap.position.set(0, 1.23, -0.34);
  // Warm recessed LED cove lip sitting cleanly flush beneath overhanging brass cap!
  const cisternGlow = new THREE.Mesh(track(new THREE.BoxGeometry(0.935, 0.018, 0.315)), goldGlowMat);
  cisternGlow.position.set(0, 1.208, -0.34);
  const flushGlow = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.21, 0.012)), goldGlowMat);
  flushGlow.position.set(0, 1.00, -0.193);
  const flushPlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.17, 0.022)), mats.brass);
  flushPlate.position.set(0, 1.00, -0.185);
  const flushBtnMat = track(new THREE.MeshStandardMaterial({ color: '#9c8252', metalness: 0.72, roughness: 0.34 }));
  const flushBtn = new THREE.Mesh(track(new THREE.BoxGeometry(0.095, 0.085, 0.026)), flushBtnMat);
  flushBtn.position.set(-0.048, 1.00, -0.18);
  const flushBtnSmall = new THREE.Mesh(track(new THREE.BoxGeometry(0.058, 0.085, 0.026)), flushBtnMat);
  flushBtnSmall.position.set(0.058, 1.00, -0.18);
  const flushBtnTrimL = new THREE.Mesh(track(new THREE.BoxGeometry(0.106, 0.096, 0.018)), mats.brass);
  flushBtnTrimL.position.set(-0.048, 1.00, -0.183);
  const flushBtnTrimS = new THREE.Mesh(track(new THREE.BoxGeometry(0.069, 0.096, 0.018)), mats.brass);
  flushBtnTrimS.position.set(0.058, 1.00, -0.183);
  throne.add(cisternGlow, flushGlow, flushBtnTrimL, flushBtnTrimS);
  // Smooth ergonomic porcelain seat ring sitting flush atop bowl rim
  const seatRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.214, 0.028, 14, 56)), ceramicMat);
  seatRing.rotation.x = Math.PI / 2;
  seatRing.scale.set(0.92, 1.20, 0.72);
  seatRing.position.set(0, 0.480, 0.14);
  throne.add(seatRing);

  // Softly domed thicker porcelain Throne Lid + anchored dual twin-knuckle brass hinge mounts
  const hingeMountGeo = track(new THREE.CylinderGeometry(0.018, 0.022, 0.044, 14));
  const hingePinGeo = track(new THREE.CylinderGeometry(0.014, 0.014, 0.075, 14).rotateZ(Math.PI / 2));
  for (const hx of [-0.095, 0.095]) {
    const hMount = new THREE.Mesh(hingeMountGeo, mats.brass);
    hMount.position.set(hx, 0.470, -0.14);
    const hPin = new THREE.Mesh(hingePinGeo, mats.brass);
    hPin.position.set(hx, 0.492, -0.14);
    throne.add(hMount, hPin);
  }
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.494, -0.14);
  const lidPts = [
    new THREE.Vector2(0.0, 0.052),
    new THREE.Vector2(0.11, 0.049),
    new THREE.Vector2(0.19, 0.036),
    new THREE.Vector2(0.224, 0.020),
    new THREE.Vector2(0.232, 0.008),
    new THREE.Vector2(0.226, 0.0),
    new THREE.Vector2(0.0, 0.0),
  ];
  const lidMesh = new THREE.Mesh(track(new THREE.LatheGeometry(lidPts, 56)), ceramicMat);
  lidMesh.scale.set(0.94, 1.0, 1.24);
  lidMesh.position.set(0, 0.004, 0.28);
  const lidAccent = new THREE.Mesh(track(new THREE.TorusGeometry(0.228, 0.009, 10, 56)), mats.brass);
  lidAccent.rotation.x = Math.PI / 2;
  lidAccent.scale.set(0.94, 1.24, 1.0);
  lidAccent.position.set(0, 0.014, 0.28);
  lidPivot.add(lidMesh, lidAccent);

  throne.add(bowlBase, bowlRim, innerDark, cistern, cisternCap, flushPlate, flushBtn, flushBtnSmall, lidPivot);
  pedestalGroup.add(throne);
  group.add(pedestalGroup);

  let lidOpen = false;
  let lidAngle = 0;
  let pedestalY = 0;

  interactables.push({
    id: 'wc-lid',
    mesh: lidMesh,
    title: 'Thron-Deckel',
    getLabel: () => (lidOpen ? 'Deckel schließen' : 'Deckel öffnen'),
    maxDist: 4.5,
    onInteract: () => {
      lidOpen = !lidOpen;
      onSfx?.('door');
    },
  });

  interactables.push({
    id: 'wc-flush',
    mesh: flushBtn,
    title: 'Goldene Spülung',
    getLabel: () => 'Spülen',
    maxDist: 4.5,
    onInteract: () => {
      if (flushEffect.start()) onSfx?.('flush');
    },
  });

  // Carved 4-Wall Monolithic Valser Quartzite Stone Trough Washbasin + Slot Drain + Waterfall Faucet
  const basinBlock = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 0.72, 0.76)), wcVanityMat);
  basinBlock.position.set(11.8, 0.36, 24.22);
  basinBlock.castShadow = true;
  basinBlock.receiveShadow = true;
  // Physical 0.14m tall perimeter rim walls creating a real carved recessed stone trough!
  const troughMat = track(new THREE.MeshStandardMaterial({ color: '#1a1f26', roughness: 0.28, metalness: 0.12 }));
  const troughFloor = new THREE.Mesh(track(new THREE.BoxGeometry(1.52, 0.04, 0.56)), troughMat);
  troughFloor.position.set(11.8, 0.74, 24.22);
  const rimF = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 0.14, 0.09)), wcVanityMat);
  rimF.position.set(11.8, 0.79, 23.885);
  const rimB = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 0.14, 0.11)), wcVanityMat);
  rimB.position.set(11.8, 0.79, 24.545);
  const rimL = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.14, 0.56)), wcVanityMat);
  rimL.position.set(11.03, 0.79, 24.22);
  const rimR = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.14, 0.56)), wcVanityMat);
  rimR.position.set(12.57, 0.79, 24.22);
  const basinTopRim = new THREE.Mesh(track(new THREE.BoxGeometry(1.74, 0.018, 0.78)), mats.brass);
  basinTopRim.position.set(11.8, 0.72, 24.22);
  const basinDrain = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.015, 0.028)), mats.brass);
  basinDrain.position.set(11.8, 0.763, 24.30);
  group.add(troughFloor, rimF, rimB, rimL, rimR, basinDrain);
  const basinWater = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.36, 0.52)),
    track(new THREE.MeshPhysicalMaterial({ color: '#05141c', transparent: true, opacity: 0.93, roughness: 0.02, metalness: 0.42, clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 2.4 })),
  );
  basinWater.rotation.x = -Math.PI / 2;
  basinWater.position.set(11.8, 0.795, 24.22);
  basinWater.visible = false;
  // Wall-mounted bronze minimalist waterfall spout
  const faucetPipe = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.08, 0.04)), mats.bronzeDark);
  faucetPipe.position.set(11.8, 1.12, 24.60);
  const faucetSpout = new THREE.Mesh(track(new THREE.BoxGeometry(0.044, 0.022, 0.28)), mats.brass);
  faucetSpout.position.set(11.8, 1.12, 24.44);
  const waterArc = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, -0.145, -0.015),
    new THREE.Vector3(0, -0.312, -0.025),
  ]);
  const waterStream = new THREE.Mesh(
    track(new THREE.TubeGeometry(waterArc, 14, 0.0055, 8, false)),
    track(new THREE.MeshPhysicalMaterial({ color: '#d4f0f8', transparent: true, opacity: 0.42, roughness: 0.04, clearcoat: 1.0 })),
  );
  waterStream.position.set(11.8, 1.105, 24.305);
  waterStream.visible = false;
  const splashRingMat = track(new THREE.MeshBasicMaterial({ color: '#ddf4fc', transparent: true, opacity: 0.74, depthWrite: false }));
  const splashRing = new THREE.Mesh(
    track(new THREE.RingGeometry(0.026, 0.095, 28).rotateX(-Math.PI / 2)),
    splashRingMat,
  );
  splashRing.position.set(11.8, 0.799, 24.28);
  splashRing.visible = false;
  splashRing.userData.skipGTAO = true;
  // Real Backlit Architectural Wall Mirror (Reflector guarded against overrideMaterial!) + Twin Brass Sconces!
  const mirrorGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(2.14, 2.54)), softVaultGlowMat);
  mirrorGlow.position.set(11.8, 2.55, 24.59);
  mirrorGlow.rotation.y = Math.PI;
  const bezelTop = new THREE.Mesh(track(new THREE.BoxGeometry(2.02, 0.06, 0.08)), mats.bronzeDark);
  bezelTop.position.set(11.8, 3.74, 24.54);
  const bezelBot = new THREE.Mesh(track(new THREE.BoxGeometry(2.02, 0.06, 0.08)), mats.bronzeDark);
  bezelBot.position.set(11.8, 1.36, 24.54);
  const bezelL = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 2.44, 0.08)), mats.bronzeDark);
  bezelL.position.set(10.80, 2.55, 24.54);
  const bezelR = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 2.44, 0.08)), mats.bronzeDark);
  bezelR.position.set(12.80, 2.55, 24.54);
  group.add(bezelTop, bezelBot, bezelL, bezelR);
  // Twin warm frosted-glass architectural brass wall sconces flanking mirror + warm grazing IES wall-wash cones
  const sconceGlassMat = track(new THREE.MeshStandardMaterial({ color: '#fff2d8', emissive: '#ffcf8a', emissiveIntensity: 1.25, roughness: 0.35 }));
  const sconceWashMat = track(new THREE.MeshBasicMaterial({ map: mats.iesLightWashTex, color: '#ffd494', transparent: true, opacity: 0.44, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const sconceWashGeo = track(new THREE.PlaneGeometry(0.95, 1.85));
  for (const sx of [10.48, 13.12]) {
    const sBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.07, 0.62, 0.06)), mats.brass);
    sBack.position.set(sx, 2.55, 24.57);
    const sTube = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.036, 0.48, 14)), sconceGlassMat);
    sTube.position.set(sx, 2.55, 24.50);
    const sWash = new THREE.Mesh(sconceWashGeo, sconceWashMat);
    sWash.position.set(sx, 2.55, 24.585);
    sWash.rotation.y = Math.PI;
    sWash.userData.skipGTAO = true;
    group.add(sBack, sTube, sWash);
  }
  const mirrorGeo = track(new THREE.PlaneGeometry(1.94, 2.34));
  const mirrorPane = new Reflector(mirrorGeo, {
    clipBias: 0.008,
    textureWidth: 512,
    textureHeight: 512,
    multisample: 0,
    color: 0x9aa4ae,
  });
  mirrorPane.position.set(11.8, 2.55, 24.515);
  mirrorPane.rotation.y = Math.PI;
  mirrorPane.userData.skipGTAO = true;
  const inSanctuary = (obj: THREE.Object3D) => {
    let p: THREE.Object3D | null = obj;
    while (p) { if (p === group) return true; p = p.parent; }
    return false;
  };
  // The room's own walls and fittings stay visible in its mirror
  const mirror = registerMirror(mirrorPane, { keep: inSanctuary, interval: 1 });
  // Slim bronze spa tray + pyramid of 3 softly rolled white linen cylinder towels
  const vanityAoMat = track(new THREE.MeshBasicMaterial({ map: wcShadowTex, transparent: true, depthWrite: false, opacity: 0.46, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  const trayAo = new THREE.Mesh(track(new THREE.PlaneGeometry(0.36, 0.36).rotateX(-Math.PI / 2)), vanityAoMat);
  trayAo.position.set(12.60, 0.861, 24.22);
  trayAo.userData.skipGTAO = true;
  const soapAo = new THREE.Mesh(track(new THREE.PlaneGeometry(0.14, 0.14).rotateX(-Math.PI / 2)), vanityAoMat);
  soapAo.position.set(11.02, 0.861, 24.22);
  soapAo.userData.skipGTAO = true;
  const towelTray = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.016, 0.28)), mats.bronzeDark);
  towelTray.position.set(12.60, 0.868, 24.22);
  group.add(trayAo, soapAo, towelTray);
  const towelMat = track(new THREE.MeshStandardMaterial({ color: '#ddd5c7', roughness: 0.98, metalness: 0.0 }));
  const towelGeo = track(new THREE.CylinderGeometry(0.046, 0.046, 0.24, 18));
  towelGeo.rotateX(Math.PI / 2);
  for (const [tx, ty] of [[12.545, 0.922], [12.655, 0.922], [12.60, 1.000]]) {
    const tw = new THREE.Mesh(towelGeo, towelMat);
    tw.position.set(tx, ty, 24.22);
    tw.castShadow = true;
    tw.receiveShadow = true;
    group.add(tw);
  }
  const soapBottle = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.036, 0.038, 0.15, 16)),
    track(new THREE.MeshPhysicalMaterial({ color: '#6b3a12', roughness: 0.12, metalness: 0.0, clearcoat: 0.95, transparent: true, opacity: 0.86 })),
  );
  soapBottle.position.set(11.02, 0.935, 24.22);
  const soapPump = new THREE.Mesh(track(new THREE.CylinderGeometry(0.011, 0.011, 0.055, 10)), mats.brass);
  soapPump.position.set(11.02, 1.03, 24.22);
  group.add(soapBottle, soapPump);
  // WC luxury hardware: recessed brushed-brass wall niche shelf + twin dark-glass spa bottles, TP holder, towel rail & linear floor drain!
  addBox(0.06, 0.04, 1.15, 17.24, 1.48, 22.8, mats.brass);
  addBox(0.14, 0.025, 1.10, 17.19, 1.49, 22.8, mats.valserMonolith);
  const spaBottleMat = track(new THREE.MeshPhysicalMaterial({ color: '#1b2620', roughness: 0.12, metalness: 0.06, clearcoat: 0.9, transparent: true, opacity: 0.90 }));
  for (const bz of [22.52, 22.74]) {
    const sb = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.038, 0.18, 16)), spaBottleMat);
    sb.position.set(17.16, 1.59, bz);
    const sp = new THREE.Mesh(track(new THREE.CylinderGeometry(0.011, 0.011, 0.045, 10)), mats.brass);
    sp.position.set(17.16, 1.70, bz);
    group.add(sb, sp);
  }
  // Recessed dark-bronze & brass TP holder with sculpted brass L-spindle bracket on South side of cistern monolith!
  const tpBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.065, 0.21, 0.20)), mats.bronzeDark);
  tpBox.position.set(-0.448, 0.74, -0.32);
  const tpRim = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.225, 0.215)), mats.brass);
  tpRim.position.set(-0.474, 0.74, -0.32);
  const tpArm = new THREE.Mesh(track(new THREE.CylinderGeometry(0.010, 0.010, 0.11, 10).rotateZ(Math.PI / 2)), mats.brass);
  tpArm.position.set(-0.525, 0.74, -0.255);
  const tpSpindle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.009, 0.009, 0.155, 10).rotateX(Math.PI / 2)), mats.brass);
  tpSpindle.position.set(-0.568, 0.74, -0.32);
  const tpRoll = new THREE.Mesh(track(new THREE.CylinderGeometry(0.052, 0.052, 0.115, 20).rotateX(Math.PI / 2)), towelMat);
  tpRoll.position.set(-0.568, 0.74, -0.32);
  throne.add(tpBox, tpRim, tpArm, tpSpindle, tpRoll);
  // Wall-mounted brushed-brass towel rail beside vanity
  addBox(0.05, 0.05, 0.08, 10.18, 1.16, 24.58, mats.brass);
  addBox(0.05, 0.05, 0.08, 10.18, 1.16, 24.08, mats.brass);
  addBox(0.025, 0.025, 0.56, 10.18, 1.16, 24.33, mats.brass);
  // Flush recessed linear bronze floor drain strip beneath vanity
  addBox(1.5, 0.012, 0.14, 11.8, 0.006, 23.62, mats.bronzeDark);
  addBox(1.48, 0.014, 0.022, 11.8, 0.007, 23.56, mats.brass);
  addBox(1.48, 0.014, 0.022, 11.8, 0.007, 23.68, mats.brass);
  // Dark-bronze architectural planter sleeve wrapping the spa plant pot cleanly!
  const sleeve = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.20, 0.42, 24)), mats.bronzeDark);
  sleeve.position.set(15.9, 0.21, 23.6);
  const plantCs = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2)),
    track(new THREE.MeshBasicMaterial({ map: wcShadowTex, transparent: true, depthWrite: false, opacity: 0.88, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })),
  );
  plantCs.position.set(15.9, 0.018, 23.6);
  plantCs.renderOrder = 2;
  plantCs.userData.skipGTAO = true;
  group.add(sleeve, plantCs);
  loadPHModel('potted_plant_04', { targetHeight: 1.05, castShadow: true, doubleSideFoliage: true })
    .then((pl) => { pl.position.set(15.9, 0, 23.6); group.add(pl); })
    .catch(() => {});
  group.add(basinBlock, basinTopRim, basinWater, faucetPipe, faucetSpout, waterStream, splashRing, mirrorGlow, mirrorPane);

  const faucetHit = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.55, 0.48, 0.45)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  faucetHit.position.set(11.8, 1.02, 24.42);
  faucetHit.userData.skipGTAO = true;
  group.add(faucetHit);

  let faucetOn = false;
  interactables.push({
    id: 'wc-faucet',
    mesh: faucetHit,
    title: 'Monolith-Waschbecken',
    getLabel: () => (faucetOn ? 'Wasser abstellen' : 'Wasser einschalten'),
    maxDist: 4.5,
    onInteract: () => {
      faucetOn = !faucetOn;
      basinWater.visible = faucetOn;
      waterStream.visible = faucetOn;
      splashRing.visible = faucetOn;
      onSfx?.('faucet');
    },
  });

  // =========================================================================
  // 2. WEST: SECRET VIP VAULT "SCHATZKAMMER" (x in [-17.5, -8.5], z in [17.0, 24.8])
  // =========================================================================
  addBox(9.2, 0.3, 8.2, -13.1, -0.15, 20.9, vaultFloorMat, false, true);
  addBox(9.6, 0.32, 8.4, -13.1, H + 0.16, 20.9, vaultWallMat, true, true);
  addBox(9.4, H, 0.45, -13.2, H / 2, 17.0, vaultWallMat, true, true);
  addBox(9.4, H, 0.45, -13.2, H / 2, 24.85, vaultWallMat, true, true);
  addBox(9.4, H + 0.1, 0.16, -13.0, H / 2, 25.18, mats.travertine, true, true); // Exterior South facade cladding
  const vaultBackWallMat = track(vaultWallMat.clone());
  if (vaultBackWallMat.map) { vaultBackWallMat.map = vaultBackWallMat.map.clone(); vaultBackWallMat.map.repeat.set(1.0, 1.0); vaultBackWallMat.map.needsUpdate = true; track(vaultBackWallMat.map); }
  if (vaultBackWallMat.normalMap) { vaultBackWallMat.normalMap = vaultBackWallMat.normalMap.clone(); vaultBackWallMat.normalMap.repeat.set(1.0, 1.0); vaultBackWallMat.normalMap.needsUpdate = true; track(vaultBackWallMat.normalMap); }
  addBox(0.45, H, 8.6, -17.5, H / 2, 20.9, vaultBackWallMat, true, true);
  // Dark-slate interior return jambs strictly west of the travertine doorway wall (x <= -8.875) to eliminate coplanar Z-fighting
  addBox(0.28, H, 2.4, -9.02, H / 2, 18.2, vaultWallMat, false, true);
  addBox(0.28, H, 3.05, -9.02, H / 2, 23.325, vaultWallMat, false, true);
  addBox(0.28, 2.0, 2.4, -9.02, 4.6, 20.6, vaultWallMat, false, true);
  // Flanking brass trim pilasters (center pilaster removed so zero glowing pole cuts behind horse!)
  for (const pz of [18.6, 23.2]) {
    addBox(0.08, H - 0.6, 0.06, -17.24, H / 2, pz, mats.brass);
  }
  // Trimmed recessed warm indirect floor cove baffled higher at front (ZERO baseboard white light leak!)
  addBox(0.10, 0.04, 6.8, -17.22, 0.032, 20.9, softVaultGlowMat);
  addBox(0.04, 0.13, 6.84, -17.16, 0.065, 20.9, mats.bronzeDark);
  addBox(0.12, 0.13, 0.06, -17.21, 0.065, 17.47, mats.bronzeDark);
  addBox(0.12, 0.13, 0.06, -17.21, 0.065, 24.33, mats.bronzeDark);

  // Light coves along both long walls, behind a bronze lip
  for (const s of [-1, 1]) {
    addBox(8.2, 0.03, 0.10, -13.2, 5.5, 20.92 + s * 3.60, goldGlowMat);
    addBox(8.3, 0.16, 0.04, -13.2, 5.5, 20.92 + s * 3.50, mats.bronzeDark);
    for (let i = 0; i < 6; i++) addBox(0.032, H - 0.5, 0.04, -16.7 + i * 1.4, H / 2, 20.92 + s * 3.69, mats.brass);
  }

  // Hidden Sliding Travertine Monolith Door
  const secretDoor = new THREE.Mesh(track(new THREE.BoxGeometry(0.48, 3.6, 2.48)), mats.travertine);
  secretDoor.position.set(-8.6, 1.8, 20.6);
  secretDoor.castShadow = true;
  secretDoor.receiveShadow = true;
  group.add(secretDoor);

  // Subtle gleaming Golden Key Medallion mounted on Entry Hall West Wall (the secret trigger!)
  const emblemGroup = new THREE.Group();
  emblemGroup.position.set(-8.26, 1.56, 18.85);
  emblemGroup.rotation.y = Math.PI / 2;
  const emblemPlate = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.26, 0.04, 24)), mats.bronzeDark);
  emblemPlate.rotation.x = Math.PI / 2;
  const emblemRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.22, 0.025, 10, 32)), mats.brass);
  const emblemCore = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.095, 0)), goldGlowMat);
  emblemCore.position.z = 0.05;
  const emblemHit = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.64, 0.64, 0.16)),
    track(new THREE.MeshBasicMaterial({ visible: false })),
  );
  emblemGroup.add(emblemPlate, emblemRing, emblemCore, emblemHit);
  group.add(emblemGroup);

  let vaultOpen = false;
  let vaultDiscovered = false;
  let vaultSlide = 0;

  const toggleVault = () => {
    vaultOpen = !vaultOpen;
    if (vaultOpen && !vaultDiscovered) {
      vaultDiscovered = true;
      onSfx?.('chime');
      onVaultDiscovered?.();
    } else {
      onSfx?.('secret');
    }
  };
  interactables.push({
    id: 'vault-key',
    mesh: emblemHit,
    title: 'Geheim-Siegel',
    getLabel: () => (vaultOpen ? 'Schatzkammer versiegeln' : 'Verborgenen Mechanismus auslösen'),
    maxDist: 5.2,
    onInteract: toggleVault,
  });
  interactables.push({
    id: 'vault-door',
    mesh: secretDoor,
    title: 'Geheimtür',
    getLabel: () => (vaultOpen ? 'Steinportal schließen' : 'Steinportal öffnen'),
    maxDist: 4.8,
    onInteract: toggleVault,
  });

  // Inside the Vault: Altar Plinth, 3 Counter-Rotating Golden Rings, Upward Light Cone & Levitating Crystal Prism!
  const vaultCenter = new THREE.Vector3(-13.2, 0, 20.9);
  const altarMat = cloneValser(2, 0.32);
  altarMat.color.set('#46423d');
  altarMat.roughness = 0.78;
  altarMat.envMapIntensity = 0.22;
  const altar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 1.15, 0.74, 48)), altarMat);
  altar.position.set(vaultCenter.x, 0.37, vaultCenter.z);
  const altarRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.96, 0.032, 10, 48)), mats.brass);
  altarRim.rotation.x = Math.PI / 2;
  altarRim.position.set(vaultCenter.x, 0.75, vaultCenter.z);
  // Solid turned bronze stem anchoring the Horse Statue solidly to the altar plinth (ZERO floating!)
  const stem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.46, 0.36, 32)), mats.bronzeDark);
  stem.position.set(vaultCenter.x, 0.92, vaultCenter.z);
  const stemCollar = new THREE.Mesh(track(new THREE.TorusGeometry(0.33, 0.024, 10, 32)), mats.brass);
  stemCollar.rotation.x = Math.PI / 2;
  stemCollar.position.set(vaultCenter.x, 1.10, vaultCenter.z);
  const vaultHalo = new THREE.Mesh(track(new THREE.TorusGeometry(2.6, 0.04, 8, 48)), goldGlowMat);
  vaultHalo.rotation.x = Math.PI / 2;
  vaultHalo.position.set(vaultCenter.x, H - 0.18, vaultCenter.z);
  const vaultShaftMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color('#ffe0a3') } },
      vertexShader: shaftMat.vertexShader,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          float edge = pow(abs(dot(vNormalV, vViewDir)), 4.2);
          float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          gl_FragColor = vec4(uColor, edge * vert * 0.038);
        }
      `,
    }),
  );
  const vaultShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(1.8, 3.8, H - 0.2, 32, 1, true)), vaultShaftMat);
  vaultShaft.position.set(vaultCenter.x, H / 2, vaultCenter.z);
  vaultShaft.userData.skipGTAO = true;
  const vaultAltarCs = new THREE.Mesh(
    track(new THREE.PlaneGeometry(2.8, 2.8).rotateX(-Math.PI / 2)),
    track(new THREE.MeshBasicMaterial({ map: mats.contactShadowTex, transparent: true, depthWrite: false, opacity: 0.85 })),
  );
  vaultAltarCs.position.set(vaultCenter.x, 0.012, vaultCenter.z);
  vaultAltarCs.userData.skipGTAO = true;
  group.add(altar, altarRim, stem, stemCollar, vaultHalo, vaultShaft, vaultAltarCs);
  // Secret Vault architectural brass wall panel battens & floor curb inlay framing the gilded horse pedestal
  for (let vz = 17.8; vz <= 24.0; vz += 1.55) {
    addBox(0.032, H - 0.5, 0.04, -17.255, H / 2, vz, mats.brass);
  }
  const vaultCurbGeo = track(new THREE.RingGeometry(1.42, 1.50, 64));
  vaultCurbGeo.rotateX(-Math.PI / 2);
  const vaultCurb = new THREE.Mesh(vaultCurbGeo, mats.brass);
  vaultCurb.position.set(vaultCenter.x, 0.010, vaultCenter.z);
  group.add(vaultCurb);

  const prismGroup = new THREE.Group();
  prismGroup.position.set(vaultCenter.x, 1.86, vaultCenter.z);
  const prismCore = new THREE.Group();
  // Stream REAL studio-scanned Poly Haven Horse Statue finished in gilded museum bronze (DoubleSide = zero holes!)
  loadPHModel('horse_statue_01', {
    targetHeight: 1.52,
    castShadow: true,
    materialOverride: () => new THREE.MeshPhysicalMaterial({
      color: '#cfa04c', metalness: 0.88, roughness: 0.33, clearcoat: 0.08, clearcoatRoughness: 0.30,
      envMapIntensity: 0.98, side: THREE.DoubleSide,
    }),
  })
    .then((horse) => {
      // Disable self-shadowing on horse scan -> eliminates ALL 5-6 black shadow-acne pinhole dots!
      horse.traverse((o) => { if (o instanceof THREE.Mesh) { o.receiveShadow = false; o.castShadow = true; } });
      horse.position.set(0, -0.76, 0); // Rests solidly on top of turned bronze stem (y=1.10)!
      horse.rotation.y = Math.PI * 0.58;
      prismCore.add(horse);
    })
    .catch(() => {
      const fb = new THREE.Mesh(track(new THREE.TorusKnotGeometry(0.42, 0.12, 96, 18)), mats.brass);
      prismCore.add(fb);
    });
  // Sanctuary concentric vertical halos positioned BEHIND the horse (ZERO intersection or visual crossing!)
  const vR1 = new THREE.Mesh(track(new THREE.TorusGeometry(1.38, 0.030, 14, 72)), mats.brass);
  vR1.rotation.y = Math.PI / 2;
  vR1.position.set(-1.35, 0.34, 0);
  const vR2 = new THREE.Mesh(track(new THREE.TorusGeometry(1.66, 0.022, 14, 72)), mats.bronze);
  vR2.rotation.y = Math.PI / 2;
  vR2.position.set(-1.38, 0.34, 0);
  const vR3 = new THREE.Mesh(track(new THREE.TorusGeometry(1.94, 0.016, 10, 72)), softVaultGlowMat);
  vR3.rotation.y = Math.PI / 2;
  vR3.position.set(-1.42, 0.34, 0);
  prismGroup.add(prismCore, vR1, vR2, vR3);
  group.add(prismGroup);

  return {
    group,
    interactables,
    getState: () => ({ wcOpen, vaultOpen, vaultDiscovered, pedestalY }),
    setCallbacks: (cbs) => {
      onSfx = cbs.onSfx;
      onVaultDiscovered = cbs.onVaultDiscovered;
    },
    update: (dt: number, time: number, playerPos: THREE.Vector3) => {
      // Hide WC Reflector mirror automatically when visitor is outside WC wing (0 draw calls in Rotunda/Skybridge!)
      mirrorPane.visible = playerPos.x >= 7.5 && playerPos.z >= 16.0;

      // Smooth animated WC Temple door
      const wcTarget = wcOpen ? 1.52 : 0;
      wcAngle = THREE.MathUtils.damp(wcAngle, wcTarget, 6.5, dt);
      wcDoorPivot.rotation.y = wcAngle;

      // Smooth gently reclined Throne lid
      const lidTarget = lidOpen ? -1.18 : 0;
      lidAngle = THREE.MathUtils.damp(lidAngle, lidTarget, 7.0, dt);
      lidPivot.rotation.x = lidAngle;

      // Rising Throne Pedestal when visitor approaches / steps onto it!
      const onPed = Math.hypot(playerPos.x - 13.6, playerPos.z - 20.9) < 1.85 && playerPos.y < 3.2;
      pedestalY = THREE.MathUtils.damp(pedestalY, onPed ? 0.44 : 0.06, 4.2, dt);
      pedestalGroup.position.y = pedestalY;

      // Live swirling flush vortex & animated faucet shimmer
      flushEffect.update(dt);
      if (faucetOn) {
        const s = 1 + 0.14 * Math.sin(time * 22);
        waterStream.scale.set(s, 1, s);
        const rp = (time * 1.8) % 1.0;
        splashRing.scale.setScalar(0.85 + rp * 1.85);
        splashRingMat.opacity = (1 - rp) * 0.62;
      }

      // Smooth sliding Secret Vault Monolith Door
      vaultSlide = THREE.MathUtils.damp(vaultSlide, vaultOpen ? 2.55 : 0, 3.6, dt);
      secretDoor.position.z = 20.6 + vaultSlide;
      emblemCore.rotation.y = time * 1.1;
      emblemCore.rotation.x = Math.sin(time * 0.8) * 0.4;

      // Vault kinetic installation (horse gently rotates, upright sanctuary halos stay framed cleanly behind!)
      prismGroup.position.y = 1.86;
      prismCore.rotation.y = time * 0.32;
      void vR1; void vR2; void vR3;
    },
    setMirrorConfig: (size: number, interval: number) => {
      mirror.setInterval(interval);
      const rt = mirrorPane.getRenderTarget();
      if (rt.width !== size || rt.height !== size) {
        rt.setSize(size, size);
        mirror.refresh();
      }
    },
    dispose: () => {
      mirror.dispose();
      flushEffect.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}
