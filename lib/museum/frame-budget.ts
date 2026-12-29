import type { QualityPreset } from './architecture-spec.ts';
import { nextResolutionScale, QUALITY_ORDER, TIER_PROFILES } from './device-profile.ts';

// Bound the 3D framebuffer independently of CSS, the HUD and the full-size art viewer.
export function renderRatio(quality: QualityPreset, width: number, height: number, dpr: number, scale = 1) {
  const pixels = quality === 'mobile' ? 921600 : quality === 'standard' ? 1500000 : Infinity;
  return Math.min(dpr || 1, TIER_PROFILES[quality].maxDpr, Math.sqrt(pixels / Math.max(1, width * height))) * scale;
}

export class FrameBudget {
  private seconds = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  scale = 1;

  reset(scale = this.scale) {
    this.seconds = this.frames = this.slow = this.fast = 0;
    this.scale = scale;
  }

  // Treat a teleport, tab switch or dialog as a break in the measurement.
  sample(quality: QualityPreset, dt: number): QualityPreset | undefined {
    this.seconds += Math.min(dt, 0.5);
    this.frames++;
    if (this.seconds < 2.5) return;
    const fps = this.frames / this.seconds;
    this.seconds = this.frames = 0;
    this.fast = fps >= 56 && this.scale < 1 ? this.fast + 1 : 0;
    const next = nextResolutionScale(quality, this.scale, fps, this.fast);
    if (next !== this.scale) {
      this.reset(next);
    } else if (fps < 24) {
      if (++this.slow >= 2) {
        const lower = QUALITY_ORDER[QUALITY_ORDER.indexOf(quality) + 1];
        this.reset(lower ? 1 : this.scale);
        return lower;
      }
    } else this.slow = 0;
  }
}
