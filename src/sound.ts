// Off until asked for. Room tone, lake and footsteps.
import { store } from './store.ts';
import { BASE } from './works.ts';

export class Sound {
  on = store.get('sound') === '1'; private ctx: AudioContext | null = null; private buf = new Map<string, AudioBuffer>(); private hall: GainNode | null = null; private lake: GainNode | null = null; private walked = 0; private foot = 0;
  /** Browsers only start audio after a gesture. */
  wake() { if (this.on && !this.ctx) void this.start(); else if (this.on && this.ctx?.state === 'suspended') void this.ctx.resume(); }
  toggle() { this.on = !this.on; store.set('sound', this.on ? '1' : '0'); if (this.on) this.wake(); else void this.ctx?.suspend(); return this.on; }
  pause(hidden: boolean) { if (!this.ctx || !this.on) return; void (hidden ? this.ctx.suspend() : this.ctx.resume()); }
  private async start() {
    const c = this.ctx = new AudioContext();
    await Promise.all(['hall', 'lake', 'stone-1', 'stone-2', 'wood-1', 'wood-2'].map(async n => { try { this.buf.set(n, await c.decodeAudioData(await (await fetch(`${BASE}audio/${n}.mp3`)).arrayBuffer())); } catch { /* silent */ } }));
    const loop = (n: string) => { const g = c.createGain(); g.gain.value = 0; g.connect(c.destination); const b = this.buf.get(n); if (b) { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(g); s.start(); } return g; };
    this.hall = loop('hall'); this.lake = loop('lake');
  }
  update(distance: number, wood: boolean, outside: number) {
    const c = this.ctx; if (!c || !this.on || !this.hall || !this.lake) return;
    this.hall.gain.setTargetAtTime(0.35 * (1 - outside), c.currentTime, 0.5); this.lake.gain.setTargetAtTime(0.5 * outside, c.currentTime, 0.5);
    this.walked += distance;
    if (this.walked < 0.78) return;
    this.walked = 0; const b = this.buf.get(`${wood ? 'wood' : 'stone'}-${1 + (this.foot ^= 1)}`); if (!b) return;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = 0.94 + Math.random() * 0.12; g.gain.value = 0.22; s.connect(g).connect(c.destination); s.start();
  }
}
