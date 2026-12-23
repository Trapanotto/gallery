import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { halton, HALTON_8, upgradeMaterialToAAA } from './aaa-pipeline.ts';

function makeDummyMaps() {
  const mk = (tag) => {
    const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    t.name = tag;
    return t;
  };
  return {
    brushedMetal: { normalMap: mk('metalN'), roughnessMap: mk('metalR') },
    honedStone: { normalMap: mk('stoneN'), roughnessMap: mk('stoneR') },
    wovenFabric: { normalMap: mk('fabricN'), roughnessMap: mk('fabricR') },
    woodGrain: { normalMap: mk('woodN'), roughnessMap: mk('woodR') },
    dispose: () => {},
  };
}

test('HALTON_8 produces 8 unique centered sub-pixel offsets inside [-0.5, 0.5]', () => {
  assert.equal(HALTON_8.length, 8);
  assert.equal(halton(1, 2), 0.5);
  assert.equal(halton(2, 2), 0.25);

  const seen = new Set();
  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of HALTON_8) {
    assert.ok(x >= -0.5 && x <= 0.5, `x out of bounds: ${x}`);
    assert.ok(y >= -0.5 && y <= 0.5, `y out of bounds: ${y}`);
    const key = `${x.toFixed(6)},${y.toFixed(6)}`;
    assert.ok(!seen.has(key), `duplicate Halton sample: ${key}`);
    seen.add(key);
    sumX += x;
    sumY += y;
  }
  assert.ok(Math.abs(sumX / 8) < 0.25);
  assert.ok(Math.abs(sumY / 8) < 0.25);
});

test('upgradeMaterialToAAA assigns category PBR maps and lifts envMapIntensity', () => {
  const maps = makeDummyMaps();

  const metal = new THREE.MeshStandardMaterial({ name: 'rail', metalness: 0.9, roughness: 0.3, envMapIntensity: 0.2 });
  assert.equal(upgradeMaterialToAAA(metal, maps), true);
  assert.equal(metal.normalMap, maps.brushedMetal.normalMap);
  assert.equal(metal.roughnessMap, maps.brushedMetal.roughnessMap);
  assert.equal(metal.envMapIntensity, 0.85);
  // Idempotent on second call
  assert.equal(upgradeMaterialToAAA(metal, maps), false);

  const wood = new THREE.MeshStandardMaterial({ name: 'oak_trim', metalness: 0.0, roughness: 0.6, envMapIntensity: 0.1 });
  upgradeMaterialToAAA(wood, maps);
  assert.equal(wood.normalMap, maps.woodGrain.normalMap);
  assert.equal(wood.roughnessMap, maps.woodGrain.roughnessMap);
  assert.equal(wood.envMapIntensity, 0.35);

  const fabric = new THREE.MeshStandardMaterial({ name: 'linen_banner', metalness: 0.0, roughness: 0.9 });
  upgradeMaterialToAAA(fabric, maps);
  assert.equal(fabric.normalMap, maps.wovenFabric.normalMap);
  assert.equal(fabric.roughnessMap, maps.wovenFabric.roughnessMap);

  const stone = new THREE.MeshStandardMaterial({ name: 'plinth', metalness: 0.0, roughness: 0.7 });
  upgradeMaterialToAAA(stone, maps);
  assert.equal(stone.normalMap, maps.honedStone.normalMap);
  assert.equal(stone.roughnessMap, maps.honedStone.roughnessMap);
});

test('upgradeMaterialToAAA preserves existing maps and skips emitters, glass, and skipAutoPbr', () => {
  const maps = makeDummyMaps();
  const existingNorm = new THREE.DataTexture(new Uint8Array([1, 2, 3, 255]), 1, 1);
  const existingRough = new THREE.DataTexture(new Uint8Array([4, 5, 6, 255]), 1, 1);

  const authored = new THREE.MeshStandardMaterial({ normalMap: existingNorm, roughnessMap: existingRough, envMapIntensity: 0.6 });
  assert.equal(upgradeMaterialToAAA(authored, maps), false);
  assert.equal(authored.normalMap, existingNorm);
  assert.equal(authored.roughnessMap, existingRough);
  assert.equal(authored.envMapIntensity, 0.6);

  const emitter = new THREE.MeshStandardMaterial({ emissive: '#ffcf80', emissiveIntensity: 1.5 });
  assert.equal(upgradeMaterialToAAA(emitter, maps), false);
  assert.equal(emitter.normalMap, null);

  const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.05 });
  assert.equal(upgradeMaterialToAAA(glass, maps), false);
  assert.equal(glass.normalMap, null);

  const skipped = new THREE.MeshStandardMaterial();
  skipped.userData.skipAutoPbr = true;
  assert.equal(upgradeMaterialToAAA(skipped, maps), false);
  assert.equal(skipped.normalMap, null);
});
