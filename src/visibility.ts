// Which cells can be seen through the doorways? Walks the portals and narrows the screen window at each one.
import { cells, cellAt, portals, type Portal } from './world.ts';
import type { M4, V3 } from './math.ts';

type Rect = [number, number, number, number];
/** Screen bounds of a doorway, or null when it is behind the eye. */
function bounds(p: Portal, m: M4): Rect | null {
  let x0 = 9, y0 = 9, x1 = -9, y1 = -9, front = 0;
  for (let i = 0; i < 8; i++) {
    const x = (i & 1 ? p.max : p.min)[0], y = (i & 2 ? p.max : p.min)[1], z = (i & 4 ? p.max : p.min)[2];
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    if (w < 0.05) continue;
    front++;
    const a = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w, b = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
    x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
  }
  return front === 0 ? null : front < 8 ? [-1, -1, 1, 1] : [x0, y0, x1, y1];
}

/** Visible cells, nearest first. */
export function visible(eye: V3, m: M4): number[] {
  const start = cellAt(eye[0], eye[2]), out: number[] = [start];
  const walk = (cell: number, r: Rect, from: number[]) => {
    for (const p of portals) {
      const to = p.a === cell ? p.b : p.b === cell ? p.a : -1;
      if (to < 0 || from.includes(to)) continue;
      const b = bounds(p, m);
      if (!b) continue;
      const n: Rect = [Math.max(r[0], b[0]), Math.max(r[1], b[1]), Math.min(r[2], b[2]), Math.min(r[3], b[3])];
      if (n[0] >= n[2] || n[1] >= n[3]) continue;
      if (!out.includes(to)) out.push(to);
      if (from.length < 12) walk(to, n, [...from, to]);
    }
  };
  walk(start, [-1, -1, 1, 1], [start]);
  return out;
}
export const neighbours = cells.map((_, i) => portals.flatMap(p => (p.a === i ? [p.b] : p.b === i ? [p.a] : [])));
