import type { Visitor } from './visitor.ts';

type View = Pick<Visitor, 'entered' | 'manualCam' | 'inspecting' | 'minimap' | 'search' | 'catalogOpen'>;

export function viewActive(view: View) {
  return (view.entered || view.manualCam) && !view.inspecting && !view.minimap && !view.search && !view.catalogOpen;
}

// One clock for simulation and the adaptive renderer. Never count loading,
// background time or deliberate pauses as slow GPU frames.
export class FrameClock {
  private last?: number;

  pause() {
    this.last = undefined;
  }

  advance(now: number, view: View) {
    if (!viewActive(view)) {
      this.pause();
      return 0;
    }
    const elapsed = this.last === undefined ? 1 / 60 : Math.max(0.0001, (now - this.last) / 1000);
    this.last = now;
    return elapsed;
  }
}
