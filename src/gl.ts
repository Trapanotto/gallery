import { source, type ProgramName } from './shaders.ts';

export type GL = WebGL2RenderingContext;
type Value = number | Float32Array | readonly number[];

/** A program with cached uniform locations. Textures are bound by name to fixed units. */
export class Program {
  gl: GL; handle: WebGLProgram; private shaders: WebGLShader[]; private loc = new Map<string, [WebGLUniformLocation, number] | null>(); ready = false;
  constructor(gl: GL, name: ProgramName, defs: string) {
    this.gl = gl;
    const [vs, fs] = source(name, defs);
    this.handle = gl.createProgram()!;
    this.shaders = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, text]) => {
      const s = gl.createShader(type as number)!;
      gl.shaderSource(s, text as string); gl.compileShader(s); gl.attachShader(this.handle, s);
      return s;
    });
    gl.linkProgram(this.handle);
  }
  /** Collects the link result; call only when it is due, because it waits for the driver. */
  finish() {
    if (this.ready) return;
    const gl = this.gl;
    if (!gl.getProgramParameter(this.handle, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(gl.getProgramInfoLog(this.handle) + ' ' + this.shaders.map(s => gl.getShaderInfoLog(s)).join('\n'));
    this.shaders.forEach(s => gl.deleteShader(s));
    const n = gl.getProgramParameter(this.handle, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const u = gl.getActiveUniform(this.handle, i)!, name = u.name.replace('[0]', '');
      this.loc.set(name, [gl.getUniformLocation(this.handle, u.name)!, u.type]);
    }
    gl.useProgram(this.handle);
    for (const [name, unit] of Object.entries(UNITS)) { const l = this.loc.get(name); if (l) gl.uniform1i(l[0], unit); }
    this.ready = true;
  }
  use() { this.finish(); this.gl.useProgram(this.handle); return this; }
  set(name: string, v: Value) {
    const l = this.loc.get(name), gl = this.gl;
    if (!l) return this;
    if (typeof v === 'number') gl.uniform1f(l[0], v);
    else switch (l[1]) {
      case gl.FLOAT_VEC2: gl.uniform2fv(l[0], v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(l[0], v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(l[0], v); break;
      default: gl.uniformMatrix4fv(l[0], false, v);
    }
    return this;
  }
}

export const UNITS = { uLight: 0, uPano: 1, uShadow: 2, uSurf: 3, uDetail: 4, uRefl: 5, uTex: 6, uSheet: 7, uWave: 8, uInk: 9, uBloom: 10 } as const;
export function bind(gl: GL, unit: keyof typeof UNITS, tex: WebGLTexture | null, target: number = gl.TEXTURE_2D) {
  gl.activeTexture(gl.TEXTURE0 + UNITS[unit]); gl.bindTexture(target, tex);
}

/** Mobile lines drop requests now and then: three attempts before giving up. */
export async function loadBitmap(url: string): Promise<ImageBitmap> {
  for (let n = 0; ; n++) try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch (e) { if (n === 2) throw e; await new Promise(r => setTimeout(r, 500 + n * 1000)); }
}

export interface TexOptions { srgb?: boolean; mips?: boolean; repeat?: boolean; aniso?: number }
/** Whether depth textures can be compared while sampling. The answer is always "dark" on some systems. */
export function compares(gl: GL): boolean {
  const t = gl.createTexture(), f = gl.createFramebuffer(), to = target(gl, 1, 1, { format: gl.RGBA8 }), p = new Program(gl, 'probe', '');
  bind(gl, 'uShadow', t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1, 1); filter(gl, gl.TEXTURE_2D, {});
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo); gl.viewport(0, 0, 1, 1); gl.disable(gl.DEPTH_TEST); p.use(); gl.drawArrays(gl.TRIANGLES, 0, 3);
  const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(t); gl.deleteProgram(p.handle); to.free();
  return px[0]! > 200;
}
export function filter(gl: GL, target: number, o: TexOptions) {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const w = o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, w); gl.texParameteri(target, gl.TEXTURE_WRAP_T, w);
  const e = o.aniso ? gl.getExtension('EXT_texture_filter_anisotropic') : null;
  if (e) gl.texParameterf(target, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso!, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
}
const levels = (w: number, h: number) => Math.floor(Math.log2(Math.max(w, h))) + 1;

export function texture(gl: GL, img: ImageBitmap, o: TexOptions = {}): WebGLTexture {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, o.mips ? levels(img.width, img.height) : 1, o.srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, img.width, img.height);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, img);
  filter(gl, gl.TEXTURE_2D, o);
  if (o.mips) gl.generateMipmap(gl.TEXTURE_2D);
  img.close();
  return t;
}
/** Vertical strip of square tiles to a texture array. */
export async function arrayTexture(gl: GL, strip: ImageBitmap, o: TexOptions): Promise<WebGLTexture> {
  const s = strip.width, n = strip.height / s;
  const tiles = await Promise.all(Array.from({ length: n }, (_, i) => createImageBitmap(strip, 0, i * s, s, s, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
  strip.close();
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels(s, s), o.srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, s, s, n);
  tiles.forEach((img, i) => { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, s, s, 1, gl.RGBA, gl.UNSIGNED_BYTE, img); img.close(); });
  filter(gl, gl.TEXTURE_2D_ARRAY, { ...o, mips: true, repeat: true });
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  return t;
}

export interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture | null; w: number; h: number; free(): void }
export function target(gl: GL, w: number, h: number, o: { format: number; depth?: boolean; samples?: number; mips?: boolean }): Target {
  const fbo = gl.createFramebuffer()!, own: WebGLRenderbuffer[] = [];
  let tex: WebGLTexture | null = null;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  const rb = (format: number, at: number) => {
    const r = gl.createRenderbuffer()!; own.push(r);
    gl.bindRenderbuffer(gl.RENDERBUFFER, r);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, o.samples ?? 0, format, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r);
  };
  if (o.samples) rb(o.format, gl.COLOR_ATTACHMENT0);
  else {
    tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, o.mips ? Math.min(6, levels(w, h)) : 1, o.format, w, h);
    filter(gl, gl.TEXTURE_2D, { mips: o.mips });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  }
  if (o.depth) rb(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost();
  const free = () => { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); own.forEach(r => gl.deleteRenderbuffer(r)); };
  if (!ok) { free(); throw new Error('render target unsupported'); }
  return { fbo, tex, w, h, free };
}

export function mesh(gl: GL, data: ArrayBufferView | null, index: Uint16Array | Uint32Array | null, attribs: [loc: number, size: number, type: number, norm: boolean, stride: number, offset: number][]) {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data!, gl.STATIC_DRAW);
  for (const [loc, size, type, norm, stride, offset] of attribs) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, stride, offset); }
  if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
  gl.bindVertexArray(null);
  return vao;
}
