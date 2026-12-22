import * as THREE from 'three';
import { createWCFlush } from '../wc-flush.ts';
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
      color: '#f3efe8',
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.9,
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
  // Floor & Ceiling (slightly offset vertically from entry basalt to prevent Z-fighting!)
  addBox(9.0, 0.3, 8.0, 13.0, -0.15, 20.9, mats.valserQuartzite, false, true);
  addBox(9.2, 0.32, 8.2, 13.0, H + 0.16, 20.9, mats.basaltWall, false, true);

  // Outer enclosure walls
  addBox(9.0, H, 0.45, 13.0, H / 2, 17.0, mats.valserQuartzite, true, true); // North
  // South exterior face clad in warm Jura limestone to harmonize with South Museum Facade!
  addBox(9.0, H, 0.45, 13.0, H / 2, 24.85, mats.valserQuartzite, true, true); // Inner South wall
  addBox(9.2, H + 0.1, 0.16, 13.0, H / 2, 25.18, mats.travertine, true, true); // Exterior South facade cladding
  addBox(0.45, H, 8.0, 17.5, H / 2, 20.9, mats.valserQuartzite, true, true); // East

  // Four fluted-feel corner pilasters + brass collar inlays
  for (const [px, pz] of [[9.1, 17.45], [16.9, 17.45], [16.9, 24.35], [9.1, 24.35]]) {
    addBox(0.42, H, 0.42, px, H / 2, pz, mats.travertineSmooth, true, true);
    addBox(0.46, 0.08, 0.46, px, 0.42, pz, mats.brass);
    addBox(0.46, 0.08, 0.46, px, H - 0.42, pz, mats.brass);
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
          float edge = pow(abs(dot(vNormalV, vViewDir)), 2.2);
          float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          gl_FragColor = vec4(uColor, edge * vert * uOpacity);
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

  // Rising Circular Marble & Brass Throne Pedestal (base raised 0.06m above floor -> ZERO Z-fighting!)
  const pedestalGroup = new THREE.Group();
  pedestalGroup.position.set(13.6, 0.06, 20.9);
  const pedDisc = new THREE.Mesh(track(new THREE.CylinderGeometry(1.85, 1.92, 0.48, 56)), mats.travertineSmooth);
  pedDisc.position.y = -0.24; // Top sits flush at pedestalGroup.position.y!
  pedDisc.receiveShadow = true;
  pedDisc.castShadow = true;
  const pedRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.84, 0.032, 10, 56)), mats.brass);
  pedRing.rotation.x = Math.PI / 2;
  pedRing.position.y = 0.005;
  const pedGlow = new THREE.Mesh(track(new THREE.TorusGeometry(1.88, 0.024, 8, 56)), goldGlowMat);
  pedGlow.rotation.x = Math.PI / 2;
  pedGlow.position.y = -0.05;
  pedestalGroup.add(pedDisc, pedRing, pedGlow);

  // Monumental WC-Throne seated cleanly on the pedestal (local x=+0.9 -> world x=14.5, facing -X!)
  const throne = new THREE.Group();
  throne.position.set(0.92, 0, 0);
  throne.rotation.y = -Math.PI / 2; // faces West toward entering visitor!

  const bowlBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.30, 0.42, 32)), ceramicMat);
  bowlBase.position.set(0, 0.21, 0.08);
  bowlBase.castShadow = true;
  const bowlRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.24, 0.055, 14, 36)), ceramicMat);
  bowlRim.rotation.x = Math.PI / 2;
  bowlRim.scale.set(0.92, 1.24, 1.0);
  bowlRim.position.set(0, 0.44, 0.14);
  const innerDark = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.12, 0.18, 24)), mats.basaltWall);
  innerDark.position.set(0, 0.37, 0.14);

  // Real WC swirling water flush vortex scaled neatly inside bowl rim!
  const flushHolder = new THREE.Group();
  flushHolder.position.set(0, 0.31, 0.14);
  flushHolder.scale.setScalar(0.68);
  const waterAnchor = new THREE.Object3D();
  waterAnchor.position.set(0, 0, 0);
  flushHolder.add(waterAnchor);
  throne.add(flushHolder);
  const flushEffect = createWCFlush(waterAnchor);

  // Marble & Brass Cistern + Golden Flush Button
  const cistern = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.92, 0.28)), mats.travertineSmooth);
  cistern.position.set(0, 0.46, -0.34);
  cistern.castShadow = true;
  const cisternCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.60, 0.05, 0.32)), mats.brass);
  cisternCap.position.set(0, 0.94, -0.34);
  const flushBtn = new THREE.Mesh(track(new THREE.CylinderGeometry(0.068, 0.068, 0.04, 24)), mats.brass);
  flushBtn.position.set(0, 0.97, -0.34);

  // Tilting Throne Lid
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.49, -0.14);
  const lidMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 0.032, 32)), ceramicMat);
  lidMesh.scale.set(0.94, 1.0, 1.24);
  lidMesh.position.set(0, 0.015, 0.28);
  const lidAccent = new THREE.Mesh(track(new THREE.TorusGeometry(0.24, 0.014, 8, 32)), mats.brass);
  lidAccent.rotation.x = Math.PI / 2;
  lidAccent.scale.set(0.94, 1.24, 1.0);
  lidAccent.position.set(0, 0.03, 0.28);
  lidPivot.add(lidMesh, lidAccent);

  throne.add(bowlBase, bowlRim, innerDark, cistern, cisternCap, flushBtn, lidPivot);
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

  // Carved Monolithic Valser-Quartzite Washbasin + Interactive Brass Faucet + Backlit Mirror (South Wall)
  const basinBlock = new THREE.Mesh(track(new THREE.BoxGeometry(1.55, 0.88, 0.72)), mats.valserQuartzite);
  basinBlock.position.set(11.8, 0.44, 24.22);
  basinBlock.castShadow = true;
  basinBlock.receiveShadow = true;
  const basinTopRim = new THREE.Mesh(track(new THREE.BoxGeometry(1.60, 0.04, 0.76)), mats.brass);
  basinTopRim.position.set(11.8, 0.89, 24.22);
  const basinWater = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.24, 0.46)),
    track(new THREE.MeshPhysicalMaterial({ color: '#6ca0ad', transparent: true, opacity: 0.78, roughness: 0.08, metalness: 0.12 })),
  );
  basinWater.rotation.x = -Math.PI / 2;
  basinWater.position.set(11.8, 0.916, 24.22);
  basinWater.visible = false;
  const faucetPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 12)), mats.brass);
  faucetPipe.position.set(11.8, 1.07, 24.50);
  const faucetSpout = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, 0.036, 0.24)), mats.brass);
  faucetSpout.position.set(11.8, 1.23, 24.38);
  const waterStream = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.012, 0.016, 0.34, 10)),
    track(new THREE.MeshBasicMaterial({ color: '#bfe8f2', transparent: true, opacity: 0.78 })),
  );
  waterStream.position.set(11.8, 1.05, 24.28);
  waterStream.visible = false;
  // Backlit Mirror above Washbasin
  const mirrorGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(2.15, 2.55)), goldGlowMat);
  mirrorGlow.position.set(11.8, 2.55, 24.59);
  mirrorGlow.rotation.y = Math.PI;
  const mirrorPane = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.95, 2.35)),
    track(new THREE.MeshStandardMaterial({ color: '#b8c4cc', metalness: 0.94, roughness: 0.08, envMapIntensity: 1.5 })),
  );
  mirrorPane.position.set(11.8, 2.55, 24.56);
  mirrorPane.rotation.y = Math.PI;
  group.add(basinBlock, basinTopRim, basinWater, faucetPipe, faucetSpout, waterStream, mirrorGlow, mirrorPane);

  let faucetOn = false;
  interactables.push({
    id: 'wc-faucet',
    mesh: faucetPipe,
    title: 'Monolith-Waschbecken',
    getLabel: () => (faucetOn ? 'Wasser abstellen' : 'Wasser einschalten'),
    maxDist: 4.5,
    onInteract: () => {
      faucetOn = !faucetOn;
      basinWater.visible = faucetOn;
      waterStream.visible = faucetOn;
      onSfx?.('faucet');
    },
  });

  // =========================================================================
  // 2. WEST: SECRET VIP VAULT "SCHATZKAMMER" (x in [-17.5, -8.5], z in [17.0, 24.8])
  // =========================================================================
  addBox(9.0, 0.3, 8.0, -13.0, -0.15, 20.9, mats.basaltFloor, false, true);
  addBox(9.2, 0.32, 8.2, -13.0, H + 0.16, 20.9, mats.basaltWall, false, true);
  addBox(9.0, H, 0.45, -13.0, H / 2, 17.0, mats.basaltWall, true, true);
  addBox(9.0, H, 0.45, -13.0, H / 2, 24.85, mats.basaltWall, true, true);
  addBox(9.2, H + 0.1, 0.16, -13.0, H / 2, 25.18, mats.travertine, true, true); // Exterior South facade cladding
  addBox(0.45, H, 8.0, -17.5, H / 2, 20.9, mats.basaltWall, true, true);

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
  emblemGroup.add(emblemPlate, emblemRing, emblemCore);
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
    mesh: emblemPlate,
    title: 'Geheim-Siegel',
    getLabel: () => (vaultOpen ? 'Schatzkammer versiegeln' : 'Verborgenen Mechanismus auslösen'),
    maxDist: 4.8,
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
  const altar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 1.15, 0.92, 8)), mats.valserQuartzite);
  altar.position.set(vaultCenter.x, 0.46, vaultCenter.z);
  const altarRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.96, 0.032, 8, 8)), mats.brass);
  altarRim.rotation.x = Math.PI / 2;
  altarRim.position.set(vaultCenter.x, 0.93, vaultCenter.z);
  const vaultHalo = new THREE.Mesh(track(new THREE.TorusGeometry(2.6, 0.04, 8, 48)), goldGlowMat);
  vaultHalo.rotation.x = Math.PI / 2;
  vaultHalo.position.set(vaultCenter.x, H - 0.18, vaultCenter.z);
  const vaultShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(1.1, 2.2, H - 0.2, 24, 1, true)), shaftMat);
  vaultShaft.position.set(vaultCenter.x, H / 2, vaultCenter.z);
  vaultShaft.userData.skipGTAO = true;
  group.add(altar, altarRim, vaultHalo, vaultShaft);

  const prismGroup = new THREE.Group();
  prismGroup.position.set(vaultCenter.x, 2.35, vaultCenter.z);
  const prismCore = new THREE.Mesh(
    track(new THREE.OctahedronGeometry(0.62, 0)),
    track(new THREE.MeshPhysicalMaterial({ color: '#ffe5a3', emissive: '#ffbc42', emissiveIntensity: 0.72, metalness: 0.85, roughness: 0.12 })),
  );
  const vR1 = new THREE.Mesh(track(new THREE.TorusGeometry(1.05, 0.032, 12, 64)), mats.brass);
  const vR2 = new THREE.Mesh(track(new THREE.TorusGeometry(1.28, 0.024, 12, 64)), mats.bronze);
  const vR3 = new THREE.Mesh(track(new THREE.TorusGeometry(1.52, 0.018, 10, 64)), goldGlowMat);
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
      // Smooth animated WC Temple door
      const wcTarget = wcOpen ? 1.52 : 0;
      wcAngle = THREE.MathUtils.damp(wcAngle, wcTarget, 6.5, dt);
      wcDoorPivot.rotation.y = wcAngle;

      // Smooth tilting Throne lid
      const lidTarget = lidOpen ? -1.62 : 0;
      lidAngle = THREE.MathUtils.damp(lidAngle, lidTarget, 7.0, dt);
      lidPivot.rotation.x = lidAngle;

      // Rising Throne Pedestal when visitor approaches / steps onto it!
      const onPed = Math.hypot(playerPos.x - 13.6, playerPos.z - 20.9) < 2.25 && playerPos.y < 1.5;
      pedestalY = THREE.MathUtils.damp(pedestalY, onPed ? 0.44 : 0.06, 4.2, dt);
      pedestalGroup.position.y = pedestalY;

      // Live swirling flush vortex & animated faucet shimmer
      flushEffect.update(dt);
      if (faucetOn) {
        const s = 1 + 0.14 * Math.sin(time * 22);
        waterStream.scale.set(s, 1, s);
      }

      // Smooth sliding Secret Vault Monolith Door
      vaultSlide = THREE.MathUtils.damp(vaultSlide, vaultOpen ? 2.55 : 0, 3.6, dt);
      secretDoor.position.z = 20.6 + vaultSlide;
      emblemCore.rotation.y = time * 1.1;
      emblemCore.rotation.x = Math.sin(time * 0.8) * 0.4;

      // Vault kinetic installation
      prismGroup.position.y = 2.35 + Math.sin(time * 1.4) * 0.14;
      prismCore.rotation.y = time * 0.55;
      vR1.rotation.set(time * 0.35, time * 0.25, 0);
      vR2.rotation.set(-time * 0.28, time * 0.45, 0.5);
      vR3.rotation.set(0.4, -time * 0.22, time * 0.32);
    },
    dispose: () => {
      flushEffect.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}
