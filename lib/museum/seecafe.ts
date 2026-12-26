import * as THREE from 'three';
import type { InteractiveTarget } from './sanctuary.ts';
import type { SoundEffectKind } from './audio.ts';

/** Where the bar stands on the lake terrace; its guests come from +z in its own frame. */
export const SEECAFE = { x: 13.9, z: -39.08, rot: Math.PI } as const;
/** In the bar's frame: under the spout, and where the finished cup is set down. */
const SPOUT = [0.42, 0.985, -0.52] as const, SERVED = [0.62, 1.052, 0.52] as const;
const BREW = 6;

/** What moves at the lakeside bar: the boards, the machine at work, a cup and its steam. */
export function createSeecafe(sfx: (kind: SoundEffectKind) => void) {
  const group = new THREE.Group(), disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T): T => { disposables.push(o); return o; };
  group.position.set(SEECAFE.x, 0, SEECAFE.z);
  group.rotation.y = SEECAFE.rot;

  const sheet = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    draw(canvas.getContext('2d')!);
    const t = track(new THREE.CanvasTexture(canvas));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const panel = (map: THREE.Texture, w: number, h: number, x: number, y: number, z: number, glow: number) => {
    const material = track(new THREE.MeshStandardMaterial({ map, roughness: 0.85, envMapIntensity: 0.5, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: glow }));
    material.userData.skipAutoPbr = true;
    const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h)), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return material;
  };
  const lettering = (ground: string) => sheet(1024, 128, (c) => {
    c.fillStyle = ground; c.fillRect(0, 0, 1024, 128);
    c.fillStyle = '#eadfc6'; c.font = '600 84px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Seecafé', 512, 68);
  });
  const sign = panel(lettering('#4a564e'), 2.0, 0.25, 0, 2.37, 1.137, 0.08);
  sign.emissiveMap = lettering('#000000'); // only the letters light up
  const boardFrameMat = track(new THREE.MeshStandardMaterial({ color: '#3e3024', roughness: 0.72, metalness: 0.04 }));
  boardFrameMat.userData.skipAutoPbr = true;
  const boardFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.01, 0.82, 0.024)), boardFrameMat);
  boardFrame.position.set(-1.04, 1.76, -0.919);
  group.add(boardFrame);
  const board = panel(sheet(640, 512, (c) => {
    c.fillStyle = '#23272a'; c.fillRect(0, 0, 640, 512);
    // A board that has been wiped many times
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(220,220,210,${0.006 + (i % 5) * 0.004})`; c.fillRect((i * 97) % 640 - 60, (i * 61) % 512, 180, 26); }
    c.fillStyle = '#efe9da'; c.textBaseline = 'alphabetic';
    const rows: Array<[string, string]> = [['Kaffee Crème', '4.80'], ['Espresso', '4.50'], ['Milchkaffee', '5.40'], ['Heisse Schokolade', '5.60'], ['Nusstorte', '6.50'], ['Zitronencake', '5.00']];
    rows.forEach(([a, b], i) => {
      const y = 82 + i * 72;
      c.font = "44px 'Segoe Print', 'Bradley Hand', 'Snell Roundhand', cursive"; c.textAlign = 'left'; c.fillText(a, 44, y, 420);
      c.textAlign = 'right'; c.fillText(b, 596, y, 120);
    });
    c.strokeStyle = '#d9a75a'; c.lineWidth = 3; c.beginPath(); c.moveTo(44, 324); c.bezierCurveTo(200, 316, 400, 330, 596, 320); c.stroke();
  }), 0.95, 0.76, -1.04, 1.76, -0.905, 0.1);

  const china = track(new THREE.MeshStandardMaterial({ color: '#ece6da', roughness: 0.24, envMapIntensity: 0.9, side: THREE.DoubleSide }));
  const brown = track(new THREE.MeshStandardMaterial({ color: '#4a2a14', roughness: 0.18, envMapIntensity: 0.9 }));
  china.userData.skipAutoPbr = brown.userData.skipAutoPbr = true;
  const turned = (p: Array<[number, number]>) => track(new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 32));
  const cup = new THREE.Group();
  const saucer = new THREE.Mesh(turned([[0, 0], [0.045, 0.002], [0.076, 0.013], [0.072, 0.014], [0.03, 0.006]]), china);
  const body = new THREE.Mesh(turned([[0, 0.012], [0.022, 0.012], [0.036, 0.04], [0.041, 0.072], [0.0385, 0.073], [0.033, 0.042], [0, 0.028]]), china);
  const ear = new THREE.Mesh(track(new THREE.TorusGeometry(0.016, 0.0045, 8, 18)), china);
  ear.position.set(0.052, 0.045, 0);
  const coffee = new THREE.Mesh(track(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2)), brown);
  const spoon = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.0035, 0.09, 4, 8).rotateZ(Math.PI / 2).rotateY(0.5)), track(new THREE.MeshStandardMaterial({ color: '#c9c9c4', metalness: 1, roughness: 0.22 })));
  spoon.position.set(-0.01, 0.017, 0.058);
  cup.add(saucer, body, ear, coffee, spoon);
  const stream = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0022, 0.0016, 0.085, 8)), brown);
  stream.position.set(SPOUT[0], SPOUT[1] + 0.085, SPOUT[2]);

  const steamMaterial = track(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uAmount: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4( 0.0, position.y, 0.0, 1.0 ); mv.x += position.x; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; uniform float uTime, uAmount;
      float h( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 43758.5 ); }
      float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1.0, 0.0 ) ), f.x ), mix( h( i + vec2( 0.0, 1.0 ) ), h( i + 1.0 ), f.x ), f.y ); }
      void main() {
        vec2 p = vUv; float sway = ( n( vec2( p.y * 2.2 - uTime * 0.42, 3.0 ) ) - 0.5 ) * 0.55 * p.y;
        float across = abs( p.x - 0.5 + sway ) * 2.0, wisp = n( vec2( ( p.x + sway ) * 6.0, p.y * 3.2 - uTime * 0.75 ) ) * 0.65 + n( vec2( ( p.x + sway ) * 13.0, p.y * 7.0 - uTime * 1.2 ) ) * 0.35;
        float a = smoothstep( 0.30 + 0.45 * p.y, 0.0, across ) * smoothstep( 0.34, 0.75, wisp ) * smoothstep( 0.0, 0.10, p.y ) * pow( 1.0 - p.y, 1.4 );
        gl_FragColor = vec4( vec3( 0.86, 0.90, 0.95 ), a * 0.34 * uAmount );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const steam = new THREE.Mesh(track(new THREE.PlaneGeometry(0.16, 0.30, 1, 1).translate(0, 0.15, 0)), steamMaterial);
  steam.renderOrder = 8;
  steam.frustumCulled = false;
  group.add(cup, stream, steam);

  let state: 'idle' | 'brewing' | 'ready' | 'empty' = 'idle', since = 0, now = 0;
  const show = () => {
    cup.visible = state !== 'idle';
    const [x, y, z] = state === 'brewing' ? SPOUT : SERVED;
    cup.position.set(x, y, z);
    cup.rotation.y = state === 'brewing' ? 0.3 : 0.9;
    steam.position.set(x, y + 0.06, z);
    saucer.visible = spoon.visible = state !== 'brewing';
    stream.visible = false;
    coffee.visible = state === 'ready';
    coffee.position.y = 0.062;
    coffee.scale.setScalar(0.037);
    steam.visible = false;
  };
  show();
  group.traverse((o) => { o.userData.skipReflector = o.userData.skipLakeReflector = true; o.receiveShadow = true; });
  steam.userData.skipGTAO = true;

  const hit = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.9, 1.5)), track(new THREE.MeshBasicMaterial({ visible: false })));
  hit.position.set(0, 1.35, 0.1);
  hit.userData.skipGTAO = hit.userData.skipReflector = true;
  group.add(hit);
  group.updateMatrixWorld(true);
  const interactable: InteractiveTarget = {
    id: 'seecafe',
    mesh: hit,
    title: 'Seecafé',
    getLabel: () => (state === 'brewing' ? 'Ihr Kaffee läuft' : state === 'ready' ? 'Kaffee trinken' : 'Kaffee Crème bestellen'),
    maxDist: 3.6,
    onInteract: () => {
      if (state === 'brewing') return;
      if (state === 'ready') { state = 'empty'; sfx('cup'); } else { state = 'brewing'; sfx('coffee'); }
      since = now;
      show();
    },
  };
  return {
    group,
    interactable,
    setNight: (night: number) => { sign.emissiveIntensity = 0.08 + night * 1.1; board.emissiveIntensity = 0.1 + night * 0.35; },
    update: (time: number) => {
      now = time;
      if (state !== 'brewing' && state !== 'ready') return;
      const t = time - since;
      if (state === 'brewing') {
        const fill = THREE.MathUtils.clamp((t - 1.4) / (BREW - 2), 0, 1);
        stream.visible = t > 1.2 && t < BREW - 0.5;
        coffee.visible = fill > 0.02;
        coffee.position.y = 0.034 + fill * 0.028;
        coffee.scale.setScalar(0.028 + fill * 0.009);
        steam.visible = fill > 0.2;
        steamMaterial.uniforms.uAmount.value = fill * 0.7;
        if (t > BREW) { state = 'ready'; since = time; sfx('cup'); show(); }
      } else {
        // It cools down in about four minutes
        steamMaterial.uniforms.uAmount.value = Math.max(0, 1 - t / 240);
        steam.visible = t < 240;
      }
      steamMaterial.uniforms.uTime.value = time;
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
