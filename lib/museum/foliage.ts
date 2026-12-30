import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadPHModel } from './ph-models.ts';

export interface FoliageSystem {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a crisp, botanical 512×512 RGBA leaf-sprig texture with woody twig stem,
 * individual veined lanceolate leaves, natural tonal diversity, and clean alpha silhouette.
 */
export function createBotanicalSprigTexture(species: 'olive' | 'birch'): THREE.CanvasTexture {
  const size = 768;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const rand = mulberry32(species === 'olive' ? 771 : 883);

  // Subtle central woody twig stem
  ctx.strokeStyle = species === 'olive' ? '#5c5346' : '#584a3c';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.94);
  ctx.quadraticCurveTo(size * 0.47, size * 0.52, size * 0.52, size * 0.14);
  ctx.stroke();

  const drawLeaf = (
    cx: number,
    cy: number,
    length: number,
    width: number,
    angle: number,
    shadeMix: number,
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Leaf gradient: rich deep conservatory olive sage or saturated sunlit alpine birch green (zero pale pastel!)
    const grad = ctx.createLinearGradient(0, 0, 0, -length);
    if (species === 'olive') {
      const base = shadeMix > 0.55 ? '#485b3c' : shadeMix > 0.3 ? '#303f29' : '#202b1b';
      const tip = shadeMix > 0.55 ? '#758863' : '#526344';
      grad.addColorStop(0, base);
      grad.addColorStop(1, tip);
    } else {
      const base = shadeMix > 0.55 ? '#2d531a' : shadeMix > 0.3 ? '#1e3c14' : '#162d0f';
      const tip = shadeMix > 0.55 ? '#527e28' : '#3a6120';
      grad.addColorStop(0, base);
      grad.addColorStop(1, tip);
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    if (species === 'olive') {
      // Narrow lanceolate Mediterranean olive leaf
      ctx.bezierCurveTo(-width, -length * 0.25, -width * 0.85, -length * 0.72, 0, -length);
      ctx.bezierCurveTo(width * 0.85, -length * 0.72, width, -length * 0.25, 0, 0);
    } else {
      // Diamond-ovate alpine birch leaf
      ctx.bezierCurveTo(-width * 1.15, -length * 0.2, -width * 0.9, -length * 0.62, 0, -length);
      ctx.bezierCurveTo(width * 0.9, -length * 0.62, width * 1.15, -length * 0.2, 0, 0);
    }
    ctx.closePath();
    ctx.fill();

    // Subtle central midrib vein
    ctx.strokeStyle = species === 'olive' ? 'rgba(195,208,175,0.48)' : 'rgba(195,216,125,0.45)';
    ctx.lineWidth = Math.max(1.5, width * 0.09);
    ctx.beginPath();
    ctx.moveTo(0, -length * 0.06);
    ctx.lineTo(0, -length * 0.9);
    ctx.stroke();

    ctx.restore();
  };

  // Place 11–13 opposite/alternating leaves along the twig for airy, realistic foliage
  const nodes = species === 'olive' ? 7 : 6;
  for (let i = 0; i < nodes; i++) {
    const t = 0.16 + (i / (nodes - 1)) * 0.66;
    const stemX = size * (0.5 - Math.sin(t * Math.PI) * 0.025 + (t - 0.5) * 0.02);
    const stemY = size * (0.9 - t * 0.72);
    const lenBase = species === 'olive' ? 158 - Math.abs(t - 0.45) * 66 : 138 - Math.abs(t - 0.4) * 56;
    const widBase = species === 'olive' ? lenBase * 0.25 : lenBase * 0.45;

    for (const side of [-1, 1]) {
      const ang = side * (0.68 + rand() * 0.48) + (t - 0.5) * 0.15;
      drawLeaf(
        stemX + side * 6,
        stemY + (rand() - 0.5) * 20,
        lenBase * (0.85 + rand() * 0.3),
        widBase * (0.88 + rand() * 0.24),
        ang,
        rand(),
      );
    }
  }
  // Terminal apex leaf
  drawLeaf(size * 0.515, size * 0.18, species === 'olive' ? 138 : 114, species === 'olive' ? 33 : 51, (rand() - 0.5) * 0.22, 0.85);

  // Add subtle cross sub-twig pairs so silhouette looks full from side angles
  for (let i = 0; i < 6; i++) {
    const cx = size * (0.30 + rand() * 0.40);
    const cy = size * (0.26 + rand() * 0.46);
    drawLeaf(cx, cy, 118 + rand() * 36, species === 'olive' ? 29 : 44, (rand() - 0.5) * 1.9, rand());
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tapered organic curved branch tube BufferGeometry between control points.
 */
function buildTaperedTube(
  curve: THREE.CatmullRomCurve3,
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
  uvRepeatY = 1,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    // Root flare at very base
    const flare = t < 0.12 && rStart > 0.12 ? 1.0 + Math.pow(1 - t / 0.12, 2.2) * 0.42 : 1.0;
    const r = (rStart + (rEnd - rStart) * Math.pow(t, 0.85)) * flare;

    for (let j = 0; j <= radialSegs; j++) {
      const v = (j / radialSegs) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);
      const nx = cos * N.x + sin * B.x;
      const ny = cos * N.y + sin * B.y;
      const nz = cos * N.z + sin * B.z;
      positions.push(p.x + r * nx, p.y + r * ny, p.z + r * nz);
      normals.push(nx, ny, nz);
      uvs.push(j / radialSegs, t * uvRepeatY);
      // Young wood is dark; only stout limbs carry the pale bark
      const old = THREE.MathUtils.smoothstep(r, 0.012, 0.045);
      colors.push(0.2 + 0.8 * old, 0.14 + 0.86 * old, 0.11 + 0.89 * old);
    }
  }

  for (let i = 1; i <= tubularSegs; i++) {
    for (let j = 1; j <= radialSegs; j++) {
      const a = (radialSegs + 1) * (i - 1) + (j - 1);
      const b = (radialSegs + 1) * i + (j - 1);
      const c = (radialSegs + 1) * i + j;
      const d = (radialSegs + 1) * (i - 1) + j;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

export interface TreeOptions {
  species: 'olive' | 'birch';
  height: number;
  seed: number;
  barkMaterial: THREE.MeshStandardMaterial;
  sprigTexture: THREE.CanvasTexture;
}

/**
 * Close-up-proof multi-order procedural tree (root flare → gnarled trunk → primary boughs
 * → secondary limbs → tertiary twigs → airy instanced botanical leaf-sprig cards with
 * interior crown ambient occlusion and gentle wind-sway vertex shader).
 */
export function buildSculpturalTree(opts: TreeOptions) {
  const { species, height, seed, barkMaterial, sprigTexture } = opts;
  const rand = mulberry32(seed);
  const woodParts: THREE.BufferGeometry[] = [];
  const canopyTips: Array<{ pos: THREE.Vector3; dir: THREE.Vector3; radius: number }> = [];

  const trunkR = species === 'olive' ? height * 0.048 : height * 0.028;
  const forkY = species === 'olive' ? height * 0.34 : height * 0.42;

  // Main trunk with natural organic curve
  const trunkPts = [
    new THREE.Vector3(0, -0.06, 0),
    new THREE.Vector3((rand() - 0.5) * 0.24, forkY * 0.36, (rand() - 0.5) * 0.24),
    new THREE.Vector3((rand() - 0.5) * 0.32, forkY * 0.72, (rand() - 0.5) * 0.32),
    new THREE.Vector3((rand() - 0.5) * 0.2, forkY, (rand() - 0.5) * 0.2),
  ];
  woodParts.push(buildTaperedTube(new THREE.CatmullRomCurve3(trunkPts), trunkR, trunkR * 0.62, 12, 12, 2.5));

  // Exposed organic root flares seated softly in soil (never shark fins overlapping pond curb!)
  const rootCount = species === 'olive' ? 4 : 3;
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + (rand() - 0.5) * 0.55;
    const len = trunkR * (1.7 + rand() * 0.7);
    woodParts.push(
      buildTaperedTube(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(a) * trunkR * 0.25, 0.28, Math.sin(a) * trunkR * 0.25),
          new THREE.Vector3(Math.cos(a) * len * 0.52, 0.08, Math.sin(a) * len * 0.52),
          new THREE.Vector3(Math.cos(a) * len, -0.06, Math.sin(a) * len),
        ]),
        trunkR * 0.42,
        trunkR * 0.14,
        7,
        8,
        1.0,
      ),
    );
  }

  const forkOrigin = trunkPts[trunkPts.length - 1];
  const primaryCount = species === 'olive' ? 6 : 5;

  for (let i = 0; i < primaryCount; i++) {
    const baseAngle = (i / primaryCount) * Math.PI * 2 + (rand() - 0.5) * 0.55;
    const spread = species === 'olive' ? 0.44 + rand() * 0.20 : 0.26 + rand() * 0.16;
    const len = height * (species === 'olive' ? 0.36 + rand() * 0.12 : 0.36 + rand() * 0.14);

    const pDir = new THREE.Vector3(Math.cos(baseAngle) * Math.sin(spread), Math.cos(spread), Math.sin(baseAngle) * Math.sin(spread)).normalize();
    const pMid = forkOrigin
      .clone()
      .addScaledVector(pDir, len * 0.52)
      .add(new THREE.Vector3((rand() - 0.5) * 0.45, 0.22, (rand() - 0.5) * 0.45));
    const pEnd = forkOrigin
      .clone()
      .addScaledVector(pDir, len)
      .add(new THREE.Vector3((rand() - 0.5) * 0.5, 0.25 + rand() * 0.25, (rand() - 0.5) * 0.5));

    const pRadius = trunkR * (0.44 + rand() * 0.12);
    // Reuse the tube's cached arc lengths when placing each child branch.
    const bough = new THREE.CatmullRomCurve3([forkOrigin, pMid, pEnd]);
    woodParts.push(buildTaperedTube(bough, pRadius, pRadius * 0.12, 12, 9, 2.0));

    // Secondary limbs radiating from mid & end of each primary bough
    const secCount = 4;
    for (let j = 0; j < secCount; j++) {
      const startT = 0.4 + (j / secCount) * 0.58;
      const secOrigin = bough.getPointAt(Math.min(0.99, startT));
      const yaw = baseAngle + (j % 2 === 0 ? 1 : -1) * (0.45 + rand() * 0.65);
      const elev = 0.25 + rand() * 0.68;
      const sDir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev)).normalize();
      const sLen = len * (0.42 + rand() * 0.24);
      const sMid = secOrigin.clone().addScaledVector(sDir, sLen * 0.5).add(new THREE.Vector3(0, 0.18, 0));
      const sEnd = secOrigin.clone().addScaledVector(sDir, sLen).add(new THREE.Vector3((rand() - 0.5) * 0.25, 0.1, (rand() - 0.5) * 0.25));
      const limb = new THREE.CatmullRomCurve3([secOrigin, sMid, sEnd]);
      woodParts.push(buildTaperedTube(limb, pRadius * 0.4, 0.007, 7, 6, 1.2));

      // Tertiary twigs bearing dense airy leaf sprigs
      for (let k = 0; k < 3; k++) {
        const twOrigin = limb.getPointAt(0.45 + k * 0.27);
        const tYaw = yaw + (rand() - 0.5) * 1.4;
        const tElev = 0.05 + rand() * 0.72;
        const tDir = new THREE.Vector3(Math.cos(tYaw) * Math.cos(tElev), Math.sin(tElev), Math.sin(tYaw) * Math.cos(tElev)).normalize();
        const tLen = 0.55 + rand() * 0.42;
        const tEnd = twOrigin.clone().addScaledVector(tDir, tLen);
        woodParts.push(buildTaperedTube(new THREE.CatmullRomCurve3([twOrigin, tEnd]), pRadius * 0.16, 0.009, 3, 4, 0.8));
        canopyTips.push({ pos: tEnd, dir: tDir, radius: species === 'olive' ? 0.85 : 0.72 });
      }
      // Extra mid-limb foliage cluster for Silver Birch so upper white forks feel naturally lush
      if (species === 'birch' && j >= 1) {
        canopyTips.push({ pos: sMid.clone(), dir: sDir, radius: 0.58 });
      }
    }
  }

  // Merge all bark branches into 1 crisp draw call
  const trunkGeo = mergeGeometries(woodParts, false);
  woodParts.forEach((g) => g.dispose());
  const trunkMesh = new THREE.Mesh(trunkGeo, barkMaterial);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;

  // Crossed-curved botanical leaf sprig cluster geometry (gives rich 3D volume from every viewing angle!)
  const makeCurvedSprig = (rotY: number) => {
    const g = new THREE.PlaneGeometry(0.68, 0.76, 2, 2);
    const pA = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pA.count; i++) {
      const px = pA.getX(i);
      const py = pA.getY(i);
      pA.setZ(i, -(px * px * 0.24 + py * py * 0.14));
    }
    g.rotateY(rotY);
    return g;
  };
  const sprA = makeCurvedSprig(0);
  const sprB = makeCurvedSprig(Math.PI * 0.48);
  const cardGeo = mergeGeometries([sprA, sprB], false)!;
  sprA.dispose();
  sprB.dispose();
  cardGeo.computeVertexNormals();
  // Gently bend leaf card normals outward/upward for soft continuous volumetric crown shading
  const posAttr = cardGeo.attributes.position as THREE.BufferAttribute;
  const nAttr = cardGeo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < nAttr.count; i++) {
    const px = posAttr.getX(i);
    const pz = posAttr.getZ(i);
    const v = new THREE.Vector3(px * 0.65 + nAttr.getX(i) * 0.30, 0.74, pz * 0.65 + 0.35).normalize();
    nAttr.setXYZ(i, v.x, v.y, v.z);
  }
  nAttr.needsUpdate = true;

  const uTimeUniform = { value: 0 };
  const leafMat = new THREE.MeshStandardMaterial({
    map: sprigTexture,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: species === 'olive' ? 0.68 : 0.62,
    metalness: 0.0,
    envMapIntensity: 0.44,
    // Subtle backlit subsurface glow mimicking sunlit skylight shining through translucent leaves
    emissive: species === 'olive' ? '#2c3820' : '#223818',
    emissiveIntensity: 0.16,
  });
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = uTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
           // Serene sheltered indoor-courtyard breeze (zero popping / zero flickering!)
           float swayPhase = uWindTime * 0.52 + instOrigin.x * 0.55 + instOrigin.z * 0.48 + instOrigin.y * 0.25;
           float swayWeight = smoothstep(2.0, 6.5, instOrigin.y) * (0.35 + 0.65 * uv.y);
           transformed.x += sin(swayPhase) * 0.011 * swayWeight;
           transformed.z += cos(swayPhase * 0.78) * 0.008 * swayWeight;
         #endif`,
      );
  };

  // Compute crown bounding center for realistic sun-top vs interior AO shading
  const crownCenter = new THREE.Vector3(0, height * 0.62, 0);
  // Slightly warm/ground courtyard silver birch bark so it never reads chalk-white under skylight
  const sprigsPerTip = species === 'olive' ? 24 : 28;
  const totalInstances = canopyTips.length * sprigsPerTip;
  const leafInst = new THREE.InstancedMesh(cardGeo, leafMat, totalInstances);
  leafInst.castShadow = true;
  leafInst.receiveShadow = true;
  leafInst.userData.skipGTAO = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let idx = 0;
  for (const tip of canopyTips) {
    for (let s = 0; s < sprigsPerTip; s++) {
      // Tightly bound around tertiary twigs so zero leaves detach or float in midair
      const r = Math.pow(rand(), 0.78) * (tip.radius * 0.52);
      const theta = rand() * Math.PI * 2;
      const phi = (rand() - 0.42) * Math.PI * 0.85;
      dummy.position.set(
        tip.pos.x + Math.cos(theta) * Math.cos(phi) * r,
        tip.pos.y + Math.sin(phi) * r * 0.56,
        tip.pos.z + Math.sin(theta) * Math.cos(phi) * r,
      );
      dummy.rotation.set(
        (rand() - 0.5) * 1.5,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 1.15,
      );
      const scale = (species === 'birch' ? 0.99 : 0.86) + rand() * 0.56;
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      leafInst.setMatrixAt(idx, dummy.matrix);

      // Rich natural botanical color contrast: deep cool-shaded interior, warm sunlit crown
      const distOut = dummy.position.distanceTo(crownCenter) / (height * 0.52);
      const sunLift = THREE.MathUtils.clamp((dummy.position.y - height * 0.4) / (height * 0.45), 0, 1);
      const ao = THREE.MathUtils.clamp(0.24 + distOut * 0.46 + sunLift * 0.30 + (rand() - 0.5) * 0.14, 0.24, 0.96);
      if (species === 'olive') {
        const warmShift = (rand() - 0.5) * 0.12;
        color.setRGB((0.56 + warmShift) * ao, (0.68 + warmShift * 0.5) * ao, (0.44 - warmShift * 0.4) * ao);
      } else {
        color.setRGB(0.48 * ao, 0.78 * ao, 0.36 * ao);
      }
      leafInst.setColorAt(idx, color);
      idx++;
    }
  }
  leafInst.instanceMatrix.needsUpdate = true;
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;

  const group = new THREE.Group();
  group.add(trunkMesh, leafInst);

  return {
    group,
    uTimeUniform,
    dispose: () => {
      trunkGeo.dispose();
      cardGeo.dispose();
      leafMat.dispose();
    },
  };
}

export function createCourtyardFoliage(
  barkOlive: THREE.MeshStandardMaterial,
  barkBirch: THREE.MeshStandardMaterial,
  _boulderMat: THREE.MeshStandardMaterial,
): FoliageSystem {
  const group = new THREE.Group();
  const oliveSprig = createBotanicalSprigTexture('olive');
  const birchSprig = createBotanicalSprigTexture('birch');

  // Sculptural Mediterranean Olive Tree seated squarely inside courtyard (zero glass poke-through!)
  const olive = buildSculpturalTree({
    species: 'olive',
    height: 5.2,
    seed: 101,
    barkMaterial: barkOlive,
    sprigTexture: oliveSprig,
  });
  olive.group.position.set(-33.65, 0.0, -7.2);
  group.add(olive.group);

  // Secondary graceful Silver Alpine Birch framing the opposite side of the rill
  const birch = buildSculpturalTree({
    species: 'birch',
    height: 6.2,
    seed: 211,
    barkMaterial: barkBirch,
    sprigTexture: birchSprig,
  });
  birch.group.position.set(-38.85, 0.0, -3.9);
  group.add(birch.group);

  // Soft feathered radial mossy soil decal blending seamlessly into the raked gravel (no hard brown pancake!)
  const sc = document.createElement('canvas');
  sc.width = sc.height = 128;
  const sctx = sc.getContext('2d')!;
  const sg = sctx.createRadialGradient(64, 64, 8, 64, 64, 64);
  sg.addColorStop(0, 'rgba(54,48,36,0.92)');
  sg.addColorStop(0.5, 'rgba(66,68,48,0.55)');
  sg.addColorStop(1, 'rgba(66,68,48,0.0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 128);
  const soilTex = new THREE.CanvasTexture(sc);
  soilTex.colorSpace = THREE.SRGBColorSpace;
  const soilMat = new THREE.MeshBasicMaterial({ map: soilTex, transparent: true, depthWrite: false });
  const soilGeo = new THREE.PlaneGeometry(3.1, 3.1);
  soilGeo.rotateX(-Math.PI / 2);
  const s1 = new THREE.Mesh(soilGeo, soilMat);
  s1.position.set(-33.65, 0.015, -7.2);
  s1.userData.skipGTAO = true;
  const s2 = new THREE.Mesh(soilGeo, soilMat);
  s2.scale.setScalar(0.88);
  s2.position.set(-38.85, 0.015, -3.9);
  s2.userData.skipGTAO = true;
  group.add(s1, s2);

  // Soft organic dappled-canopy shadow gobo over courtyard gravel (authentic sunlit leaf-dapple feel!)
  const dapCan = document.createElement('canvas');
  dapCan.width = dapCan.height = 256;
  const dCtx = dapCan.getContext('2d')!;
  dCtx.clearRect(0, 0, 256, 256);
  const dRand = mulberry32(409);
  for (let i = 0; i < 95; i++) {
    const dx = 18 + dRand() * 220;
    const dy = 18 + dRand() * 220;
    const rx = 12 + dRand() * 22;
    const ry = 8 + dRand() * 16;
    const a = dRand() * Math.PI;
    const grad = dCtx.createRadialGradient(dx, dy, 1, dx, dy, Math.max(rx, ry));
    grad.addColorStop(0.0, 'rgba(12,16,10,0.42)');
    grad.addColorStop(0.65, 'rgba(12,16,10,0.22)');
    grad.addColorStop(1.0, 'rgba(12,16,10,0.0)');
    dCtx.save();
    dCtx.translate(dx, dy);
    dCtx.rotate(a);
    dCtx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    dCtx.translate(-dx, -dy);
    dCtx.fillStyle = grad;
    dCtx.beginPath();
    dCtx.arc(dx, dy, Math.max(rx, ry), 0, Math.PI * 2);
    dCtx.fill();
    dCtx.restore();
  }
  const dapTex = new THREE.CanvasTexture(dapCan);
  dapTex.colorSpace = THREE.SRGBColorSpace;
  const dapMat = new THREE.MeshBasicMaterial({ map: dapTex, transparent: true, depthWrite: false });
  const dapGeo = new THREE.PlaneGeometry(11.4, 13.4);
  dapGeo.rotateX(-Math.PI / 2);
  const dapMesh = new THREE.Mesh(dapGeo, dapMat);
  dapMesh.position.set(-36.0, 0.011, -6.0);
  dapMesh.userData.skipGTAO = true;
  group.add(dapMesh);

  // Scattered fallen golden-olive & birch leaves + mossy pebbles nestled on courtyard gravel (260 instances!)
  // Pointed oval, slightly cupped, instead of a square chip
  const leafOutline = new THREE.Shape();
  leafOutline.moveTo(-0.045, 0);
  leafOutline.bezierCurveTo(-0.022, 0.030, 0.018, 0.026, 0.045, 0);
  leafOutline.bezierCurveTo(0.018, -0.026, -0.022, -0.030, -0.045, 0);
  const leafLitterGeo = new THREE.ShapeGeometry(leafOutline, 5);
  const cup = leafLitterGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cup.count; i++) cup.setZ(i, Math.abs(cup.getY(i)) * 0.35);
  leafLitterGeo.computeVertexNormals();
  leafLitterGeo.rotateX(-Math.PI / 2);
  const leafLitterMat = new THREE.MeshLambertMaterial({ color: '#b49e68', side: THREE.DoubleSide });
  const leafLitterCount = 260;
  const leafLitterInst = new THREE.InstancedMesh(leafLitterGeo, leafLitterMat, leafLitterCount);
  const llDummy = new THREE.Object3D();
  const llColor = new THREE.Color();
  const llRand = mulberry32(913);
  for (let i = 0; i < leafLitterCount; i++) {
    const aroundOlive = i % 3 === 0;
    const aroundBirch = i % 3 === 1;
    let lx: number;
    let lz: number;
    if (aroundOlive) {
      const a = llRand() * Math.PI * 2;
      const r = 0.65 + llRand() * 2.8;
      lx = -33.65 + Math.cos(a) * r;
      lz = -7.2 + Math.sin(a) * r;
    } else if (aroundBirch) {
      const a = llRand() * Math.PI * 2;
      const r = 0.55 + llRand() * 2.6;
      lx = -38.85 + Math.cos(a) * r;
      lz = -3.9 + Math.sin(a) * r;
    } else {
      lx = -41.4 + llRand() * 10.8;
      lz = -12.4 + llRand() * 12.8;
    }
    lx = THREE.MathUtils.clamp(lx, -41.6, -30.4);
    lz = THREE.MathUtils.clamp(lz, -12.6, 0.6);
    if (lx > -38.35 && lx < -34.25 && lz > -11.75 && lz < -2.05) {
      lx = lx < -36.3 ? -38.75 - llRand() * 1.4 : -33.85 + llRand() * 1.4;
    }
    llDummy.position.set(lx, -0.011 + llRand() * 0.004, lz);
    llDummy.rotation.set((llRand() - 0.5) * 0.25, llRand() * Math.PI * 2, (llRand() - 0.5) * 0.25);
    llDummy.scale.set(0.65 + llRand() * 0.85, 1.0, 0.65 + llRand() * 0.85);
    llDummy.updateMatrix();
    leafLitterInst.setMatrixAt(i, llDummy.matrix);
    const pick = i % 4;
    if (pick === 0) llColor.setRGB(0.64, 0.56, 0.34);
    else if (pick === 1) llColor.setRGB(0.50, 0.52, 0.32);
    else if (pick === 2) llColor.setRGB(0.46, 0.38, 0.26);
    else llColor.setRGB(0.42, 0.44, 0.40);
    leafLitterInst.setColorAt(i, llColor);
  }
  leafLitterInst.instanceMatrix.needsUpdate = true;
  if (leafLitterInst.instanceColor) leafLitterInst.instanceColor.needsUpdate = true;
  leafLitterInst.userData.skipGTAO = true;
  group.add(leafLitterInst);

  // Soft radial dark gravel contact-shadow decal grounding boulders & shrubs solidly!
  const csCan = document.createElement('canvas');
  csCan.width = csCan.height = 128;
  const csCtx = csCan.getContext('2d')!;
  const csg = csCtx.createRadialGradient(64, 64, 6, 64, 64, 64);
  csg.addColorStop(0, 'rgba(28,26,22,0.72)');
  csg.addColorStop(0.55, 'rgba(28,26,22,0.34)');
  csg.addColorStop(1, 'rgba(28,26,22,0.0)');
  csCtx.fillStyle = csg;
  csCtx.fillRect(0, 0, 128, 128);
  const boulderCsTex = new THREE.CanvasTexture(csCan);
  boulderCsTex.colorSpace = THREE.SRGBColorSpace;
  const boulderCsMat = new THREE.MeshBasicMaterial({ map: boulderCsTex, transparent: true, depthWrite: false });
  const boulderCsGeo = new THREE.PlaneGeometry(1, 1);
  boulderCsGeo.rotateX(-Math.PI / 2);

  // Ground contact-shadow decals for photogrammetry mossy rock clusters (real scanned GLBs loaded below!)
  const boulderSpecs: Array<[number, number, number, number, number]> = [
    [-32.1, 0.06, -4.6, 0.68, 11],
    [-39.8, 0.08, -8.8, 0.80, 23],
    [-36.5, 0.04, -12.4, 0.54, 37],
    [-31.6, 0.05, -1.6, 0.52, 43],
    [-40.2, 0.06, -1.0, 0.60, 59],
    [-32.9, 0.05, -3.3, 0.56, 67],
    [-39.6, 0.06, -11.2, 0.60, 73],
  ];
  for (const [bx, , bz, br] of boulderSpecs) {
    const bcs = new THREE.Mesh(boulderCsGeo, boulderCsMat);
    bcs.scale.setScalar(br * 2.5);
    bcs.position.set(bx, 0.012, bz);
    bcs.userData.skipGTAO = true;
    group.add(bcs);
  }
  for (const [sx, sz, scSz] of [[-31.6, -11.4, 1.55], [-40.6, -11.2, 1.70], [-31.8, -0.8, 1.45]]) {
    const scs = new THREE.Mesh(boulderCsGeo, boulderCsMat);
    scs.scale.setScalar(scSz);
    scs.position.set(sx, 0.012, sz);
    scs.userData.skipGTAO = true;
    group.add(scs);
  }

  // Dense natural arching ornamental grass tussock clumps nestled around boulders & rill edge
  const bladeGeo = new THREE.BufferGeometry();
  const bladePts = new Float32Array([
    -0.020, 0, 0, 0.020, 0, 0, -0.015, 0.19, 0.04,
    0.020, 0, 0, 0.015, 0.19, 0.04, -0.015, 0.19, 0.04,
    -0.015, 0.19, 0.04, 0.015, 0.19, 0.04, -0.008, 0.36, 0.13,
    0.015, 0.19, 0.04, 0.008, 0.36, 0.13, -0.008, 0.36, 0.13,
    -0.008, 0.36, 0.13, 0.008, 0.36, 0.13, 0.0, 0.50, 0.25,
  ]);
  bladeGeo.setAttribute('position', new THREE.BufferAttribute(bladePts, 3));
  bladeGeo.computeVertexNormals();

  const grassMat = new THREE.MeshStandardMaterial({
    color: '#6b7e54',
    roughness: 0.78,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const clumpCenters: Array<[number, number, number]> = [
    [-32.5, -4.3, 0.95],
    [-33.6, -5.0, 0.8],
    [-38.6, -8.3, 1.05],
    [-39.6, -9.1, 0.85],
    [-36.5, -10.8, 0.9],
    [-32.2, -1.6, 0.8],
    [-39.4, -1.2, 0.85],
    [-34.6, -8.3, 0.75],
    [-38.2, -3.5, 0.8],
    [-33.3, -9.6, 0.7],
  ];
  const bladesPerClump = 24;
  const grassCount = clumpCenters.length * bladesPerClump;
  const grassInst = new THREE.InstancedMesh(bladeGeo, grassMat, grassCount);
  grassInst.receiveShadow = true;
  const gRand = mulberry32(997);
  const dummy = new THREE.Object3D();
  const gCol = new THREE.Color();
  let gi = 0;
  for (const [cx, cz, scaleFactor] of clumpCenters) {
    for (let b = 0; b < bladesPerClump; b++) {
      const ang = (b / bladesPerClump) * Math.PI * 2 + (gRand() - 0.5) * 0.4;
      const rad = gRand() * 0.18;
      dummy.position.set(cx + Math.cos(ang) * rad, 0.0, cz + Math.sin(ang) * rad);
      // Outward fountain splay like real Japanese Hakonechloa / Carex grass!
      dummy.rotation.set(0.28 + gRand() * 0.42, ang, (gRand() - 0.5) * 0.18);
      dummy.scale.set(
        (0.75 + gRand() * 0.4) * scaleFactor,
        (0.65 + gRand() * 0.65) * scaleFactor,
        (0.8 + gRand() * 0.5) * scaleFactor,
      );
      dummy.updateMatrix();
      grassInst.setMatrixAt(gi, dummy.matrix);
      const tint = 0.68 + gRand() * 0.48;
      gCol.setRGB(0.42 * tint, 0.54 * tint, 0.30 * tint);
      grassInst.setColorAt(gi, gCol);
      gi++;
    }
  }
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  group.add(grassInst);

  // Lush bevelled dark-granite garden stepping stones recessed solidly into the gravel clear of water
  const stepMat = new THREE.MeshStandardMaterial({ color: '#5c5851', roughness: 0.86, metalness: 0.04 });
  const stepGeo = new THREE.CylinderGeometry(0.46, 0.52, 0.12, 16);
  const stepCoords: Array<[number, number]> = [
    [-32.2, -10.8], [-33.3, -11.4], [-34.6, -11.7], [-38.1, -11.6], [-39.4, -11.2], [-40.4, -10.5],
  ];
  stepCoords.forEach(([sx, sz], i) => {
    const m = new THREE.Mesh(stepGeo, stepMat);
    m.position.set(sx, 0.04, sz);
    m.rotation.y = i * 0.9;
    m.scale.set(1.15, 1, 0.82);
    m.receiveShadow = true;
    m.castShadow = true;
    group.add(m);
  });

  // Stream REAL studio-scanned Poly Haven CC0 Botanical Understory & Mossy Alpine Rocks into Courtyard!
  loadPHModel('calathea_orbifolia_01', { targetHeight: 0.78, castShadow: true, doubleSideFoliage: true })
    .then((proto) => {
      for (const [cx, cz, s, ry] of [
        [-32.6, -3.4, 1.05, 0.4], [-34.0, -9.8, 0.92, 1.8], [-39.4, -9.2, 1.12, 2.7],
        [-38.8, -1.8, 0.88, 0.9], [-32.2, -7.2, 0.96, 3.6], [-40.8, -7.4, 0.84, 1.1],
        [-31.4, -5.8, 0.90, 2.9], [-33.8, -1.2, 0.86, 4.2],
      ]) {
        const p = proto.clone(true); p.position.set(cx, 0, cz); p.scale.setScalar(s); p.rotation.y = ry; group.add(p);
      }
    }).catch(() => {});
  loadPHModel('fern_02', { targetHeight: 0.68, castShadow: true, doubleSideFoliage: true })
    .then((proto) => {
      for (const [fx, fz, s, ry] of [
        [-33.6, -5.0, 1.0, 0.6], [-34.6, -1.9, 0.85, 2.1], [-38.9, -6.4, 1.08, 1.3],
        [-40.4, -4.6, 0.9, 3.9], [-32.4, -10.2, 0.92, 0.2], [-39.8, -1.2, 0.82, 4.4],
        [-31.5, -2.4, 0.88, 1.7], [-31.4, -8.8, 0.94, 3.1], [-40.8, -2.8, 0.90, 0.8],
        [-37.5, -12.0, 0.96, 2.4],
      ]) {
        const p = proto.clone(true); p.position.set(fx, 0, fz); p.scale.setScalar(s); p.rotation.y = ry; group.add(p);
      }
    }).catch(() => {});
  loadPHModel('shrub_02', { targetHeight: 1.15, castShadow: true, doubleSideFoliage: true })
    .then((proto) => {
      for (const [sx, sz, s, ry] of [
        [-31.6, -11.4, 1.0, 0.5], [-40.6, -11.2, 1.1, 2.2], [-31.8, -0.8, 0.92, 1.6],
        [-40.4, -0.4, 0.96, 3.4], [-31.3, -4.2, 0.86, 4.1],
      ]) {
        const p = proto.clone(true); p.position.set(sx, 0, sz); p.scale.setScalar(s); p.rotation.y = ry; group.add(p);
      }
    }).catch(() => {});
  loadPHModel('rock_moss_set_01', { targetHeight: 0.68, castShadow: true })
    .then((proto) => {
      const placements: Array<[number, number, number, number, number]> = [
        [-32.1, -0.02, -4.6, 1.18, 0.3],
        [-39.8, -0.02, -8.8, 1.35, 1.9],
        [-36.5, -0.02, -12.4, 0.8, 3.1],
        [-31.6, -0.02, -1.6, 0.88, 4.4],
        [-40.2, -0.02, -1.0, 1.05, 5.2],
        [-32.9, -0.02, -3.3, 0.95, 0.8],
        [-39.6, -0.02, -11.2, 1.02, 2.1],
      ];
      for (const [rx, ry, rz, s, rotY] of placements) {
        const r = proto.clone(true);
        r.position.set(rx, ry - 0.12 * s, rz); // bedded in the soil: their undersides curve up
        r.scale.setScalar(s);
        r.rotation.y = rotY;
        group.add(r);
      }
    }).catch(() => {});

  // Rebuilt Courtyard Conservatory Ivy: dense heart-shaped ivy cluster texture + horizontal transom runner vines + asymmetrical swags + 6 butterflies!
  const createIvyClusterTexture = () => {
    const sz = 512;
    const c = document.createElement('canvas');
    c.width = c.height = sz;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, sz, sz);
    const r = mulberry32(319);
    const drawIvyLeaf = (cx: number, cy: number, rad: number, ang: number, mixShade: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      const g = ctx.createRadialGradient(0, -rad * 0.15, rad * 0.08, 0, 0, rad * 1.15);
      if (mixShade > 0.55) {
        g.addColorStop(0, '#5a8238'); g.addColorStop(1, '#315022');
      } else {
        g.addColorStop(0, '#3e6228'); g.addColorStop(1, '#203616');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, rad * 0.72);
      ctx.bezierCurveTo(-rad * 0.95, rad * 0.45, -rad * 1.1, -rad * 0.1, -rad * 0.62, -rad * 0.34);
      ctx.bezierCurveTo(-rad * 0.52, -rad * 0.78, -rad * 0.25, -rad * 0.75, 0, -rad * 1.05);
      ctx.bezierCurveTo(rad * 0.25, -rad * 0.75, rad * 0.52, -rad * 0.78, rad * 0.62, -rad * 0.34);
      ctx.bezierCurveTo(rad * 1.1, -rad * 0.1, rad * 0.95, rad * 0.45, 0, rad * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(182,208,140,0.42)';
      ctx.lineWidth = Math.max(1.5, rad * 0.045);
      ctx.beginPath(); ctx.moveTo(0, rad * 0.6); ctx.lineTo(0, -rad * 0.85); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, rad * 0.18); ctx.lineTo(-rad * 0.52, -rad * 0.18); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, rad * 0.18); ctx.lineTo(rad * 0.52, -rad * 0.18); ctx.stroke();
      ctx.restore();
    };
    // Dense overlapping rosette cluster filling ~75% of texture alpha cleanly
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + (r() - 0.5) * 0.35;
      const d = (0.10 + r() * 0.28) * sz;
      drawIvyLeaf(sz * 0.5 + Math.cos(a) * d, sz * 0.5 + Math.sin(a) * d, 56 + r() * 34, a + (r() - 0.5) * 0.6, r());
    }
    drawIvyLeaf(sz * 0.5, sz * 0.5, 72, (r() - 0.5) * 0.5, 0.85);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const ivyTex = createIvyClusterTexture();
  const vineGroup = new THREE.Group();
  const vineStemMat = new THREE.MeshLambertMaterial({ color: '#3d2e22' });
  const vineTimeUniform = { value: 0 };
  const vineLeafMat = new THREE.MeshLambertMaterial({
    color: '#93a07c',
    emissive: '#26301c',
    emissiveIntensity: 0.34,
    map: ivyTex,
    alphaTest: 0.44,
    side: THREE.DoubleSide,
  });
  vineLeafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uVineTime = vineTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uVineTime;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           vec4 iw = instanceMatrix * vec4(transformed, 1.0);
           float hangW = clamp((5.40 - iw.y) * 0.55, 0.0, 1.0);
           float sw = sin(uVineTime * 1.15 + iw.x * 0.7 + iw.z * 0.9) * 0.045 * hangW * hangW;
           transformed.x += sw;
         #endif`,
      );
    // Leaves face the light from either side; flat cards would turn black from behind
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec3 leafUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
      normal = normalize( mix( normal * ( dot( normal, leafUp ) < 0.0 ? -1.0 : 1.0 ), leafUp, 0.5 ) );`);
  };
  const vineStemGeos: THREE.BufferGeometry[] = [];
  const vineRand = mulberry32(819);
  const vMatrices: THREE.Matrix4[] = [];
  const vColors: THREE.Color[] = [];
  const vDummy = new THREE.Object3D();

  const pushIvyCluster = (px: number, py: number, pz: number, sc: number, rotX = 0, rotY = 0, rotZ = 0) => {
    const pad = 0.24 * sc + 0.08;
    const cx = THREE.MathUtils.clamp(px, -42.0 + pad, -30.0 - pad);
    const cz = THREE.MathUtils.clamp(pz, -13.0 + pad, 1.0 - pad);
    vDummy.position.set(cx, py, cz);
    vDummy.rotation.set(rotX, rotY, rotZ);
    vDummy.scale.setScalar(sc);
    vDummy.updateMatrix();
    vMatrices.push(vDummy.matrix.clone());
    const shade = 0.72 + vineRand() * 0.38;
    vColors.push(new THREE.Color().setRGB(shade * 0.84, shade, shade * 0.74));
  };

  // Horizontal woody runner vines strictly hugging the steel transom header (y = 5.42) along all 4 sides
  // WITH strongly asymmetric lush swags near climbing mullions & clean open architectural glass spans in between!
  const addRunnerEdge = (p0: THREE.Vector3, p1: THREE.Vector3, inward: THREE.Vector3, lenM: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector3().lerpVectors(p0, p1, t).addScaledVector(inward, 0.20 + Math.sin(t * Math.PI * 3) * 0.03));
    }
    vineStemGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.024, 5, false));
    const count = Math.floor(lenM * 2.8);
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const nearEnd = Math.min(t, 1 - t);
      const nearMid = Math.abs(t - 0.5);
      if (nearEnd > 0.24 && nearMid > 0.12 && vineRand() < 0.22) continue;
      const pt = new THREE.Vector3().lerpVectors(p0, p1, t).addScaledVector(inward, 0.15);
      const cornerBoost = 1.0 + Math.pow(Math.max(0, 1 - nearEnd * 3.5), 1.8) * 0.55;
      // Tighter overlapping darker-backed ivy rosettes along upper steel transom (zero sparse cutouts!)
      pushIvyCluster(pt.x, pt.y - 0.03 + (vineRand() - 0.5) * 0.10, pt.z, (0.68 + vineRand() * 0.26) * cornerBoost, (vineRand() - 0.5) * 0.42, vineRand() * Math.PI, (vineRand() - 0.5) * 0.36);
      pushIvyCluster(pt.x + (vineRand() - 0.5) * 0.14, pt.y - 0.14 + (vineRand() - 0.5) * 0.08, pt.z, (0.56 + vineRand() * 0.22) * cornerBoost, (vineRand() - 0.5) * 0.45, vineRand() * Math.PI, (vineRand() - 0.5) * 0.36);
      const doDrape = nearEnd < 0.16 || (nearMid < 0.08 && vineRand() < 0.72) || vineRand() < 0.22;
      if (doDrape) {
        const drop = (0.38 + vineRand() * 0.92) * cornerBoost;
        const dc = new THREE.CatmullRomCurve3([
          pt.clone(),
          pt.clone().add(new THREE.Vector3((vineRand() - 0.5) * 0.14, -drop * 0.5, (vineRand() - 0.5) * 0.14)).addScaledVector(inward, 0.06),
          pt.clone().add(new THREE.Vector3((vineRand() - 0.5) * 0.18, -drop, (vineRand() - 0.5) * 0.18)).addScaledVector(inward, 0.10),
        ]);
        vineStemGeos.push(new THREE.TubeGeometry(dc, 6, 0.013, 4, false));
        const steps = 3 + Math.floor(drop * 2.6);
        for (let k = 1; k <= steps; k++) {
          const dt = k / steps;
          const dp = dc.getPointAt(dt);
          pushIvyCluster(dp.x, dp.y, dp.z, (0.54 + vineRand() * 0.24) * (1.08 - dt * 0.46), (vineRand() - 0.5) * 0.45, vineRand() * Math.PI * 2, (vineRand() - 0.5) * 0.4);
        }
      }
    }
  };
  // 6 gnarled dark-brown woody climbing vine stems rooted in courtyard soil climbing up steel corner & mid mullions!
  const climberSpecs: Array<[number, number, number, number]> = [
    [-41.82, -12.82, 1, 1],
    [-30.18, -12.82, -1, 1],
    [-41.82, 0.82, 1, -1],
    [-30.18, 0.82, -1, -1],
    [-36.0, -12.82, 0, 1],
    [-41.82, -6.0, 1, 0],
  ];
  for (const [cx, cz, inX, inZ] of climberSpecs) {
    const cPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 10; s++) {
      const f = s / 10;
      const y = 0.08 + f * 5.34;
      const twist = Math.sin(f * Math.PI * 2.8 + cx * 0.3) * 0.09;
      cPts.push(new THREE.Vector3(cx + inX * 0.20 + (inZ !== 0 ? twist : 0), y, cz + inZ * 0.20 + (inX !== 0 ? twist : 0)));
    }
    const cCurve = new THREE.CatmullRomCurve3(cPts);
    vineStemGeos.push(new THREE.TubeGeometry(cCurve, 18, 0.026, 6, false));
    // Secondary branching runner twisting alongside main stem
    const bPts = cPts.map((p, idx) => p.clone().add(new THREE.Vector3(inZ * Math.cos(idx * 1.1) * 0.055, 0, inX * Math.sin(idx * 1.1) * 0.055)));
    vineStemGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bPts), 14, 0.015, 5, false));
    for (let k = 1; k <= 16; k++) {
      const f = k / 16;
      const cp = cCurve.getPointAt(f);
      const leafSc = 0.38 + Math.sin(f * Math.PI * 0.85) * 0.34 + vineRand() * 0.14;
      pushIvyCluster(
        cp.x + inX * 0.06 + (vineRand() - 0.5) * 0.12,
        cp.y,
        cp.z + inZ * 0.06 + (vineRand() - 0.5) * 0.12,
        leafSc,
        (vineRand() - 0.5) * 0.4,
        vineRand() * Math.PI * 2,
        (vineRand() - 0.5) * 0.4,
      );
    }
  }
  addRunnerEdge(new THREE.Vector3(-41.9, 5.34, -12.9), new THREE.Vector3(-30.1, 5.34, -12.9), new THREE.Vector3(0, 0, 1), 11.8);
  addRunnerEdge(new THREE.Vector3(-41.9, 5.34, 0.9), new THREE.Vector3(-30.1, 5.34, 0.9), new THREE.Vector3(0, 0, -1), 11.8);
  addRunnerEdge(new THREE.Vector3(-41.9, 5.34, -12.9), new THREE.Vector3(-41.9, 5.34, 0.9), new THREE.Vector3(1, 0, 0), 13.8);
  addRunnerEdge(new THREE.Vector3(-30.1, 5.34, -12.9), new THREE.Vector3(-30.1, 5.34, 0.9), new THREE.Vector3(-1, 0, 0), 13.8);

  const mergedVineStems = mergeGeometries(vineStemGeos, false);
  vineStemGeos.forEach((g) => g.dispose());
  if (mergedVineStems) {
    const sm = new THREE.Mesh(mergedVineStems, vineStemMat);
    sm.userData.skipReflector = true;
    vineGroup.add(sm);
  }
  const vineLeafGeo = new THREE.PlaneGeometry(0.42, 0.42);
  const vineLeafInst = new THREE.InstancedMesh(vineLeafGeo, vineLeafMat, vMatrices.length);
  for (let i = 0; i < vMatrices.length; i++) {
    vineLeafInst.setMatrixAt(i, vMatrices[i]);
    vineLeafInst.setColorAt(i, vColors[i]);
  }
  vineLeafInst.instanceMatrix.needsUpdate = true;
  if (vineLeafInst.instanceColor) vineLeafInst.instanceColor.needsUpdate = true;
  vineLeafInst.userData.skipGTAO = true;
  vineLeafInst.userData.skipReflector = true;
  vineGroup.add(vineLeafInst);
  group.add(vineGroup);

  // Delicate sunlit courtyard butterflies drifting softly above ferns & mossy boulders
  const bfCount = 6;
  const bfWingGeo = new THREE.PlaneGeometry(0.06, 0.045);
  const bfMat = new THREE.MeshBasicMaterial({ color: '#f3e1ab', side: THREE.DoubleSide });
  const bfInst = new THREE.InstancedMesh(bfWingGeo, bfMat, bfCount * 2);
  bfInst.userData.skipGTAO = true;
  bfInst.userData.skipReflector = true;
  group.add(bfInst);
  const bfDummy = new THREE.Object3D();

  return {
    group,
    update: (time: number) => {
      olive.uTimeUniform.value = time;
      birch.uTimeUniform.value = time + 1.4;
      vineTimeUniform.value = time;
      for (let i = 0; i < bfCount; i++) {
        const ph = time * (0.45 + (i % 3) * 0.12) + i * 1.4;
        const bx = -36.0 + Math.sin(ph) * 2.8 + (i - 2.5) * 0.65;
        const bz = -6.0 + Math.cos(ph * 0.72) * 3.8;
        const by = 0.85 + Math.sin(ph * 1.9) * 0.36;
        const flap = Math.sin(time * 16.0 + i * 2.3) * 0.85;
        for (const side of [-1, 1]) {
          bfDummy.position.set(bx + side * 0.024, by, bz);
          bfDummy.rotation.set(0.35, ph, side * flap);
          bfDummy.scale.setScalar(1.0);
          bfDummy.updateMatrix();
          bfInst.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), bfDummy.matrix);
        }
      }
      bfInst.instanceMatrix.needsUpdate = true;
    },
    dispose: () => {
      olive.dispose();
      birch.dispose();
      oliveSprig.dispose();
      birchSprig.dispose();
      soilTex.dispose();
      soilGeo.dispose();
      boulderCsTex.dispose();
      boulderCsGeo.dispose();
      boulderCsMat.dispose();
      soilMat.dispose();
      bladeGeo.dispose();
      grassMat.dispose();
      stepGeo.dispose();
      stepMat.dispose();
      dapTex.dispose();
      dapMat.dispose();
      dapGeo.dispose();
      leafLitterGeo.dispose();
      leafLitterMat.dispose();
      ivyTex.dispose();
      mergedVineStems?.dispose();
      vineStemMat.dispose();
      vineLeafGeo.dispose();
      vineLeafMat.dispose();
      bfWingGeo.dispose();
      bfMat.dispose();
    },
  };
}
