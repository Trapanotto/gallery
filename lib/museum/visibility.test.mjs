import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { freeLamps } from './fast-lights.ts';

const page = readFileSync(new URL('../../app/page.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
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
  const body = page.match(/const showSurroundings = \(\) => \{([\s\S]*?)\n    \};/)[1];
  for (const part of ['arch', 'env', 'artworksSys']) assert.match(body, new RegExp(`${part}\\?\\.updateVisibility\\(`));
  const tick = page.slice(page.indexOf('const tick = (now: number) => {'));
  assert.match(tick, /\n      showSurroundings\(\);/);
});
