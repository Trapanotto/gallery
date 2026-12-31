// Distances in metres, in the same X/Z plane as the museum floor plan.
type Interest = readonly [x: number, z: number, radius: number];
const courtyard: Interest = [-36, -6, 32];
const plaza: Interest = [0, 37, 25];
const decor: Record<string, Interest[]> = {
  rock_moss_set_01: [courtyard],
  calathea_orbifolia_01: [courtyard],
  shrub_02: [courtyard, plaza],
  fern_02: [courtyard, plaza],
  bronze_whale_statue: [plaza],
  horse_statue_01: [[-13.2, 20.9, 11]],
};

export function modelAreas(id: string): Interest[] {
  return decor[id] ?? []; // Entrance furnishings are always needed.
}

interface Job {
  areas: Interest[];
  run: () => Promise<void>;
}

export class ModelStream {
  private waiting: Job[] = [];
  private active = 0;

  private readonly limit: number;
  private readonly onAvailable?: () => void;

  constructor(limit: number, onAvailable?: () => void) {
    this.limit = limit;
    this.onAvailable = onAvailable;
  }

  queue<T>(task: () => Promise<T>, areas: Interest[] = []): Promise<T> {
    return new Promise((resolve, reject) => {
      this.waiting.push({ areas, run: async () => {
        try { resolve(await task()); } catch (error) { reject(error); }
      } });
    });
  }

  // Always evaluate against the current camera, including when a slot opens between frames.
  update(x: number, z: number, yaw: number): void {
    if (!this.waiting.length || this.active >= this.limit) return;
    const forwardX = -Math.sin(yaw), forwardZ = -Math.cos(yaw);
    while (this.active < this.limit && this.waiting.length) {
      let best = Infinity, index = -1;
      this.waiting.forEach(({ areas }, i) => {
        if (!areas.length && best > 0) { best = 0; index = i; }
        for (const [cx, cz, radius] of areas) {
          const dx = cx - x, dz = cz - z;
          const distance = Math.hypot(dx, dz);
          if (distance > radius || distance >= best) continue;
          // Also stream objects very close behind us so that turning feels immediate.
          if (distance > 10 && dx * forwardX + dz * forwardZ < -0.35 * distance) continue;
          best = distance;
          index = i;
        }
      });
      if (index < 0) break;
      const [job] = this.waiting.splice(index, 1);
      this.active++;
      void job.run().finally(() => {
        this.active--;
        if (this.waiting.length) this.onAvailable?.();
      });
    }
  }
}
