/**
 * Lightweight zero-asset procedural WebAudio spatial museum soundscape:
 * - Soft warm cathedral hall resonance shifting between Helvetia, Rotunda & Oneiric
 * - Spatial distance-attenuated water shimmer near the 3 pools (Rotunda, Lichthof Rill, Mirror Pool)
 * - Subtle material-aware footsteps on Travertine/Basalt vs warm Smoked Oak
 */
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

function createNoiseBuffer(ctx: AudioContext, seconds = 2.0): AudioBuffer {
  const rate = ctx.sampleRate;
  const buf = ctx.createBuffer(1, rate * seconds, rate);
  const data = buf.getChannelData(0);
  // Soft pink-ish filtered noise for natural air & water shimmer
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = (b0 + b1 + b2 + white * 0.02) * 0.6;
  }
  return buf;
}

export function createMuseumAudio(): MuseumAudio {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let hallFilter: BiquadFilterNode | null = null;
  let hallGain: GainNode | null = null;
  let waterGain: GainNode | null = null;
  let enabled = false;
  let stepNoiseBuf: AudioBuffer | null = null;

  const ensureInit = () => {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.0;
      masterGain.connect(ctx.destination);

      const noiseBuf = createNoiseBuffer(ctx, 2.5);
      stepNoiseBuf = createNoiseBuffer(ctx, 0.25);

      // Cathedral Hall Air Ambience
      const hallSrc = ctx.createBufferSource();
      hallSrc.buffer = noiseBuf;
      hallSrc.loop = true;
      hallFilter = ctx.createBiquadFilter();
      hallFilter.type = 'lowpass';
      hallFilter.frequency.value = 260;
      hallGain = ctx.createGain();
      hallGain.gain.value = 0.09;
      hallSrc.connect(hallFilter).connect(hallGain).connect(masterGain);
      hallSrc.start();

      // Spatial Water Shimmer (Rotunda Pool, Helvetia Rill, Oneiric Mirror Pool)
      const waterSrc = ctx.createBufferSource();
      waterSrc.buffer = noiseBuf;
      waterSrc.loop = true;
      const waterBP = ctx.createBiquadFilter();
      waterBP.type = 'bandpass';
      waterBP.frequency.value = 1150;
      waterBP.Q.value = 0.7;
      waterGain = ctx.createGain();
      waterGain.gain.value = 0.0;
      waterSrc.connect(waterBP).connect(waterGain).connect(masterGain);
      waterSrc.start();

      return true;
    } catch {
      return false;
    }
  };

  const enable = () => {
    if (!ensureInit() || !ctx || !masterGain) return;
    enabled = true;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    masterGain.gain.setTargetAtTime(0.65, ctx.currentTime, 0.35);
  };

  const disable = () => {
    enabled = false;
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(0.0, ctx.currentTime, 0.2);
    }
  };

  const update = (x: number, y: number, z: number, _dt: number) => {
    if (!enabled || !ctx || !waterGain || !hallFilter || !hallGain) return;
    // Underground storage & collector's cabinet: silent from upstairs pools, hush concrete vs fabric
    if (isBelow(y)) {
      waterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      hallFilter.frequency.setTargetAtTime(inCabinet(x, z) ? 145 : 195, ctx.currentTime, 0.35);
      return;
    }
    // Alpine lake island pavilion: timber shelter indoors, gentle shoreline lap outside
    if (z < -90) {
      const [lx, lz] = toLocal(x, z);
      const inPav = Math.abs(lx) < 2.9 && lz > -3.9 && lz < 3.5;
      const shoreLevel = inPav ? 0.015 : 0.042;
      waterGain.gain.setTargetAtTime(shoreLevel, ctx.currentTime, 0.15);
      hallFilter.frequency.setTargetAtTime(inPav ? 245 : 460, ctx.currentTime, 0.35);
      return;
    }
    // Distance to nearest water pool
    const dRot = Math.hypot(x, y, z);
    const dHelv = Math.hypot(x + 36, y, z + 6);
    const dOneir = Math.hypot(x - 36, y, z + 6);
    const dLake = z < -36 ? Math.max(0, 62 + z) * 0.5 : 99;
    const dFountain = Math.hypot(x, y + 0.6, z - 38.5);
    const minD = Math.min(dRot, dHelv, dOneir, dLake, dFountain);
    const waterLevel = Math.max(0, 1 - Math.max(0, minD - 3.5) / 16.0);
    waterGain.gain.setTargetAtTime(waterLevel * waterLevel * 0.06, ctx.currentTime, 0.15);

    // Subtle acoustic filter shift: vast outdoors vs warm oak Helvetia vs marble Rotunda/Oneiric
    const outdoors = z < -37 || z > 25;
    const targetFreq = outdoors ? 480 : x < -17 ? 210 : x > 17 ? 175 : 310;
    hallFilter.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.4);
  };

  const triggerFootstep = (surface: SurfaceType) => {
    if (!enabled || !ctx || !masterGain || !stepNoiseBuf || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = stepNoiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = surface === 'water' ? 'highpass' : 'bandpass';
    const baseFreq =
      surface === 'stone' ? 680 :
      surface === 'wood' ? 320 :
      surface === 'pier' ? 260 :
      surface === 'grass' ? 520 :
      surface === 'gravel' ? 1450 : 950;
    filt.frequency.value = baseFreq + (Math.random() - 0.5) * 110;
    filt.Q.value = surface === 'gravel' ? 0.9 : surface === 'grass' ? 0.75 : surface === 'stone' ? 1.8 : 1.1;
    const g = ctx.createGain();
    const vol = surface === 'water' ? 0.055 : surface === 'gravel' ? 0.042 : surface === 'grass' ? 0.024 : surface === 'stone' ? 0.032 : 0.028;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (surface === 'water' ? 0.19 : 0.11));
    src.connect(filt).connect(g).connect(masterGain);
    src.start(now);
    src.stop(now + 0.22);
  };

  const triggerJumpLanding = (surface: SurfaceType) => {
    triggerFootstep(surface);
    if (!enabled || !ctx || !masterGain || !stepNoiseBuf || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = stepNoiseBuf;
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    if (surface === 'water') {
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1100, now);
      filt.frequency.exponentialRampToValueAtTime(360, now + 0.32);
      filt.Q.value = 0.8;
      g.gain.setValueAtTime(0.13, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      src.connect(filt).connect(g).connect(masterGain);
      src.start(now);
      src.stop(now + 0.36);
      return;
    }
    filt.type = 'lowpass';
    filt.frequency.value = surface === 'pier' ? 180 : 240;
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    src.connect(filt).connect(g).connect(masterGain);
    src.start(now);
    src.stop(now + 0.18);
  };

  const triggerEffect = (kind: SoundEffectKind) => {
    if (!enabled || !ensureInit() || !ctx || !masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const out = masterGain;
    if (kind === 'flush') {
      const buf = createNoiseBuffer(ctx, 2.6);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1650, now);
      lp.frequency.exponentialRampToValueAtTime(190, now + 2.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.6);
      src.connect(lp).connect(g).connect(out);
      src.start(now);
    } else if (kind === 'secret') {
      const buf = createNoiseBuffer(ctx, 1.4);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(160, now);
      lp.frequency.exponentialRampToValueAtTime(72, now + 1.3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
      src.connect(lp).connect(g).connect(out);
      src.start(now);
    } else if (kind === 'chime') {
      for (const [f, d] of [[523.25, 0], [659.25, 0.12], [783.99, 0.24], [1046.5, 0.36]]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now + d);
        g.gain.exponentialRampToValueAtTime(0.09, now + d + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, now + d + 1.4);
        osc.connect(g).connect(out);
        osc.start(now + d);
        osc.stop(now + d + 1.5);
      }
    } else if (kind === 'bell') {
      // Crisp metallic brass concierge desk bell (inharmonic partials)
      for (const [f, amp, dur] of [[1568, 0.14, 1.6], [3136, 0.08, 1.1], [4210, 0.05, 0.75]]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(amp, now + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(g).connect(out);
        osc.start(now);
        osc.stop(now + dur + 0.05);
      }
    } else if (kind === 'switch') {
      // Tactile Swiss toggle-switch mechanical click
      const buf = createNoiseBuffer(ctx, 0.03);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
      src.connect(hp).connect(g).connect(out);
      src.start(now);
      src.stop(now + 0.03);
    } else if (kind === 'splash') {
      // Bright coin-into-fountain plop + bubbly splash spray
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(1350, now + 0.07);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.14, now);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(og).connect(out);
      osc.start(now);
      osc.stop(now + 0.12);
      const buf = createNoiseBuffer(ctx, 0.42);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, now);
      bp.frequency.exponentialRampToValueAtTime(750, now + 0.36);
      bp.Q.value = 1.2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.14, now + 0.03);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      src.connect(bp).connect(ng).connect(out);
      src.start(now);
      src.stop(now + 0.4);
    } else if (kind === 'oar') {
      // Soft wooden hull creak + gentle lake lap
      const buf = createNoiseBuffer(ctx, 0.5);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(220, now);
      lp.frequency.linearRampToValueAtTime(380, now + 0.18);
      lp.frequency.exponentialRampToValueAtTime(140, now + 0.46);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);
      src.connect(lp).connect(g).connect(out);
      src.start(now);
      src.stop(now + 0.48);
    } else if (kind === 'stamp') {
      // Rubber on paper: a short dull knock
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.frequency.setValueAtTime(150, now); osc.frequency.exponentialRampToValueAtTime(62, now + 0.09);
      g.gain.setValueAtTime(0.34, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(g).connect(out); osc.start(now); osc.stop(now + 0.18);
    } else if (kind === 'cup') {
      // China set down on china
      for (const [f, amp, dur, late] of [[2350, 0.05, 0.22, 0], [3720, 0.035, 0.16, 0], [2510, 0.028, 0.15, 0.07]]) {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.frequency.value = f;
        g.gain.setValueAtTime(0.0001, now + late); g.gain.linearRampToValueAtTime(amp, now + late + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, now + late + dur);
        osc.connect(g).connect(out); osc.start(now + late); osc.stop(now + late + dur + 0.02);
      }
    } else if (kind === 'coffee') {
      // Grinder, then the pump and the hiss of the brew
      for (const [from, to, type, f, q, amp] of [[0, 1.0, 'bandpass', 950, 2.2, 0.10], [1.2, 5.4, 'lowpass', 260, 1.0, 0.13], [1.3, 5.5, 'highpass', 4200, 0.7, 0.018]] as Array<[number, number, BiquadFilterType, number, number, number]>) {
        const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), g = ctx.createGain();
        src.buffer = createNoiseBuffer(ctx, 1); src.loop = true;
        filter.type = type; filter.frequency.value = f; filter.Q.value = q;
        g.gain.setValueAtTime(0.0001, now + from); g.gain.linearRampToValueAtTime(amp, now + from + 0.12); g.gain.setValueAtTime(amp, now + to - 0.3); g.gain.linearRampToValueAtTime(0.0001, now + to);
        src.connect(filter).connect(g).connect(out); src.start(now + from); src.stop(now + to + 0.05);
      }
    } else if (kind === 'page') {
      // Crisp soft paper page-turn rustle
      const buf = createNoiseBuffer(ctx, 0.14);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, now);
      bp.frequency.exponentialRampToValueAtTime(980, now + 0.11);
      bp.Q.value = 0.85;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      src.connect(bp).connect(g).connect(out);
      src.start(now);
      src.stop(now + 0.13);
    } else if (kind === 'door' || kind === 'faucet') {
      const buf = createNoiseBuffer(ctx, 0.32);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = kind === 'faucet' ? 1400 : 280;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      src.connect(bp).connect(g).connect(out);
      src.start(now);
    }
  };

  return {
    enable,
    disable,
    isEnabled: () => enabled,
    update,
    triggerFootstep,
    triggerJumpLanding,
    triggerEffect,
    dispose: () => {
      try {
        ctx?.close();
      } catch {}
      ctx = null;
    },
  };
}
