import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SWIM_FLOOR_Y, getCurrentZone, getFloorHeight, getSurfaceType, isSwimming, resolveMovement, setNavigationHeightField, settleJumpLanding } from './navigation.ts';
import { cabinetAt } from './cabinet-spec.ts';
import { depotAt } from './depot-spec.ts';
import { ISLAND, toWorld } from './pavilion-spec.ts';

test('getSurfaceType distinguishes cabinet oak, depot concrete, pavilion wood, and pier planks', () => {
  const [cx, cy, cz] = cabinetAt(4.0, 2.5);
  assert.equal(getSurfaceType(cx, cy, cz), 'wood');

  const [dx, dy, dz] = depotAt(12.0, 5.5);
  assert.equal(getSurfaceType(dx, dy, dz), 'stone');

  const [px, pz] = toWorld(0, 0);
  assert.equal(getSurfaceType(px, ISLAND.floorY, pz), 'wood');

  assert.equal(getSurfaceType(0, -0.85, -56), 'pier');
});

test('getCurrentZone distinguishes terrace, pier, open lake, and island pavilion', () => {
  assert.equal(getCurrentZone(0, 0, -42).id, 'terrace');
  assert.equal(getCurrentZone(0, 0, -42).title, 'See-Terrasse');

  assert.equal(getCurrentZone(0, -0.8, -56).id, 'terrace');
  assert.equal(getCurrentZone(0, -0.8, -56).title, 'Holzsteg am Alpensee');

  assert.equal(getCurrentZone(16, -0.9, -78).id, 'lake');
  assert.equal(getCurrentZone(16, -0.9, -78).title, 'Alpensee');

  assert.equal(getCurrentZone(34, -0.4, -112).id, 'pavilion');
  assert.equal(getCurrentZone(34, -0.4, -112).title, 'Seepavillon');
});

test('Oneiric mirror pool blocks walking, allows jumping in/out, and settles curb landings', () => {
  // Walking against south railing is blocked
  assert.equal(getFloorHeight(36, 1.1, 0, 0.42, { jumpOffset: 0 }), null);
  // Jumping clears the railing onto curb and down into the shallow basin
  assert.equal(getFloorHeight(36, 1.1, 0, 0.42, { jumpOffset: 0.65 }), 0);
  const entered = resolveMovement(36, 0, 0.8, 36, 0.2, 0.42, { jumpOffset: 0.65 });
  assert.equal(entered.y, -0.18);
  assert.equal(getSurfaceType(entered.x, entered.y, entered.z), 'water');
  assert.equal(getCurrentZone(entered.x, entered.y, entered.z).id, 'oneiric-pool');
  // Cannot walk out against the railing without jumping
  assert.equal(getFloorHeight(36, 0.85, -0.18, 0.42, { jumpOffset: 0 }), null);
  // Jumping exits cleanly back to gallery floor
  assert.equal(getFloorHeight(36, 1.1, -0.18, 0.42, { jumpOffset: 0.65 }), 0);
  // Curb landing settler always yields a walkable position
  const settled = settleJumpLanding(36, 0, 0.95, 0.42);
  assert.notEqual(getFloorHeight(settled.x, settled.z, settled.y, 0.42, { jumpOffset: 0 }), null);
  // Suspended clock blocks wading through its center
  assert.equal(getFloorHeight(36, -6, -0.18, 0.42, { jumpOffset: 0 }), null);
});

test('Rotunda reflecting pool and mezzanine balcony railings allow jump-over while keeping glass courtyard sealed', () => {
  // Rotunda reflecting pool: blocked walking, jump-in to -0.10 water
  assert.equal(getFloorHeight(0, 5.1, 0, 0.42, { jumpOffset: 0 }), null);
  assert.equal(getFloorHeight(0, 5.1, 0, 0.42, { jumpOffset: 0.65 }), 0);
  assert.equal(getFloorHeight(0, 3.6, 0, 0.42, { jumpOffset: 0 }), -0.1);
  assert.equal(getSurfaceType(0, -0.1, 3.6), 'water');
  // Alpen-Skybridge south railing: walking blocked, jumping drops to Belvedere ground floor
  const walkStop = resolveMovement(0, 5.6, -22.5, 0, -21.6, 0.42, { jumpOffset: 0 });
  assert.equal(walkStop.y, 5.6);
  const leapDrop = resolveMovement(0, 5.6, -22.5, 0, -21.6, 0.42, { jumpOffset: 0.65 });
  assert.equal(leapDrop.y, 0);
  // Rotunda South Mezzanine Balcony: jumping drops into Rotunda
  const balDrop = resolveMovement(0, 5.6, 12.6, 0, 11.7, 0.42, { jumpOffset: 0.65 });
  assert.equal(balDrop.y, 0);
  // Oneiric OG atrium railing: jumping drops into mirror pool
  const ogDrop = resolveMovement(36, 5.6, 1.5, 36, 0.4, 0.42, { jumpOffset: 0.65 });
  assert.equal(ogDrop.y, -0.18);
  // Helvetia OG floor-to-ceiling glass courtyard stays sealed even when jumping
  const glassStop = resolveMovement(-36, 5.6, 1.5, -36, 0.4, 0.42, { jumpOffset: 0.65 });
  assert.equal(glassStop.y, 5.6);
});

test('See-Terrasse railing, pier, and island shore support jumping into the Alpensee and swimming', () => {
  // Walking off terrace north parapet, east railing, or wooden pier is blocked
  assert.equal(getFloorHeight(8, -49.4, 0, 0.42, { jumpOffset: 0 }), null);
  assert.equal(getFloorHeight(18.4, -46, 0, 0.42, { jumpOffset: 0 }), null);
  assert.equal(getFloorHeight(3.2, -56, -0.85, 0.42, { jumpOffset: 0 }), null);

  // Jumping over terrace railing or off pier dives cleanly into Alpensee swimming depth
  const terraceDive = resolveMovement(8, 0, -48.5, 8, -49.6, 0.42, { jumpOffset: 0.65 });
  assert.equal(terraceDive.y, SWIM_FLOOR_Y);
  assert.equal(isSwimming(terraceDive.y), true);
  assert.equal(getSurfaceType(terraceDive.x, terraceDive.y, terraceDive.z), 'water');
  assert.equal(getCurrentZone(terraceDive.x, terraceDive.y, terraceDive.z).id, 'lake');

  const pierDive = resolveMovement(2.1, -0.85, -56, 3.3, -56, 0.42, { jumpOffset: 0.65 });
  assert.equal(pierDive.y, SWIM_FLOOR_Y);

  // Swimming freely across open water works
  const swim = resolveMovement(15, SWIM_FLOOR_Y, -80, 16, -81, 0.42, { jumpOffset: 0 });
  assert.equal(swim.y, SWIM_FLOOR_Y);

  // Climbing back onto pier requires jumping
  const blockedClimb = resolveMovement(3.1, SWIM_FLOOR_Y, -56, 2.0, -56, 0.42, { jumpOffset: 0 });
  assert.equal(blockedClimb.y, SWIM_FLOOR_Y);
  const jumpClimb = resolveMovement(3.1, SWIM_FLOOR_Y, -56, 2.0, -56, 0.42, { jumpOffset: 0.45 });
  assert.equal(jumpClimb.y, -0.85);

  // Swimming onto island quay edge lands cleanly on dry stone shore
  const [qx, qz] = toWorld(1.2, 13.6);
  const [wx, wz] = toWorld(1.2, 15.8);
  const ashore = resolveMovement(wx, SWIM_FLOOR_Y, wz, qx, qz, 0.42, { jumpOffset: 0 });
  assert.ok(ashore.y > SWIM_FLOOR_Y, `Expected swimming ashore to climb onto quay, got ${ashore.y}`);
});

test('audio clips load on opt-in, share the mute control and ignore late decodes', async t => {
  const { createMuseumAudio } = await import('./audio.ts');
  const starts = [];
  const stops = [];
  const requests = [];
  const destination = {};
  const targets = [];
  const gainNode = () => ({
    gain: { setTargetAtTime(value) { targets.push(value); this.value = value; } },
    connect(output) { this.output = output; return output; },
    disconnect() {},
  });
  class Context {
    destination = destination;
    state = 'running';
    currentTime = 1;
    createGain = gainNode;
    createBufferSource() {
      return { ...gainNode(), playbackRate: {}, start() { starts.push(this); }, stop() { stops.push(this); } };
    }
    async decodeAudioData(bytes) { return bytes; }
    async close() {}
  }
  const originalFetch = globalThis.fetch;
  globalThis.window = { AudioContext: Context };
  globalThis.fetch = async url => {
    requests.push(url);
    return { ok: true, arrayBuffer: async () => url };
  };
  t.after(() => { globalThis.fetch = originalFetch; delete globalThis.window; });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const audio = createMuseumAudio();
  audio.triggerEffect('door');
  audio.triggerFootstep('stone');
  assert.equal(requests.length, 0);
  audio.enable();
  audio.update(0, 1, 0, .016);
  await settle();
  assert.equal(starts.length, 3);
  assert.ok(starts.every(source => source.loop));
  const master = starts[0].output.output;
  assert.equal(master.output, destination);
  const level = name => starts.find(source => source.buffer === `/audio/${name}.mp3`).output.gain.value;
  assert.ok(level('pool') > 0);
  targets.length = 0;
  for (let i = 0; i < 60; i++) audio.update(0, 1, 0, .016);
  audio.update(1, 1, 0, .016); // Still inside the same pool plateau.
  assert.deepEqual(targets, []);
  audio.update(8, 1, 0, .016);
  assert.deepEqual(targets, [level('pool')]);
  audio.update(0, 0, -70, .016);
  assert.ok(level('lake') > 0);
  assert.equal(level('pool'), 0);
  audio.update(0, -9, 0, .016);
  assert.equal(level('lake'), 0);
  for (const surface of ['stone', 'pier', 'wood', 'grass', 'water', 'gravel']) {
    audio.triggerFootstep(surface);
    audio.triggerFootstep(surface);
    audio.triggerJumpLanding(surface);
  }
  for (const effect of ['door','secret','flush','faucet','chime','bell','switch','splash','oar','page','stamp','coffee','cup']) {
    audio.triggerEffect(effect);
  }
  await settle();
  assert.equal(requests.length, 28);
  assert.equal(new Set(requests).size, 28);
  for (const path of requests) assert.ok(readFileSync(new URL('../../public' + path, import.meta.url)).length > 1000);
  assert.ok(starts.every(source => source.output.output === master));
  const count = starts.length;
  audio.triggerEffect('coffee');
  audio.disable();
  assert.equal(master.gain.value, 0);
  assert.equal(stops.length, count - 3);
  audio.enable();
  await settle();
  assert.equal(starts.length, count);
  audio.dispose();
  assert.equal(audio.isEnabled(), false);
});

test('south park gate, Oneiric OG micro-step jump, vault-closed interior, and terrace flank swim climb-out', () => {
  // South Park Gate continuous walk around fountain through gate into park path
  let ys = -0.6;
  for (let z = 42.5; z <= 60.0; z += 0.1) {
    const h = getFloorHeight(0, z, ys, 0.42);
    assert.notEqual(h, null, `South park gate blocked at z=${z.toFixed(2)}`);
    ys = h;
  }

  // Oneiric OG -> Spiegelbecken jump in 0.04m (144 FPS) micro-steps has no mid-air dead zone
  let p = { x: 36, y: 5.6, z: 1.5 };
  for (let i = 0; i < 40 && p.y > -0.1; i++) {
    p = resolveMovement(p.x, p.y, p.z, p.x, p.z - 0.04, 0.42, { jumpOffset: 0.65 });
  }
  assert.equal(p.y, -0.18, `Expected 144 FPS leap from Oneiric OG to drop into pool, got y=${p.y}`);

  // Closing the secret vault door from inside still allows walking freely inside the vault
  const insideVault = resolveMovement(-10.5, 0, 20.6, -11.0, 20.6, 0.42, { vaultOpen: false });
  assert.equal(insideVault.x, -11.0);
  assert.equal(insideVault.y, 0);

  // Swimming back onto See-Terrasse east flank succeeds when jumping
  const flankClimb = resolveMovement(18.6, SWIM_FLOOR_Y, -45.5, 17.5, -45.5, 0.42, { jumpOffset: 0.55 });
  assert.equal(flankClimb.y, 0);
});

test('144 FPS entrance -> Süd-Vorplatz -> south park walk has zero seams', () => {
  let p = { x: 0, y: 0, z: 22.0 };
  const route = [
    [0, 27.85],
    [0, 31.2],
    [4.5, 34.0],
    [4.5, 43.0],
    [0, 46.5],
    [0, 52.0],
    [0, 62.0],
    [-3.5, 80.0],
  ];
  for (const [tx, tz] of route) {
    for (let i = 0; i < 900 && Math.hypot(tx - p.x, tz - p.z) > 0.08; i++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      const next = resolveMovement(p.x, p.y, p.z, p.x + ((tx - p.x) / d) * 0.04, p.z + ((tz - p.z) / d) * 0.04, 0.42, { southOpen: true });
      assert.ok(Math.hypot(next.x - p.x, next.z - p.z) > 0.001, `Stalled at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) heading to (${tx}, ${tz})`);
      p = next;
    }
  }
  assert.ok(p.z >= 79.9, `Expected park promenade end z >= 79.9, got ${p.z.toFixed(2)}`);
});

test('360-degree exterior circumnavigation stays walkable with outdoor zones and surfaces', () => {
  let p = { x: 0, y: -1.05, z: 52.0 };
  const loop = [
    [25, 52],
    [25, 16], // East Staff Door landing
    [57, 16],
    [57, -32],
    [25, -36],
    [57, -32],
    [57, 16],
    [25, 52],
    [-25, 52],
    [-25, 16], // West Staff Door landing
    [-57, 16],
    [-57, -32],
    [-25, -36],
    [-57, -32],
    [-57, 16],
    [-25, 16],
    [-25, 52],
  ];
  for (const [tx, tz] of loop) {
    for (let i = 0; i < 1600 && Math.hypot(tx - p.x, tz - p.z) > 0.15; i++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      const next = resolveMovement(p.x, p.y, p.z, p.x + ((tx - p.x) / d) * 0.05, p.z + ((tz - p.z) / d) * 0.05, 0.42);
      assert.ok(Math.hypot(next.x - p.x, next.z - p.z) > 0.001, `Exterior stuck at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) heading to (${tx}, ${tz})`);
      p = next;
      const zone = getCurrentZone(p.x, p.y, p.z);
      assert.ok(['park', 'lakeshore', 'plaza'].includes(zone.id), `Unexpected indoor zone ${zone.id} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
      const surf = getSurfaceType(p.x, p.y, p.z);
      assert.ok(['gravel', 'grass', 'stone'].includes(surf), `Unexpected surface ${surf} at (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
    }
  }
});

test('perimeter wall vaulting, terrace lawn jump, and gradual beach wading/swimming', () => {
  // Jump over Süd-Vorplatz east perimeter wall onto park walk
  const overPlazaWall = resolveMovement(21.4, -0.6, 38.0, 23.4, 38.0, 0.42, { jumpOffset: 0.65 });
  assert.ok(overPlazaWall.x >= 23.3 && overPlazaWall.y < -0.9, `Expected leap over plaza wall, got ${JSON.stringify(overPlazaWall)}`);

  // Jump over See-Terrasse east parapet onto dry lakeside lawn
  const ontoLawn = resolveMovement(17.0, 0.0, -40.0, 19.0, -40.0, 0.42, { jumpOffset: 0.65 });
  assert.ok(ontoLawn.x >= 18.9 && ontoLawn.y < -0.75 && !isSwimming(ontoLawn.y), `Expected landing on lakeside lawn, got ${JSON.stringify(ontoLawn)}`);

  // Mock gradual pebble beach heightfield for wade-in and swim-out ashore
  try {
    setNavigationHeightField((x, z) => {
      if (z < -36 && x > 28) {
        // Slopes smoothly from -1.14 at z=-36 down to -2.2 at z=-46
        return -1.14 - Math.max(0, (-36 - z)) * 0.11;
      }
      return -1.14;
    });
    const wadeIn = resolveMovement(32, -1.58, -40.0, 32, -41.5, 0.42, { jumpOffset: 0 });
    assert.equal(wadeIn.y, SWIM_FLOOR_Y, `Expected wading into deep water to swim, got ${wadeIn.y}`);

    const swimAshore = resolveMovement(32, SWIM_FLOOR_Y, -41.8, 32, -39.5, 0.42, { jumpOffset: 0 });
    assert.ok(!isSwimming(swimAshore.y) && swimAshore.y <= -1.08, `Expected swimming ashore onto gradual beach, got ${swimAshore.y}`);
  } finally {
    setNavigationHeightField(null);
  }
});

test('short steps cross the edge of the pier and terrace in both directions during a jump', () => {
  for (const [x, y, z, dx, dz] of [
    [2, -0.85, -56, 1, 0],
    [-2, -0.85, -63, 0, -1],
    [8, 0, -48, 0, -1],
  ]) {
    for (const fps of [30, 60, 144]) {
      let p = { x, y, z };
      for (const direction of [1, -1]) {
        const step = direction * 5.1 / fps;
        for (let i = 0; i < Math.ceil(2 / Math.abs(step)); i++) {
          p = resolveMovement(p.x, p.y, p.z, p.x + dx * step, p.z + dz * step, 0.42, { jumpOffset: 0.5 });
        }
        assert.equal(p.y, direction === 1 ? SWIM_FLOOR_Y : y, `From ${x},${z} at ${fps} FPS: ${JSON.stringify(p)}`);
      }
    }
  }
});
