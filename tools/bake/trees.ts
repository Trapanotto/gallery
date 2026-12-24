import * as THREE from 'three';
import { FAR_VIEWS, TREE_KINDS, seeded } from '../../lib/museum/tree-geometry';

// Renders foliage cards needle by needle and leaf by leaf, then photographs
// the finished trees. Each result is an opaque colour map plus a data map:
// R, G = view-space normal, B = coverage.

const SCALE = 2; // supersampling
let renderer: THREE.WebGLRenderer;

function capture(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number, background: THREE.Color): { color: string; data: string } {
  const target = new THREE.WebGLRenderTarget(w * SCALE, h * SCALE, { samples: 8, colorSpace: THREE.SRGBColorSpace });
  const shot = (pass: number, clear: THREE.Color, alpha: number) => {
    scene.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.ShaderMaterial).uniforms.uPass.value = pass; });
    renderer.setRenderTarget(target);
    renderer.setClearColor(clear, alpha);
    renderer.clear();
    renderer.render(scene, camera);
    const px = new Uint8Array(w * h * SCALE * SCALE * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w * SCALE, h * SCALE, px);
    renderer.setRenderTarget(null);
    return px;
  };
  const color = shot(0, background, 1);
  const normal = shot(1, new THREE.Color(0.5, 0.5, 1), 1);
  const cover = shot(2, new THREE.Color(0, 0, 0), 1);
  target.dispose();
  const png = (pick: (i: number, c: number) => number) => {
    const big = document.createElement('canvas');
    big.width = w * SCALE; big.height = h * SCALE;
    const img = new ImageData(big.width, big.height);
    for (let y = 0; y < big.height; y++) for (let x = 0; x < big.width; x++) {
      const s = ((big.height - 1 - y) * big.width + x) * 4, d = (y * big.width + x) * 4;
      for (let c = 0; c < 3; c++) img.data[d + c] = pick(s, c);
      img.data[d + 3] = 255;
    }
    big.getContext('2d')!.putImageData(img, 0, 0);
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const ctx = out.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(big, 0, 0, w, h);
    return out.toDataURL('image/png').split(',')[1];
  };
  return { color: png((i, c) => color[i + c]), data: png((i, c) => (c < 2 ? normal[i + c] : cover[i])) };
}

/** Flat colour, normal or coverage of instanced needles / leaves / twigs. */
function plantMaterial(bend: number) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uPass: { value: 0 } },
    vertexShader: `attribute vec3 tint; varying vec3 vT; varying vec3 vN; varying float vX; varying vec2 vUv2;
      void main(){ vT=tint; vUv2=uv; vX=position.x; mat3 m=mat3(instanceMatrix); vN=normalize(m*vec3(position.y*${bend.toFixed(2)},normal.y,normal.z)); gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform int uPass; varying vec3 vT; varying vec3 vN; varying float vX; varying vec2 vUv2;
      void main(){ vec3 n=normalize(vN); if(n.z<0.) n=-n; if(uPass==2){gl_FragColor=vec4(1.);return;} if(uPass==1){gl_FragColor=vec4(n*.5+.5,1.);return;}
      gl_FragColor=vec4(vT*(.82+.18*n.z),1.);
      #include <colorspace_fragment>
      }`,
  });
}

function plants(shape: THREE.BufferGeometry, items: Array<{ m: THREE.Matrix4; c: THREE.Color }>, bend: number): THREE.InstancedMesh {
  const g = shape.clone();
  g.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap(({ c }) => [c.r, c.g, c.b])), 3));
  const mesh = new THREE.InstancedMesh(g, plantMaterial(bend), items.length);
  items.forEach(({ m }, i) => mesh.setMatrixAt(i, m));
  mesh.frustumCulled = false;
  return mesh;
}

const place = (x: number, y: number, z: number, angle: number, tilt: number, roll: number, sx: number, sy: number) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, tilt, angle, 'ZYX')),
  new THREE.Vector3(sx, sy, 1),
);

function needleShape(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); // unit length along +x, slim lens
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.35, 0, 0.55, -0.5, 0, 1, 0, 0, 0.55, 0.5, 0, 0, 0.35, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(5).fill([0, 0, 1]).flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Array(10).fill(0), 2));
  g.setIndex([0, 1, 4, 1, 3, 4, 1, 2, 3]);
  return g;
}

function leafShape(kind: 'birch' | 'maple'): THREE.BufferGeometry {
  const s = new THREE.Shape();
  if (kind === 'birch') {
    s.moveTo(0, 0); s.quadraticCurveTo(0.12, 0.36, 0.40, 0.34); s.quadraticCurveTo(0.72, 0.22, 1, 0); s.quadraticCurveTo(0.72, -0.22, 0.40, -0.34); s.quadraticCurveTo(0.12, -0.36, 0, 0);
  } else {
    const lobes = [[0, 0.04], [0.02, 0.34], [0.22, 0.30], [0.26, 0.56], [0.46, 0.34], [0.64, 0.36], [0.66, 0.18], [1, 0]];
    s.moveTo(0, 0); lobes.forEach(([x, y]) => s.lineTo(x, y)); [...lobes].reverse().forEach(([x, y]) => s.lineTo(x, -y));
  }
  return new THREE.ShapeGeometry(s, 5);
}

function spruceCard(): { color: string; data: string } {
  const rand = seeded(91);
  const needles: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const twigs: typeof needles = [];
  const old = new THREE.Color('#2f4a24'), mid = new THREE.Color('#47662f'), young = new THREE.Color('#7d9a4c'), bark = new THREE.Color('#5b4632');
  const twig = (x: number, y: number, z: number, a: number, len: number, order: number) => {
    const steps = Math.max(5, Math.round(len * 64));
    let px = x, py = y, ang = a;
    for (let i = 0; i < steps; i++) {
      const f = i / steps, ds = len / steps;
      ang += (rand() - 0.5) * 0.05 - Math.sign(a) * 0.004 * order;
      twigs.push({ m: place(px, py, z, ang, 0, 0, ds * 1.3, (order === 0 ? 0.020 : 0.009) * (1 - f * 0.7)), c: bark.clone().multiplyScalar(0.7 + rand() * 0.5) });
      const n = order === 0 ? 7 : 9;
      for (let k = 0; k < n; k++) {
        const s = rand() < 0.5 ? -1 : 1, up = rand();
        const c = old.clone().lerp(mid, rand()).lerp(young, Math.max(0, f - 0.72) * 2.6 * rand());
        c.multiplyScalar(0.62 + 0.62 * up); // upper needles catch the light
        needles.push({ m: place(px + (rand() - 0.5) * ds, py, z + up * 0.02, ang + s * (0.5 + rand() * 0.55), -up * 0.5, (rand() - 0.5) * 1.2, 0.024 + rand() * 0.011, 0.0034), c });
      }
      if (order < 2 && i > 1 && i % (order === 0 ? 3 : 4) === 0 && f < 0.95) {
        const room = order === 0 ? 0.46 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.16 + f * 0.86)), 0.75) : len * 0.42 * (1 - f * 0.7);
        for (const s of [-1, 1]) if (rand() > 0.05) twig(px, py, z - 0.02 * (order + 1), ang + s * (0.80 + rand() * 0.22), room * (0.80 + rand() * 0.3), order + 1);
      }
      px += Math.cos(ang) * ds; py += Math.sin(ang) * ds;
    }
  };
  twig(0.0, 0, 0, 0, 0.96, 0);
  const scene = new THREE.Scene();
  const needle = needleShape();
  scene.add(plants(needle, twigs, 0), plants(needle, needles, 0.7));
  const cam = new THREE.OrthographicCamera(0, 1, 0.5, -0.5, 0.1, 10);
  cam.position.z = 5;
  return capture(scene, cam, 1024, 1024, new THREE.Color('#3f5c2c'));
}

/** One hanging spruce spray for trees seen up close: separate shoots with daylight between them. */
function twigCard(): { color: string; data: string } {
  const rand = seeded(57);
  const needles: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const twigs: typeof needles = [];
  const old = new THREE.Color('#2b4327'), mid = new THREE.Color('#41602f'), young = new THREE.Color('#71904a'), bark = new THREE.Color('#5b4632');
  const shoot = (x: number, y: number, z: number, a: number, len: number, order: number) => {
    const steps = Math.max(8, Math.round(len * 90));
    let px = x, py = y, ang = a;
    for (let i = 0; i < steps; i++) {
      const f = i / steps, ds = len / steps;
      ang += (rand() - 0.5) * 0.05 - Math.sign(y || a) * 0.008 * order;
      twigs.push({ m: place(px, py, z, ang, 0, 0, ds * 1.3, (order ? 0.006 : 0.011) * (1 - f * 0.6)), c: bark.clone().multiplyScalar(0.7 + rand() * 0.5) });
      for (let k = 0; k < 9; k++) {
        const s = k % 2 ? 1 : -1, up = rand();
        const c = old.clone().lerp(mid, rand()).lerp(young, Math.max(0, f - 0.6) * 2.0 * rand()).multiplyScalar(0.62 + 0.62 * up);
        needles.push({ m: place(px + (rand() - 0.5) * ds, py, z + up * 0.02, ang + s * (0.45 + rand() * 0.5), -up * 0.5, (rand() - 0.5) * 1.2, (0.034 + rand() * 0.014) * (1 - f * 0.35), 0.0050), c });
      }
      px += Math.cos(ang) * ds; py += Math.sin(ang) * ds;
      if (order === 0 && i > 4 && i % 7 === 0 && f < 0.86) {
        const s = (i / 7) % 2 ? 1 : -1;
        shoot(px, py, z - 0.03, ang + s * (0.62 + rand() * 0.2), 0.30 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.22 + f * 0.78)), 0.8) * (0.75 + rand() * 0.4), 1);
        if (rand() < 0.75) shoot(px, py, z - 0.05, ang - s * (0.6 + rand() * 0.25), 0.22 * (1 - f * 0.6) * (0.7 + rand() * 0.5), 1);
      }
    }
  };
  shoot(0, 0, 0, 0, 0.97, 0);
  const scene = new THREE.Scene();
  const needle = needleShape();
  scene.add(plants(needle, twigs, 0), plants(needle, needles, 0.7));
  const cam = new THREE.OrthographicCamera(0, 1, 0.25, -0.25, 0.1, 10);
  cam.position.z = 5;
  return capture(scene, cam, 1024, 512, new THREE.Color('#3a5530'));
}

function leafCard(kind: 'birch' | 'maple'): { color: string; data: string } {
  const rand = seeded(kind === 'birch' ? 17 : 44);
  const leaves: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const twigs: typeof leaves = [];
  const pal = (kind === 'birch' ? ['#4c6a2a', '#6a8636', '#8fa349', '#b3a84a'] : ['#3c5c28', '#4f7030', '#6c8a3c', '#8a9b48']).map((c) => new THREE.Color(c));
  const size = kind === 'birch' ? 0.092 : 0.155;
  const twig = (x: number, y: number, a: number, len: number, order: number) => {
    const steps = Math.round(len * (kind === 'birch' ? 16 : 11)) + 3;
    let px = x, py = y, ang = a;
    for (let i = 0; i < steps; i++) {
      const f = i / steps, ds = len / steps;
      ang += (rand() - 0.5) * 0.16;
      twigs.push({ m: place(px, py, -0.05, ang, 0, 0, ds * 1.3, (order ? 0.006 : 0.011) * (1 - f * 0.6)), c: new THREE.Color('#54432f') });
      if (f > 0.10) for (const s of [-1, 1]) if (rand() < 0.50) {
        const c = pal[Math.floor(rand() * rand() * 4)].clone().lerp(pal[1], rand() * 0.6).multiplyScalar(0.72 + rand() * 0.5);
        leaves.push({ m: place(px, py, rand() * 0.1, ang + s * (0.5 + rand() * 0.8), (rand() - 0.5) * 1.1, (rand() - 0.5) * 1.6, size * (0.7 + rand() * 0.55), size * (0.8 + rand() * 0.4)), c });
      }
      if (order === 0 && i > 1 && i % 3 === 0) for (const s of [-1, 1]) twig(px, py, ang + s * (0.6 + rand() * 0.4), 0.42 * Math.sin(Math.PI * (0.2 + f * 0.75)), 1);
      px += Math.cos(ang) * ds; py += Math.sin(ang) * ds;
    }
  };
  twig(0.02, 0, 0, 0.88, 0);
  const scene = new THREE.Scene();
  scene.add(plants(needleShape(), twigs, 0), plants(leafShape(kind), leaves, 0.5));
  const cam = new THREE.OrthographicCamera(0, 1, 0.5, -0.5, 0.1, 10);
  cam.position.z = 5;
  return capture(scene, cam, 512, 512, new THREE.Color(kind === 'birch' ? '#67813a' : '#4d6c32'));
}

/** Seamless meadow seen from above: every blade is drawn once per neighbouring tile. */
function grassTile(): { color: string; data: string } {
  const rand = seeded(303);
  const blades: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  const pal = ['#3f5a24', '#557230', '#6d8a3c', '#8c9a4c', '#a59a5c'].map((c) => new THREE.Color(c));
  for (let i = 0; i < 26000; i++) {
    const x = rand(), y = rand(), a = rand() * 6.283, h = i / 26000;
    const len = 0.028 + rand() * 0.05;
    const c = pal[Math.floor(rand() * rand() * 5)].clone().multiplyScalar(0.42 + 0.68 * h + rand() * 0.15);
    const tilt = (rand() - 0.5) * 1.2, roll = (rand() - 0.5) * 1.4;
    for (const ox of [-1, 0, 1]) for (const oy of [-1, 0, 1]) {
      const px = x + ox, py = y + oy;
      if (px > -0.09 && px < 1.09 && py > -0.09 && py < 1.09) blades.push({ m: place(px, py - 0.5, h, a, tilt, roll, len, 0.0052), c });
    }
  }
  const scene = new THREE.Scene();
  scene.add(plants(needleShape(), blades, 0.4));
  const cam = new THREE.OrthographicCamera(0, 1, 0.5, -0.5, 0.1, 10);
  cam.position.z = 5;
  return capture(scene, cam, 1024, 1024, new THREE.Color('#2a3a18'));
}

async function texture(png: string): Promise<THREE.Texture> {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  await img.decode();
  const t = new THREE.Texture(img);
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Each kind × 8 compass views, orthographic, feet at the tile's lower edge. */
async function farAtlas(cards: Record<string, { color: string; data: string }>): Promise<{ color: string; data: string }> {
  const W = 192, H = 384;
  const canvases = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = W * FAR_VIEWS; c.height = H * TREE_KINDS.length; return c; });
  for (const [row, kind] of TREE_KINDS.entries()) {
    const tree = kind.build();
    const color = await texture(cards[kind.card].color); color.colorSpace = THREE.SRGBColorSpace;
    const data = await texture(cards[kind.card].data);
    const mat = (leaf: boolean) => new THREE.ShaderMaterial({
      side: THREE.DoubleSide, vertexColors: true,
      uniforms: { uPass: { value: 0 }, tC: { value: color }, tD: { value: data }, uBark: { value: new THREE.Color(kind.bark === 'birch' ? '#b9b3a6' : '#57473a') } },
      vertexShader: 'varying vec2 vU; varying vec3 vN; varying float vA; void main(){vU=uv;vA=color.r;vN=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform int uPass; uniform sampler2D tC,tD; uniform vec3 uBark; varying vec2 vU; varying vec3 vN; varying float vA;
        void main(){ vec4 d=texture2D(tD,vU); ${leaf ? 'if(d.b<.42) discard;' : ''} if(uPass==2){gl_FragColor=vec4(1.);return;} vec3 n=normalize(vN); ${leaf ? 'n=normalize(n+vec3(d.rg*2.-1.,0.)*.5);' : ''} if(uPass==1){gl_FragColor=vec4(n*.5+.5,1.);return;}
        gl_FragColor=vec4(${leaf ? 'texture2D(tC,vU).rgb' : 'uBark'}*vA,1.);
        #include <colorspace_fragment>
        }`,
    });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(tree.foliage, mat(true)), new THREE.Mesh(tree.wood, mat(false)));
    const r = tree.height / 4; // tiles are 1:2, so half-width = height / 4
    const cam = new THREE.OrthographicCamera(-r, r, tree.height, 0, 0.1, 100);
    const wide = Math.max(1, tree.radius / r); // crowns wider than the tile are squeezed; the quad undoes it
    cam.left *= wide; cam.right *= wide; cam.updateProjectionMatrix();
    for (let v = 0; v < FAR_VIEWS; v++) {
      const a = (v / FAR_VIEWS) * Math.PI * 2;
      cam.position.set(Math.sin(a) * 40, 0, Math.cos(a) * 40);
      cam.lookAt(0, 0, 0);
      const shot = capture(scene, cam, W, H, new THREE.Color(kind.card === 'spruce' ? '#2c4120' : '#48612c'));
      for (const [i, png] of [shot.color, shot.data].entries()) {
        const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
        canvases[i].getContext('2d')!.drawImage(img, v * W, row * H);
      }
    }
  }
  const [color, data] = canvases.map((c) => c.toDataURL('image/png').split(',')[1]);
  return { color, data };
}

export async function bakeTwig(): Promise<Array<[string, string]>> {
  renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.autoClear = false;
  const { color, data } = twigCard();
  return [['leaf_twig_albedo', color], ['leaf_twig_data', data]];
}

export async function bakeTrees(): Promise<Array<[string, string]>> {
  renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.autoClear = false;
  const cards = { spruce: spruceCard(), birch: leafCard('birch'), maple: leafCard('maple') };
  const far = await farAtlas(cards);
  return Object.entries({ ...cards, trees_far: far, grass: grassTile() }).flatMap(([n, s]) => [[`leaf_${n}_albedo`, s.color], [`leaf_${n}_data`, s.data]] as Array<[string, string]>);
}
