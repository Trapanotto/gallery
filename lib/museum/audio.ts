/**
 * Lightweight zero-asset procedural WebAudio spatial museum soundscape:
 * - Soft warm cathedral hall resonance shifting between Helvetia, Rotunda & Oneiric
 * - Spatial distance-attenuated water shimmer near the 3 pools (Rotunda, Lichthof Rill, Mirror Pool)
 * - Subtle material-aware footsteps on Travertine/Basalt vs warm Smoked Oak
 */
export interface MuseumAudio {
  enable: () => void;
  disable: () => void;
  isEnabled: () => boolean;
  update: (x: number, y: number, z: number, dt: number) => void;
  triggerFootstep: (surface: 'stone' | 'wood') => void;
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
    // Distance to nearest water pool
    const dRot = Math.hypot(x, y, z);
    const dHelv = Math.hypot(x + 36, y, z + 6);
    const dOneir = Math.hypot(x - 36, y, z + 6);
    const minD = Math.min(dRot, dHelv, dOneir);
    const waterLevel = Math.max(0, 1 - Math.max(0, minD - 4.0) / 14.0);
    waterGain.gain.setTargetAtTime(waterLevel * waterLevel * 0.055, ctx.currentTime, 0.15);

    // Subtle acoustic filter shift between warm oak Helvetia vs vast Rotunda/Oneiric stone
    const targetFreq = x < -17 ? 210 : x > 17 ? 175 : 310;
    hallFilter.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.4);
  };

  const triggerFootstep = (surface: 'stone' | 'wood') => {
    if (!enabled || !ctx || !masterGain || !stepNoiseBuf || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = stepNoiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = (surface === 'stone' ? 680 : 320) + (Math.random() - 0.5) * 90;
    filt.Q.value = surface === 'stone' ? 1.8 : 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(surface === 'stone' ? 0.032 : 0.026, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    src.connect(filt).connect(g).connect(masterGain);
    src.start(now);
    src.stop(now + 0.13);
  };

  return {
    enable,
    disable,
    isEnabled: () => enabled,
    update,
    triggerFootstep,
    dispose: () => {
      try {
        ctx?.close();
      } catch {}
      ctx = null;
    },
  };
}
