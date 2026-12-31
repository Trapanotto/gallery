export type V3 = [number, number, number];
export type M4 = Float32Array;

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const normalize = ([x, y, z]: V3): V3 => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Shortest signed turn from a to b. */
export const turn = (a: number, b: number) => { const d = (b - a) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };

export function perspective(fovy: number, aspect: number, near: number, far: number): M4 {
  const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = (2 * far * near) / (near - far);
  return m;
}
export function ortho(w: number, h: number, near: number, far: number): M4 {
  const m = new Float32Array(16);
  m[0] = 1 / w; m[5] = 1 / h; m[10] = 2 / (near - far); m[14] = (far + near) / (near - far); m[15] = 1;
  return m;
}
/** World-to-camera matrix. Yaw 0 looks north (-z), positive yaw turns left, positive pitch looks up. */
export function view(p: V3, yaw: number, pitch: number): M4 {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return basis(p, [cy, 0, -sy], [sy * sp, cp, cy * sp], [sy * cp, -sp, cy * cp]);
}
export function basis(p: V3, x: V3, y: V3, z: V3): M4 {
  const d = (a: V3) => -(a[0] * p[0] + a[1] * p[1] + a[2] * p[2]);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]);
}
export function mul(a: M4, b: M4, out: M4 = new Float32Array(16)): M4 {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    out[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!;
  return out;
}
/** Direction the camera faces. */
export const forward = (yaw: number, pitch: number): V3 => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
