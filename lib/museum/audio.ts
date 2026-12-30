import { assetUrl } from '../assets.ts';
import type { SurfaceType } from './navigation.ts';
import { inCabinet } from './cabinet-spec.ts';
import { isBelow } from './depot-spec.ts';
import { toLocal } from './pavilion-spec.ts';

export type SoundEffectKind = 'door' | 'secret' | 'flush' | 'faucet' | 'chime' | 'bell' | 'switch' | 'splash' | 'oar' | 'page' | 'stamp' | 'coffee' | 'cup';

export interface MuseumAudio {
  enable: () => void;
  disable: () => void;
  isEnabled: () => boolean;
  update: (x: number, y: number, z: number, dt: number) => void;
  triggerFootstep: (surface: SurfaceType) => void;
  triggerJumpLanding: (surface: SurfaceType) => void;
  triggerEffect: (kind: SoundEffectKind) => void;
  dispose: () => void;
}

type Atmosphere = 'hall' | 'lake' | 'pool';
type Clip = Atmosphere | SoundEffectKind | `${SurfaceType}-${1 | 2}`;

export function createMuseumAudio(): MuseumAudio {
  let ctx: AudioContext | undefined;
  let master: GainNode | undefined;
  let enabled = false;
  let disposed = false;
  let generation = 0;
  let left = false;
  const buffers = new Map<Clip, Promise<AudioBuffer | undefined>>();
  const loops = new Map<Atmosphere, { gain: AudioParam; target: number }>();
  let lastX = NaN, lastY = NaN, lastZ = NaN;
  const active = new Set<AudioBufferSourceNode>();
  const downloads = new AbortController();

  function load(name: Clip) {
    const cached = buffers.get(name);
    if (cached) return cached;
    const context = ctx!;
    const pending = fetch(assetUrl(`audio/${name}.mp3`), { signal: downloads.signal })
      .then(async response => {
        if (!response.ok) throw new Error(response.statusText);
        return context.decodeAudioData(await response.arrayBuffer());
      })
      .catch(() => {
        buffers.delete(name);
        return undefined;
      });
    buffers.set(name, pending);
    return pending;
  }

  function startLoop(name: Atmosphere) {
    const context = ctx!;
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(master!);
    loops.set(name, { gain: gain.gain, target: NaN });
    lastX = NaN; // A retried loop needs its initial level even at the same position.
    void load(name).then(buffer => {
      if (disposed) return;
      if (!buffer) {
        gain.disconnect();
        loops.delete(name);
        return;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.start();
    });
  }

  function enable() {
    if (disposed || enabled) return;
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try { ctx = new AC(); } catch { return; }
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
    }
    enabled = true;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    master!.gain.setTargetAtTime(0.75, ctx.currentTime, 0.06);
    for (const name of ['hall', 'pool', 'lake'] as const) {
      if (!loops.has(name)) startLoop(name);
    }
    // Warm up the entrance floor. Other clips load on first use.
    void load('stone-1');
    void load('stone-2');
  }

  function disable() {
    enabled = false;
    generation++;
    if (!ctx || !master) return;
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
    for (const source of active) source.stop(ctx.currentTime + 0.05);
  }

  // Web Audio continues the exponential ramp until another target is scheduled.
  function setLevel(name: Atmosphere, target: number, now: number, fade: number) {
    const loop = loops.get(name);
    if (!loop || loop.target === target) return;
    loop.gain.setTargetAtTime(target, now, fade);
    loop.target = target;
  }

  function update(x: number, y: number, z: number) {
    if (!enabled || !ctx) return;
    if (x === lastX && y === lastY && z === lastZ) return;
    lastX = x;
    lastY = y;
    lastZ = z;
    const below = isBelow(y);
    const [lx, lz] = toLocal(x, z);
    const sheltered = Math.abs(lx) < 2.9 && lz > -3.9 && lz < 3.5;
    const lake = Math.min(1, Math.max(0, (-z - 36) / 24));
    const distance = Math.min(Math.hypot(x, y, z), Math.hypot(x + 36, y, z + 6),
      Math.hypot(x - 36, y, z + 6), Math.hypot(x, y + 0.6, z - 38.5));
    const pool = Math.max(0, 1 - Math.max(0, distance - 3.5) / 16);
    const hall = below ? (inCabinet(x, z) ? 0.09 : 0.16)
      : sheltered ? 0.15 : z > 25 ? 0.06 : (1 - lake) * (Math.abs(x) > 17 ? 0.20 : 0.27);
    const now = ctx.currentTime;
    setLevel('hall', hall, now, 0.4);
    setLevel('pool', below ? 0 : pool * pool * 0.29, now, 0.25);
    setLevel('lake', below ? 0 : lake * (sheltered ? 0.10 : 0.33), now, 0.4);
  }

  async function play(name: Clip, volume: number, rate = 1, maxDelay = 1200) {
    if (!enabled || !ctx || !master) return;
    const ticket = generation;
    const requested = performance.now();
    const buffer = await load(name);
    if (!buffer || ticket !== generation || performance.now() - requested > maxDelay) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(master);
    active.add(source);
    source.onended = () => { active.delete(source); gain.disconnect(); };
    source.start();
  }

  function step(surface: SurfaceType, landing: boolean) {
    if (!enabled) return;
    left = !left;
    const rate = (landing ? 0.79 : 0.97) + Math.random() * 0.06;
    void play(`${surface}-${left ? 1 : 2}`, landing ? 0.72 : 0.37, rate, landing ? 500 : 160);
    if (landing) void play(surface === 'water' ? 'splash' : `${surface}-${left ? 2 : 1}`, 0.32, 0.69, 500);
  }

  return {
    enable, disable, update,
    isEnabled: () => enabled,
    triggerFootstep: surface => step(surface, false),
    triggerJumpLanding: surface => step(surface, true),
    triggerEffect: kind => { void play(kind, kind === 'coffee' || kind === 'flush' ? 0.4 : 0.65); },
    dispose() {
      disable();
      disposed = true;
      downloads.abort();
      buffers.clear();
      loops.clear();
      void ctx?.close().catch(() => {});
    },
  };
}
