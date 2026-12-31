import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { freeLamps } from './fast-lights.ts';

const page = readFileSync(new URL('../../app/runtime.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const lit = (scene) => { let n = 0; scene.traverseVisible((o) => { if (o.isLight) n++; }); return n; };

test('hiding a part of the grounds never changes the number of lamps', () => {
  const scene = new THREE.Scene(), pier = new THREE.Group(), lamp = new THREE.PointLight();
  pier.position.set(3, 0, -50);
  lamp.position.set(1, 2, 0);
  pier.add(lamp);
  scene.add(pier, new THREE.PointLight());
  assert.equal(freeLamps(scene), 1);
  assert.deepEqual(lamp.getWorldPosition(new THREE.Vector3()).toArray(), [4, 2, -50]);
  pier.visible = false;
  assert.equal(lit(scene), 2);
});

test('every step of a walk decides anew whether building, grounds and paintings are shown', () => {
  const body = page.match(/const showSurroundings = \(\) => \{([\s\S]*?)\n  \};/)[1];
  for (const part of ['arch', 'env', 'artworksSys']) assert.match(body, new RegExp(`${part}\\?\\.updateVisibility\\(`));
  const tick = page.slice(page.indexOf('const tick = (now: number) => {'));
  assert.match(tick, /\n    showSurroundings\(\);/);
});

test('only the washroom mirror draws its whole room again; floors, pools and lake use a picture', () => {
  const calls = ['sanctuary', 'polished-floor', 'water'].flatMap((f) =>
    [...readFileSync(new URL(`./${f}.ts`, import.meta.url), 'utf8').matchAll(/registerMirror\((\w+), \{([^}]*)\}/g)].map((m) => [f, m[2]]));
  assert.equal(calls.length, 4);
  for (const [file, options] of calls) assert.equal(/layer: (MOVERS|FURNITURE|LAKESIDE)/.test(options), file !== 'sanctuary', file);
});

test('mobile mirror budget holds even when every surface is stale', async t => {
  const { registerMirror, setMirrorBudget, renderMirrors } = await import('./mirrors.ts');
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const draws = [];
  setMirrorBudget(1);
  t.after(() => setMirrorBudget(2));
  for (let id = 0; id < 3; id++) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry());
    mesh.position.z = -3;
    mesh.onBeforeRender = () => draws.push(id);
    scene.add(mesh);
    const mirror = registerMirror(mesh);
    t.after(mirror.dispose);
  }
  scene.updateMatrixWorld();
  for (let frame = 0; frame < 3; frame++) {
    renderMirrors({ shadowMap: { needsUpdate: false } }, scene, camera);
    assert.equal(draws.length, frame + 1);
  }
  assert.deepEqual(draws, [0, 1, 2]);
});

test('a hidden room or a surface behind the visitor never schedules a cube face', async t => {
  const { createRoomPicture, renderRoomPictures } = await import('./room-picture.ts');
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const parent = new THREE.Group(), mesh = new THREE.Mesh(new THREE.PlaneGeometry());
  parent.add(mesh);
  scene.add(parent);
  const picture = createRoomPicture({ room: new THREE.Box3(), eye: new THREE.Vector3() });
  picture.attach(mesh);
  t.after(picture.dispose);
  const renderer = { shadowMap: { needsUpdate: false } };
  parent.visible = false;
  mesh.position.z = -3;
  scene.updateMatrixWorld();
  renderRoomPictures(renderer, scene, camera, 0.016);
  parent.visible = true;
  mesh.position.z = 3;
  scene.updateMatrixWorld();
  renderRoomPictures(renderer, scene, camera, 0.016);
  assert.equal(picture.ready.value, 0);
});
