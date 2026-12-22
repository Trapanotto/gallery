import { type AABB, type Mat3, type Mat4, type Vec3 } from './math.ts';

export interface GLContext {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  maxAniso: number;
  hasFloatRT: boolean;
  hasFloatLinear: boolean;
  whiteTex: WebGLTexture;
  flatNormalTex: WebGLTexture;
  defaultArmTex: WebGLTexture; // AO=1, Rough=0.65, Metal=0
  blackTex: WebGLTexture;
  whiteLightmapTex: WebGLTexture;
  defaultHdriTex: WebGLTexture;
  dispose: () => void;
}

export function createGLContext(canvas: HTMLCanvasElement): GLContext {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
    alpha: false,
    stencil: false,
    depth: true,
  });
  if (!gl) throw new Error('WebGL2 wird von diesem Browser/Gerät nicht unterstützt.');

  const hasFloatRT = Boolean(gl.getExtension('EXT_color_buffer_float'));
  const hasFloatLinear = Boolean(gl.getExtension('OES_texture_float_linear'));
  const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic');
  const maxAniso = anisoExt ? Math.min(8, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 1;

  const makeSolid = (r: number, g: number, b: number, a = 255): WebGLTexture => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, a]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  };

  const whiteTex = makeSolid(255, 255, 255);
  const flatNormalTex = makeSolid(128, 128, 255);
  const defaultArmTex = makeSolid(255, 166, 0);
  const blackTex = makeSolid(0, 0, 0);
  const whiteLightmapTex = makeSolid(140, 140, 140);
  const defaultHdriTex = makeSolid(150, 175, 205);

  return {
    gl,
    canvas,
    maxAniso,
    hasFloatRT,
    hasFloatLinear,
    whiteTex,
    flatNormalTex,
    defaultArmTex,
    blackTex,
    whiteLightmapTex,
    defaultHdriTex,
    dispose: () => {
      gl.deleteTexture(whiteTex);
      gl.deleteTexture(flatNormalTex);
      gl.deleteTexture(defaultArmTex);
      gl.deleteTexture(blackTex);
      gl.deleteTexture(whiteLightmapTex);
      gl.deleteTexture(defaultHdriTex);
    },
  };
}

export class ShaderProgram {
  readonly gl: WebGL2RenderingContext;
  readonly program: WebGLProgram;
  private uniforms = new Map<string, WebGLUniformLocation | null>();

  constructor(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string, label = 'shader') {
    this.gl = gl;
    const vs = this.compile(gl.VERTEX_SHADER, vsSrc, `${label}.vert`);
    const fs = this.compile(gl.FRAGMENT_SHADER, fsSrc, `${label}.frag`);
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      throw new Error(`Shader link failed (${label}): ${log}`);
    }
    this.program = p;
  }

  private compile(type: number, src: string, name: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`Shader compile failed (${name}): ${log}`);
    }
    return sh;
  }

  use(): void {
    this.gl.useProgram(this.program);
  }

  loc(name: string): WebGLUniformLocation | null {
    let l = this.uniforms.get(name);
    if (l === undefined) {
      l = this.gl.getUniformLocation(this.program, name);
      this.uniforms.set(name, l);
    }
    return l;
  }

  setMat4(name: string, m: Mat4): void {
    const l = this.loc(name);
    if (l) this.gl.uniformMatrix4fv(l, false, m);
  }

  setMat3(name: string, m: Mat3): void {
    const l = this.loc(name);
    if (l) this.gl.uniformMatrix3fv(l, false, m);
  }

  setVec3(name: string, x: number | Vec3, y = 0, z = 0): void {
    const l = this.loc(name);
    if (!l) return;
    if (Array.isArray(x)) this.gl.uniform3f(l, x[0], x[1], x[2]);
    else this.gl.uniform3f(l, x, y, z);
  }

  setVec4(name: string, x: number, y: number, z: number, w: number): void {
    const l = this.loc(name);
    if (l) this.gl.uniform4f(l, x, y, z, w);
  }

  setVec2(name: string, x: number, y: number): void {
    const l = this.loc(name);
    if (l) this.gl.uniform2f(l, x, y);
  }

  setFloat(name: string, v: number): void {
    const l = this.loc(name);
    if (l) this.gl.uniform1f(l, v);
  }

  setInt(name: string, v: number): void {
    const l = this.loc(name);
    if (l) this.gl.uniform1i(l, v);
  }

  setTex(name: string, unit: number, tex: WebGLTexture | null): void {
    const l = this.loc(name);
    if (!l) return;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
    this.gl.uniform1i(l, unit);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
  }
}

export interface MeshAttributes {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  uv2s?: Float32Array;
  tangents?: Float32Array;
  indices?: Uint32Array | Uint16Array;
  aabb: AABB;
}

export class GPUMesh {
  readonly gl: WebGL2RenderingContext;
  readonly vao: WebGLVertexArrayObject;
  readonly indexCount: number;
  readonly vertexCount: number;
  readonly indexType: number;
  readonly aabb: AABB;
  instanceCount = 0;
  private buffers: WebGLBuffer[] = [];
  private posBuf: WebGLBuffer | null = null;

  constructor(gl: WebGL2RenderingContext, data: MeshAttributes) {
    this.gl = gl;
    this.aabb = data.aabb;
    this.vertexCount = data.positions.length / 3;
    const vao = gl.createVertexArray()!;
    this.vao = vao;
    gl.bindVertexArray(vao);

    const bindAttr = (loc: number, arr: Float32Array, size: number) => {
      const buf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      this.buffers.push(buf);
      if (loc === 0) this.posBuf = buf;
    };

    bindAttr(0, data.positions, 3);
    bindAttr(1, data.normals, 3);
    bindAttr(2, data.uvs, 2);
    bindAttr(3, data.uv2s ?? data.uvs, 2);
    if (data.tangents) {
      bindAttr(4, data.tangents, 4);
    } else {
      const tan = new Float32Array(this.vertexCount * 4);
      for (let i = 0; i < this.vertexCount; i++) { tan[i * 4] = 1; tan[i * 4 + 3] = 1; }
      bindAttr(4, tan, 4);
    }

    if (data.indices) {
      const ibuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
      this.buffers.push(ibuf);
      this.indexCount = data.indices.length;
      this.indexType = data.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    } else {
      this.indexCount = 0;
      this.indexType = 0;
    }

    gl.bindVertexArray(null);
  }

  attachInstances(matrices: Float32Array, colors?: Float32Array): void {
    const gl = this.gl;
    this.instanceCount = matrices.length / 16;
    gl.bindVertexArray(this.vao);

    const mb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, mb);
    gl.bufferData(gl.ARRAY_BUFFER, matrices, gl.STATIC_DRAW);
    for (let c = 0; c < 4; c++) {
      const loc = 5 + c;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 64, c * 16);
      gl.vertexAttribDivisor(loc, 1);
    }
    this.buffers.push(mb);

    const cb = gl.createBuffer()!;
    const colArr = colors ?? new Float32Array(this.instanceCount * 3).fill(1);
    gl.bindBuffer(gl.ARRAY_BUFFER, cb);
    gl.bufferData(gl.ARRAY_BUFFER, colArr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(9);
    gl.vertexAttribPointer(9, 3, gl.FLOAT, false, 12, 0);
    gl.vertexAttribDivisor(9, 1);
    this.buffers.push(cb);

    gl.bindVertexArray(null);
  }

  draw(mode: number = this.gl.TRIANGLES): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    if (this.instanceCount > 0) {
      if (this.indexCount > 0) gl.drawElementsInstanced(mode, this.indexCount, this.indexType, 0, this.instanceCount);
      else gl.drawArraysInstanced(mode, 0, this.vertexCount, this.instanceCount);
    } else {
      if (this.indexCount > 0) gl.drawElements(mode, this.indexCount, this.indexType, 0);
      else gl.drawArrays(mode, 0, this.vertexCount);
    }
  }

  updatePositions(arr: Float32Array): void {
    if (!this.posBuf) return;
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.posBuf);
    this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, arr);
  }

  dispose(): void {
    for (const b of this.buffers) this.gl.deleteBuffer(b);
    this.buffers.length = 0;
    this.gl.deleteVertexArray(this.vao);
  }
}

export class RenderTarget {
  readonly gl: WebGL2RenderingContext;
  readonly fbo: WebGLFramebuffer;
  colorTex: WebGLTexture | null = null;
  depthTex: WebGLTexture | null = null;
  width: number;
  height: number;
  readonly isHDR: boolean;
  readonly hasDepth: boolean;
  readonly depthOnly: boolean;

  constructor(
    ctx: GLContext,
    w: number,
    h: number,
    opts: { hdr?: boolean; depth?: boolean; depthOnly?: boolean } = {},
  ) {
    this.gl = ctx.gl;
    this.width = Math.max(1, Math.floor(w));
    this.height = Math.max(1, Math.floor(h));
    this.isHDR = Boolean(opts.hdr && ctx.hasFloatRT);
    this.hasDepth = Boolean(opts.depth || opts.depthOnly);
    this.depthOnly = Boolean(opts.depthOnly);
    this.fbo = this.gl.createFramebuffer()!;
    this.alloc(ctx);
  }

  private alloc(ctx: GLContext): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);

    if (!this.depthOnly) {
      const ct = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, ct);
      if (this.isHDR) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, this.width, this.height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      const filter = (!this.isHDR || ctx.hasFloatLinear) ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ct, 0);
      this.colorTex = ct;
    } else {
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
    }

    if (this.hasDepth) {
      const dt = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, dt);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.width, this.height, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dt, 0);
      this.depthTex = dt;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resize(ctx: GLContext, w: number, h: number): void {
    const nw = Math.max(1, Math.floor(w));
    const nh = Math.max(1, Math.floor(h));
    if (nw === this.width && nh === this.height) return;
    if (this.colorTex) this.gl.deleteTexture(this.colorTex);
    if (this.depthTex) this.gl.deleteTexture(this.depthTex);
    this.width = nw;
    this.height = nh;
    this.alloc(ctx);
  }

  bind(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
  }

  dispose(): void {
    if (this.colorTex) this.gl.deleteTexture(this.colorTex);
    if (this.depthTex) this.gl.deleteTexture(this.depthTex);
    this.gl.deleteFramebuffer(this.fbo);
  }
}

export function uploadCanvasTexture(
  ctx: GLContext,
  canvas: HTMLCanvasElement,
  opts: { srgb?: boolean; repeat?: boolean; mipmaps?: boolean } = {},
): WebGLTexture {
  const gl = ctx.gl;
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  const internalFmt = opts.srgb === false ? gl.RGBA8 : gl.SRGB8_ALPHA8;
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  const wrap = opts.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (opts.mipmaps !== false) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (ctx.maxAniso > 1) {
      const ext = gl.getExtension('EXT_texture_filter_anisotropic');
      if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, ctx.maxAniso);
    }
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}

export async function loadImageTexture(
  ctx: GLContext,
  url: string,
  opts: { srgb?: boolean; repeat?: boolean; flipY?: boolean } = {},
): Promise<WebGLTexture> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading texture ${url}`);
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob, { imageOrientation: opts.flipY === false ? 'none' : 'flipY' });
  const gl = ctx.gl;
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  const internalFmt = opts.srgb === false ? gl.RGBA8 : gl.SRGB8_ALPHA8;
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  bitmap.close();
  const wrap = opts.repeat !== false ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (ctx.maxAniso > 1) {
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, ctx.maxAniso);
  }
  return t;
}

/**
 * Pure TypeScript Radiance .hdr (RGBE) parser -> RGBA16F/RGBA32F/RGBA8 equirectangular texture.
 */
export async function loadHDRTexture(ctx: GLContext, url: string): Promise<WebGLTexture> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading HDR ${url}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  let pos = 0;
  const readLine = (): string => {
    let s = '';
    while (pos < buf.length && buf[pos] !== 10) s += String.fromCharCode(buf[pos++]);
    pos++;
    return s;
  };
  let line = '';
  while (pos < buf.length) {
    line = readLine();
    if (line === '') break;
  }
  const dimLine = readLine();
  const match = /-Y\s+(\d+)\s+\+X\s+(\d+)/.exec(dimLine);
  if (!match) throw new Error(`Unsupported HDR resolution header: ${dimLine}`);
  const height = Number(match[1]);
  const width = Number(match[2]);

  const rgbe = new Uint8Array(width * height * 4);
  const scan = new Uint8Array(width * 4);
  for (let y = 0; y < height; y++) {
    const a = buf[pos++], b = buf[pos++], c = buf[pos++], d = buf[pos++];
    if (a !== 2 || b !== 2 || ((c << 8) | d) !== width) {
      throw new Error('Unsupported non-RLE HDR format');
    }
    for (let ch = 0; ch < 4; ch++) {
      let x = 0;
      while (x < width) {
        const count = buf[pos++];
        if (count > 128) {
          const run = count - 128;
          const val = buf[pos++];
          for (let k = 0; k < run; k++) scan[(x + k) * 4 + ch] = val;
          x += run;
        } else {
          for (let k = 0; k < count; k++) scan[(x + k) * 4 + ch] = buf[pos++];
          x += count;
        }
      }
    }
    rgbe.set(scan, y * width * 4);
  }

  // Decode RGBE to RGBA8 (tonemapped soft linear-like) or RGBA32F/float clamped safely
  const gl = ctx.gl;
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  if (ctx.hasFloatRT && ctx.hasFloatLinear) {
    const fdata = new Float32Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const e = rgbe[i * 4 + 3];
      if (e === 0) {
        fdata[i * 4 + 3] = 1;
      } else {
        const scale = Math.pow(2.0, e - 128 - 8);
        fdata[i * 4] = Math.min(18, rgbe[i * 4] * scale);
        fdata[i * 4 + 1] = Math.min(18, rgbe[i * 4 + 1] * scale);
        fdata[i * 4 + 2] = Math.min(18, rgbe[i * 4 + 2] * scale);
        fdata[i * 4 + 3] = 1;
      }
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, fdata);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    const udata = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const e = rgbe[i * 4 + 3];
      const scale = e === 0 ? 0 : Math.pow(2.0, e - 128 - 8);
      for (let c = 0; c < 3; c++) {
        const lin = rgbe[i * 4 + c] * scale;
        udata[i * 4 + c] = Math.min(255, Math.round((lin / (1 + lin)) * 255));
      }
      udata[i * 4 + 3] = 255;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, udata);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
