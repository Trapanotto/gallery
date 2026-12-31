import type { QualityPreset } from './architecture-spec.ts';
import { nextResolutionScale, QUALITY_ORDER, TIER_PROFILES } from './device-profile.ts';

// The HUD and original artworks remain at native resolution. Bound allocations
// for the HDR buffers even when an external monitor reports a very large DPR.
const pixelLimit = { mobile: 921600, standard: 1500000, high: 8294400, ultra: 9437184 };

export function renderRatio(quality: QualityPreset, width: number, height: number, dpr: number, scale = 1) {
  const native = dpr || 1;
  const requested = quality === 'ultra' && native >= 1 ? Math.max(1.25, native) : native;
  const cap = Math.sqrt(pixelLimit[quality] / Math.max(1, width * height));
  return Math.min(requested, TIER_PROFILES[quality].maxDpr, cap) * scale;
}

export class FrameBudget {
  private seconds = 0;
  private frames = 0;
  private late = 0;
  private slow = 0;
  private fast = 0;
  private ceiling: number;
  private cooldown = 0;
  scale = 1;

  constructor(initial: QualityPreset = 'high', saveData = false) {
    this.ceiling = initial === 'high' && !saveData ? 0 : QUALITY_ORDER.indexOf(initial);
  }

  reset(scale = this.scale) {
    this.seconds = this.frames = this.slow = this.fast = this.late = 0;
    this.scale = scale;
  }

  // Changes use disjoint windows. To promote we require native resolution
  // and consistently short frames, including on high-refresh displays.
  sample(quality: QualityPreset, dt: number): QualityPreset | undefined {
    this.seconds += Math.min(dt, 0.5);
    this.frames++;
    if (dt > 0.025) this.late++;
    if (this.seconds < 2.5) return;
    const fps = this.frames / this.seconds;
    const steady = fps >= 56 && this.late <= this.frames * 0.04;
    this.seconds = this.frames = this.late = 0;
    this.cooldown = Math.max(0, this.cooldown - 1);
    this.fast = steady ? this.fast + 1 : 0;
    const next = quality === 'ultra' && fps < 48
      ? this.scale
      : nextResolutionScale(quality, this.scale, fps, this.fast);
    const index = QUALITY_ORDER.indexOf(quality);
    if (next !== this.scale) {
      this.reset(next);
      return;
    }
    // A failed Ultra trial should give back the extra effects before
    // sacrificing more resolution. Defer another trial for a minute.
    const overloaded = quality === 'ultra' ? fps < 48 : fps < 38;
    this.slow = overloaded ? this.slow + 1 : 0;
    if (this.slow >= 2 && index < QUALITY_ORDER.length - 1) {
      this.cooldown = 24;
      this.reset(1);
      return QUALITY_ORDER[index + 1];
    }
    if (this.scale === 1 && this.fast >= 4 && !this.cooldown && index > this.ceiling) {
      this.reset(1);
      return QUALITY_ORDER[index - 1];
    }
  }
}
