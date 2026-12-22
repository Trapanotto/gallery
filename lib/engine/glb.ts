import { MeshoptDecoder } from './meshopt-decoder.js';
import { aabbEmpty, aabbExpand, m4, type Mat4 } from './math.ts';
import { GPUMesh, type GLContext } from './gl.ts';

export interface GLBPrimitiveMesh {
  mesh: GPUMesh;
  worldMatrix: Mat4;
  baseColor: [number, number, number, number];
  metallic: number;
  roughness: number;
  baseColorTex: WebGLTexture | null;
}

export interface LoadedGLB {
  primitives: GLBPrimitiveMesh[];
  textures: WebGLTexture[];
  dispose: () => void;
}

interface GLTFBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  extensions?: {
    EXT_meshopt_compression?: {
      buffer: number;
      byteOffset?: number;
      byteLength: number;
      byteStride: number;
      count: number;
      mode: 'ATTRIBUTES' | 'TRIANGLES' | 'INDICES';
      filter?: 'NONE' | 'OCTAHEDRAL' | 'QUATERNION' | 'EXPONENTIAL';
    };
  };
}

interface GLTFAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
  normalized?: boolean;
}

interface GLTFJson {
  scenes?: Array<{ nodes?: number[] }>;
  scene?: number;
  nodes?: Array<{
    name?: string;
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: [number, number, number];
    rotation?: [number, number, number, number];
    scale?: [number, number, number];
  }>;
  meshes?: Array<{
    name?: string;
    primitives: Array<{
      attributes: Record<string, number>;
      indices?: number;
      material?: number;
    }>;
  }>;
  materials?: Array<{
    pbrMetallicRoughness?: {
      baseColorFactor?: [number, number, number, number];
      baseColorTexture?: { index: number };
      metallicFactor?: number;
      roughnessFactor?: number;
    };
  }>;
  textures?: Array<{
    source?: number;
    extensions?: { EXT_texture_webp?: { source: number } };
  }>;
  images?: Array<{ bufferView?: number; mimeType?: string }>;
  bufferViews?: GLTFBufferView[];
  accessors?: GLTFAccessor[];
}

const COMP_SIZE: Record<number, number> = {
  5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4,
};
const TYPE_COUNT: Record<string, number> = {
  SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16,
};

function readComponent(dv: DataView, offset: number, compType: number, normalized: boolean): number {
  switch (compType) {
    case 5126: return dv.getFloat32(offset, true);
    case 5120: { const v = dv.getInt8(offset); return normalized ? Math.max(-1, v / 127) : v; }
    case 5121: { const v = dv.getUint8(offset); return normalized ? v / 255 : v; }
    case 5122: { const v = dv.getInt16(offset, true); return normalized ? Math.max(-1, v / 32767) : v; }
    case 5123: { const v = dv.getUint16(offset, true); return normalized ? v / 65535 : v; }
    case 5125: return dv.getUint32(offset, true);
    default: return 0;
  }
}

/**
 * Self-contained native GLB 2.0 loader for the custom WebGL2 engine!
 * Supports EXT_meshopt_compression, KHR_mesh_quantization, EXT_texture_webp & node normalization.
 */
export async function loadGLB(ctx: GLContext, url: string, targetHeight = 2.0): Promise<LoadedGLB> {
  await MeshoptDecoder.ready;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading GLB ${url}`);
  const arrBuf = await res.arrayBuffer();
  const dv = new DataView(arrBuf);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error(`Invalid GLB magic: ${url}`);

  let offset = 12;
  let json: GLTFJson | null = null;
  let binChunk: Uint8Array | null = null;
  while (offset < arrBuf.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    if (chunkType === 0x4E4F534A) {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(arrBuf, chunkStart, chunkLen)));
    } else if (chunkType === 0x004E4942) {
      binChunk = new Uint8Array(arrBuf, chunkStart, chunkLen);
    }
    offset = chunkStart + chunkLen;
  }
  if (!json || !binChunk) throw new Error(`Incomplete GLB: ${url}`);

  const bufferViews = json.bufferViews ?? [];
  const decodedViews = new Map<number, Uint8Array>();

  const getViewBytes = (bvIdx: number): Uint8Array => {
    const cached = decodedViews.get(bvIdx);
    if (cached) return cached;
    const bv = bufferViews[bvIdx];
    const ext = bv.extensions?.EXT_meshopt_compression;
    if (ext) {
      const srcOffset = ext.byteOffset ?? 0;
      const src = binChunk.subarray(srcOffset, srcOffset + ext.byteLength);
      const out = new Uint8Array(ext.count * ext.byteStride);
      MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride, src, ext.mode, ext.filter ?? 'NONE');
      decodedViews.set(bvIdx, out);
      return out;
    }
    const start = bv.byteOffset ?? 0;
    const slice = binChunk.subarray(start, start + bv.byteLength);
    decodedViews.set(bvIdx, slice);
    return slice;
  };

  const readAccessorFloats = (accIdx: number): Float32Array => {
    const acc = (json!.accessors ?? [])[accIdx];
    const nComp = TYPE_COUNT[acc.type];
    const cSize = COMP_SIZE[acc.componentType];
    const out = new Float32Array(acc.count * nComp);
    if (acc.bufferView === undefined) return out;
    const bv = bufferViews[acc.bufferView];
    const bytes = getViewBytes(acc.bufferView);
    const vDv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const stride = bv.byteStride && bv.byteStride > 0 ? bv.byteStride : nComp * cSize;
    const baseOff = acc.byteOffset ?? 0;
    const norm = Boolean(acc.normalized);
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < nComp; c++) {
        out[i * nComp + c] = readComponent(vDv, baseOff + i * stride + c * cSize, acc.componentType, norm);
      }
    }
    return out;
  };

  const readAccessorIndices = (accIdx: number): Uint32Array => {
    const acc = (json!.accessors ?? [])[accIdx];
    const out = new Uint32Array(acc.count);
    if (acc.bufferView === undefined) return out;
    const cSize = COMP_SIZE[acc.componentType];
    const bytes = getViewBytes(acc.bufferView);
    const vDv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const baseOff = acc.byteOffset ?? 0;
    for (let i = 0; i < acc.count; i++) {
      out[i] = readComponent(vDv, baseOff + i * cSize, acc.componentType, false);
    }
    return out;
  };

  // Decode embedded textures (WebP/PNG/JPEG)
  const textures: WebGLTexture[] = [];
  const gl = ctx.gl;
  const loadedSources = new Map<number, WebGLTexture>();
  const getTexture = async (texIdx: number | undefined): Promise<WebGLTexture | null> => {
    if (texIdx === undefined) return null;
    const texDef = (json!.textures ?? [])[texIdx];
    const srcIdx = texDef?.extensions?.EXT_texture_webp?.source ?? texDef?.source;
    if (srcIdx === undefined) return null;
    if (loadedSources.has(srcIdx)) return loadedSources.get(srcIdx)!;
    const imgDef = (json!.images ?? [])[srcIdx];
    if (!imgDef || imgDef.bufferView === undefined) return null;
    try {
      const bytes = getViewBytes(imgDef.bufferView);
      const copy = new Uint8Array(bytes);
      const blob = new Blob([copy.buffer], { type: imgDef.mimeType ?? 'image/webp' });
      const bmp = await createImageBitmap(blob);
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      bmp.close();
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      loadedSources.set(srcIdx, t);
      textures.push(t);
      return t;
    } catch {
      return null;
    }
  };

  // Walk scene hierarchy collecting world matrices & primitives
  const rawPrims: Array<{ prim: NonNullable<GLTFJson['meshes']>[number]['primitives'][number]; world: Mat4 }> = [];
  const nodes = json.nodes ?? [];
  const meshes = json.meshes ?? [];
  const globalBox = aabbEmpty();

  const visit = (nodeIdx: number, parentWorld: Mat4) => {
    const node = nodes[nodeIdx];
    if (!node) return;
    const local = m4.create();
    if (node.matrix && node.matrix.length === 16) local.set(node.matrix);
    else m4.fromQuatTRS(local, node.translation ?? [0, 0, 0], node.rotation ?? [0, 0, 0, 1], node.scale ?? [1, 1, 1]);
    const world = m4.create();
    m4.multiply(world, parentWorld, local);
    if (node.mesh !== undefined && meshes[node.mesh]) {
      for (const prim of meshes[node.mesh].primitives) {
        if (prim.attributes.POSITION !== undefined) {
          rawPrims.push({ prim, world });
        }
      }
    }
    if (node.children) for (const c of node.children) visit(c, world);
  };

  const sceneDef = (json.scenes ?? [])[json.scene ?? 0];
  const rootWorld = m4.create();
  for (const n of sceneDef?.nodes ?? []) visit(n, rootWorld);

  // First pass: decode positions & compute overall bounds for clean height normalization
  const decoded: Array<{
    pos: Float32Array;
    norm: Float32Array;
    uv: Float32Array;
    idx?: Uint32Array;
    world: Mat4;
    matIdx?: number;
  }> = [];

  for (const { prim, world } of rawPrims) {
    const pos = readAccessorFloats(prim.attributes.POSITION);
    const vc = pos.length / 3;
    const idx = prim.indices !== undefined ? readAccessorIndices(prim.indices) : undefined;
    let norm: Float32Array;
    if (prim.attributes.NORMAL !== undefined) {
      norm = readAccessorFloats(prim.attributes.NORMAL);
    } else {
      norm = new Float32Array(vc * 3);
      for (let i = 0; i < vc; i++) norm[i * 3 + 1] = 1;
    }
    const uv = prim.attributes.TEXCOORD_0 !== undefined ? readAccessorFloats(prim.attributes.TEXCOORD_0) : new Float32Array(vc * 2);

    for (let i = 0; i < vc; i++) {
      const p = m4.transformPoint(world, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      aabbExpand(globalBox, p[0], p[1], p[2]);
    }
    decoded.push({ pos, norm, uv, idx, world, matIdx: prim.material });
  }

  // Normalize so model sits flush at y=0, centered on X/Z, scaled to targetHeight
  const curH = Math.max(0.001, globalBox.maxY - globalBox.minY);
  const scale = targetHeight / curH;
  const cx = (globalBox.minX + globalBox.maxX) * 0.5;
  const cz = (globalBox.minZ + globalBox.maxZ) * 0.5;
  const normMat = m4.create();
  m4.fromEulerYXZ(normMat, -cx * scale, -globalBox.minY * scale, -cz * scale, 0, 0, 0, scale, scale, scale);

  const primitives: GLBPrimitiveMesh[] = [];
  for (const d of decoded) {
    const box = aabbEmpty();
    for (let i = 0; i < d.pos.length; i += 3) aabbExpand(box, d.pos[i], d.pos[i + 1], d.pos[i + 2]);
    const mesh = new GPUMesh(gl, { positions: d.pos, normals: d.norm, uvs: d.uv, indices: d.idx, aabb: box });
    const worldMatrix = m4.create();
    m4.multiply(worldMatrix, normMat, d.world);
    const matDef = d.matIdx !== undefined ? (json.materials ?? [])[d.matIdx]?.pbrMetallicRoughness : undefined;
    const baseColorTex = await getTexture(matDef?.baseColorTexture?.index);
    primitives.push({
      mesh,
      worldMatrix,
      baseColor: matDef?.baseColorFactor ?? [0.82, 0.78, 0.72, 1],
      metallic: matDef?.metallicFactor ?? 0.25,
      roughness: matDef?.roughnessFactor ?? 0.45,
      baseColorTex,
    });
  }

  return {
    primitives,
    textures,
    dispose: () => {
      primitives.forEach((p) => p.mesh.dispose());
      textures.forEach((t) => gl.deleteTexture(t));
    },
  };
}
