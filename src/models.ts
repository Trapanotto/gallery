import { mesh, texture, loadBitmap, type GL } from './gl.ts';

export interface Model { vao: WebGLVertexArrayObject; count: number; type: number; lo: number[]; hi: number[]; leaf: boolean; tex: WebGLTexture | null; tris: number }

export async function loadModel(gl: GL, base: string, name: string, texName = name): Promise<Model> {
  const r = await fetch(`${base}models/${name}.km`);
  if (!r.ok || !r.body) throw new Error(name);
  const b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const h = new DataView(b), vc = h.getUint32(4, true), ic = h.getUint32(8, true), flags = h.getUint32(12, true);
  const f = (o: number) => [0, 4, 8].map(i => h.getFloat32(o + i, true));
  let tex: WebGLTexture | null = null;
  if (flags & 1) tex = texture(gl, await loadBitmap(`${base}models/${texName}.webp`), { srgb: true, mips: true, aniso: 4 });
  const index = new Uint16Array(b.slice(40 + vc * 24, 40 + vc * 24 + ic * 2));
  const vao = mesh(gl, new Uint8Array(b, 40, vc * 24), index, [
    [0, 3, gl.UNSIGNED_SHORT, true, 8, 0], [1, 3, gl.BYTE, true, 4, vc * 8], [2, 4, gl.UNSIGNED_BYTE, true, 4, vc * 12],
    [3, 4, gl.UNSIGNED_BYTE, true, 4, vc * 16], [4, 2, gl.UNSIGNED_SHORT, true, 4, vc * 20],
  ]);
  return { vao, count: ic, type: gl.UNSIGNED_SHORT, lo: f(16), hi: f(28), leaf: !!(flags & 2), tex, tris: ic / 3 };
}
