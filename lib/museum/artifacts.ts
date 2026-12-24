import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The objects in the four showcases. Each stands on y = 0 and is 0.5–0.65 m tall. */
export interface Artifact {
  object: THREE.Object3D;
  dispose: () => void;
}

export interface ArtifactMaterials {
  brass: THREE.Material;
  bronzeDark: THREE.Material;
  stone: THREE.Material;
}

const random = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

function collect() {
  const owned: Array<{ dispose: () => void }> = [];
  return {
    own: <T extends { dispose: () => void }>(item: T): T => {
      owned.push(item);
      return item;
    },
    dispose: () => owned.forEach((o) => o.dispose()),
  };
}

const shadowed = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

/** Six-sided quartz point: slightly tapered prism with an off-centre tip. */
function quartzPoint(radius: number, height: number, rand: () => number): THREE.BufferGeometry {
  const ring = (y: number, r: number) => Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2;
    const uneven = i % 2 ? 0.88 : 1.06; // natural faces alternate wide and narrow
    return new THREE.Vector3(Math.cos(a) * r * uneven, y, Math.sin(a) * r * uneven);
  });
  const base = ring(0, radius);
  const shoulder = ring(height * 0.72, radius * 0.9).map((p) => p.setY(p.y + (rand() - 0.5) * radius * 0.8));
  const tip = new THREE.Vector3((rand() - 0.5) * radius * 0.7, height, (rand() - 0.5) * radius * 0.7);
  const pos: number[] = [];
  const tri = (...v: THREE.Vector3[]) => v.forEach((p) => pos.push(p.x, p.y, p.z));
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    tri(base[i], shoulder[i], base[j]);
    tri(base[j], shoulder[i], shoulder[j]);
    tri(shoulder[i], tip, shoulder[j]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals(); // unindexed: every facet stays flat
  return geo;
}

function crystal(mats: ArtifactMaterials): Artifact {
  const { own, dispose } = collect();
  const group = new THREE.Group();
  const rand = random(41);
  const points: THREE.BufferGeometry[] = [];
  const place = (radius: number, height: number, x: number, z: number, lean: number, turn: number) => {
    const g = quartzPoint(radius, height, rand);
    g.rotateY(rand() * Math.PI);
    g.rotateZ(-lean);
    g.rotateY(turn);
    g.translate(x, 0.045, z);
    points.push(g);
  };
  place(0.062, 0.52, 0.0, 0.0, 0.05, 0);
  place(0.048, 0.4, 0.075, 0.02, 0.24, 0.2);
  place(0.043, 0.34, -0.07, 0.035, 0.3, 2.7);
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2 + rand() * 0.5;
    const d = 0.075 + rand() * 0.075;
    place(0.013 + rand() * 0.018, 0.1 + rand() * 0.15, Math.cos(a) * d, -Math.sin(a) * d, 0.35 + rand() * 0.45, a);
  }
  const quartz = own(new THREE.MeshPhysicalMaterial({
    color: '#dfeaf1', roughness: 0.05, metalness: 0, ior: 1.55, envMapIntensity: 2.2,
    transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: true,
  }));
  // Milky towards the root, clear at the tip, brighter where facets are seen edge-on
  quartz.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRise;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRise = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRise;')
      .replace('#include <opaque_fragment>', `float milk = 1.0 - smoothstep( 0.04, 0.26, vRise );
        float edge = pow( 1.0 - abs( dot( normalize( vViewPosition ), normal ) ), 2.0 );
        diffuseColor.a = clamp( 0.34 + milk * 0.6 + edge * 0.55, 0.0, 1.0 );
        #include <opaque_fragment>`);
  };
  const cluster = shadowed(own(mergeGeometries(points)!), quartz);
  points.forEach((g) => g.dispose());
  const rock = own(new THREE.IcosahedronGeometry(0.17, 3));
  const p = rock.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const bump = 1 + 0.12 * Math.sin(x * 31 + z * 17) * Math.cos(y * 27 + x * 13) + 0.06 * Math.sin(z * 58 + y * 41);
    p.setXYZ(i, x * bump * 1.12, Math.max(-0.02, y * bump * 0.42 + 0.03), z * bump);
  }
  rock.computeVertexNormals();
  // Pale granite matrix, speckled per facet
  const flat = own(rock.index ? rock.toNonIndexed() : rock.clone());
  flat.computeVertexNormals();
  const speck: number[] = [];
  for (let i = 0; i < flat.attributes.position.count; i += 3) {
    const t = 0.16 + rand() * 0.16;
    for (let k = 0; k < 3; k++) speck.push(t, t * 0.97, t * 0.92);
  }
  flat.setAttribute('color', new THREE.Float32BufferAttribute(speck, 3));
  const granite = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
  group.add(shadowed(flat, granite), cluster);
  return { object: group, dispose };
}

/** Planispheric astrolabe: ringed mother plate, pierced rete, rule and throne on a stand. */
function astrolabe(mats: ArtifactMaterials): Artifact {
  const { own, dispose } = collect();
  const group = new THREE.Group();
  const disc = new THREE.Group();
  const R = 0.215;
  const bright: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const at = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0) => g.translate(x, y, z);
  const bar = (len: number, w: number, angle: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(len, w, 0.004);
    g.rotateZ(angle);
    return at(g, x, y, z);
  };
  const plate = new THREE.CylinderGeometry(R, R, 0.012, 72);
  plate.rotateX(Math.PI / 2);
  dark.push(plate);
  bright.push(new THREE.TorusGeometry(R, 0.011, 12, 96));
  bright.push(at(new THREE.TorusGeometry(R * 0.86, 0.0022, 6, 96), 0, 0, 0.0075));
  // Degree marks, every third one longer
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const len = i % 6 === 0 ? 0.021 : i % 3 === 0 ? 0.015 : 0.009;
    const r = R * 0.955 - len / 2;
    bright.push(bar(len, 0.0016, a, Math.cos(a) * r, Math.sin(a) * r, 0.0075));
  }
  // Rete: ecliptic ring off-centre, spokes and star pointers
  bright.push(at(new THREE.TorusGeometry(R * 0.5, 0.0055, 8, 64), 0, R * 0.26, 0.013));
  bright.push(at(new THREE.TorusGeometry(R * 0.78, 0.0038, 8, 80), 0, 0, 0.013));
  bright.push(bar(R * 1.56, 0.007, 0, 0, 0, 0.013), bar(R * 1.56, 0.007, Math.PI / 2, 0, 0, 0.013));
  for (let i = 0; i < 11; i++) {
    const a = 0.35 + (i / 11) * Math.PI * 2;
    const star = new THREE.ConeGeometry(0.0075, 0.045, 4);
    star.rotateZ(a - Math.PI / 2 + 0.7);
    bright.push(at(star, Math.cos(a) * R * 0.66, Math.sin(a) * R * 0.66, 0.013));
  }
  bright.push(bar(R * 1.86, 0.013, 0.62, 0, 0, 0.019));
  const pin = new THREE.CylinderGeometry(0.012, 0.014, 0.03, 20);
  pin.rotateX(Math.PI / 2);
  bright.push(at(pin, 0, 0, 0.014));
  // Throne and suspension ring
  bright.push(at(new THREE.CylinderGeometry(0.016, 0.052, 0.045, 5), 0, R + 0.026, 0));
  bright.push(at(new THREE.TorusGeometry(0.026, 0.0045, 8, 36), 0, R + 0.07, 0));
  const front = own(mergeGeometries(bright.map((g) => g.toNonIndexed()))!);
  const back = own(mergeGeometries(dark.map((g) => g.toNonIndexed()))!);
  [...bright, ...dark].forEach((g) => g.dispose());
  const reverse = shadowed(front, mats.brass); // engraved on both faces
  reverse.rotation.y = Math.PI;
  disc.add(shadowed(front, mats.brass), reverse, shadowed(back, mats.bronzeDark));
  disc.position.y = 0.3;
  disc.rotation.x = -0.16;
  // Stand: foot, stem and a cradle behind the plate
  const foot = own(new THREE.CylinderGeometry(0.1, 0.115, 0.02, 48));
  foot.translate(0, 0.01, -0.03);
  const stem = own(new THREE.CylinderGeometry(0.009, 0.013, 0.24, 16));
  stem.translate(0, 0.13, -0.045);
  group.add(disc, shadowed(foot, mats.bronzeDark), shadowed(stem, mats.brass));
  return { object: group, dispose };
}

/** Ammonite: a ribbed logarithmic spiral, polished, upright on a small bracket. */
function ammonite(mats: ArtifactMaterials): Artifact {
  const { own, dispose } = collect();
  const group = new THREE.Group();
  const TURNS = 5.1;
  const ALONG = 620;
  const AROUND = 22;
  const growth = Math.log(1.9) / (Math.PI * 2); // each whorl 1.9 times the last
  const end = TURNS * Math.PI * 2;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const outer = 0.165;
  const tone = new THREE.Color();
  for (let i = 0; i <= ALONG; i++) {
    const a = (i / ALONG) * end;
    const centre = outer * Math.exp(growth * (a - end));
    const rib = Math.pow(0.5 + 0.5 * Math.sin(a * 6.62), 1.4);
    const tube = centre * 0.325; // whorls just touch
    for (let j = 0; j <= AROUND; j++) {
      const b = (j / AROUND) * Math.PI * 2;
      const ribbed = tube * (1 + 0.1 * rib * (0.35 + 0.65 * Math.max(0, Math.cos(b) * 0.5 + 0.5)));
      const r = centre + Math.cos(b) * ribbed;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, Math.sin(b) * ribbed * 0.92);
      const swirl = 0.5 + 0.5 * Math.sin(a * 2.3 + Math.sin(b * 2) * 0.8);
      tone.set('#6d4a2c').lerp(new THREE.Color('#c9a878'), 0.25 + 0.55 * rib).lerp(new THREE.Color('#8a4a2a'), swirl * 0.3).multiplyScalar(0.28 + 0.72 * Math.pow(Math.max(0, 1 - Math.abs(Math.cos(b))), 0.55));
      col.push(tone.r, tone.g, tone.b);
    }
  }
  for (let i = 0; i < ALONG; i++) {
    for (let j = 0; j < AROUND; j++) {
      const k = i * (AROUND + 1) + j;
      idx.push(k, k + 1, k + AROUND + 1, k + 1, k + AROUND + 2, k + AROUND + 1);
    }
  }
  // Close the mouth
  const mouth = ALONG * (AROUND + 1);
  const hub = pos.length / 3;
  pos.push(Math.cos(end) * outer, Math.sin(end) * outer, 0);
  tone.set('#4a3220');
  col.push(tone.r, tone.g, tone.b);
  for (let j = 0; j < AROUND; j++) idx.push(hub, mouth + j + 1, mouth + j);
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const shellMat = own(new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.22, side: THREE.DoubleSide,
  }));
  const shell = shadowed(geo, shellMat);
  shell.position.set(-0.01, 0.31, 0);
  shell.rotation.set(-0.08, 0, -0.5);
  const foot = own(new THREE.BoxGeometry(0.2, 0.028, 0.13));
  foot.translate(0, 0.014, 0);
  const prong = (x: number) => {
    const g = own(new THREE.CylinderGeometry(0.005, 0.006, 0.1, 10));
    g.rotateZ(x > 0 ? -0.35 : 0.35);
    g.translate(x, 0.07, 0);
    return shadowed(g, mats.brass);
  };
  group.add(shell, shadowed(foot, mats.bronzeDark), prong(0.055), prong(-0.055));
  return { object: group, dispose };
}

/** Obsidian vessel, turned on a lathe and polished to a dark mirror. */
function vessel(): Artifact {
  const { own, dispose } = collect();
  const profile = new THREE.SplineCurve([
    new THREE.Vector2(0.001, 0), new THREE.Vector2(0.075, 0.002), new THREE.Vector2(0.084, 0.014),
    new THREE.Vector2(0.12, 0.09), new THREE.Vector2(0.168, 0.21), new THREE.Vector2(0.158, 0.32),
    new THREE.Vector2(0.09, 0.405), new THREE.Vector2(0.056, 0.46), new THREE.Vector2(0.062, 0.51),
    new THREE.Vector2(0.088, 0.545), new THREE.Vector2(0.085, 0.552), new THREE.Vector2(0.052, 0.51),
    new THREE.Vector2(0.044, 0.44),
  ]);
  const geo = own(new THREE.LatheGeometry(profile.getPoints(90), 96));
  const mat = own(new THREE.MeshPhysicalMaterial({
    color: '#07080b', roughness: 0.16, metalness: 0, ior: 1.5, envMapIntensity: 0.9,
    side: THREE.DoubleSide,
  }));
  return { object: shadowed(geo, mat), dispose };
}

export function createArtifact(kind: 'crystal' | 'astrolabe' | 'vessel' | 'fossil', mats: ArtifactMaterials): Artifact {
  if (kind === 'crystal') return crystal(mats);
  if (kind === 'astrolabe') return astrolabe(mats);
  if (kind === 'fossil') return ammonite(mats);
  return vessel();
}
