import * as THREE from 'three';
import { assetUrl } from '../assets.ts';
import type { QualityPreset } from './architecture-spec.ts';
import mobileAssets from './mobile-assets.json' with { type: 'json' };
import manifest from './texture-manifest.json' with { type: 'json' };

export interface StreamOptions {
  srgb?: boolean;
  repeat?: [number, number];
  wrap?: boolean;
  /** Rows are stored bottom-up unless true (matches canvas vs. data textures). */
  flipY?: boolean;
  anisotropy?: number;
  /** Shown until the image arrives. */
  fill?: [number, number, number, number?];
  /** Lower loads first. Priority 0 is part of the loading bar. */
  priority?: number;
}

interface Entry {
  path: string;
  source: THREE.Texture;
  users: THREE.Texture[];
  flipY: boolean;
  priority: number;
  bitmap?: ImageBitmap;
  resolution?: number;
  requested?: number;
  state: 'queued' | 'loading' | 'decoded' | 'done' | 'failed';
  onReady: Array<() => void>;
}

const NORMAL_FILL: [number, number, number] = [128, 128, 255];
const MANIFEST = manifest as unknown as Record<string, { fill: [number, number, number]; large: boolean }>;
// Surfaces around the entrance load first; everything else follows.
const PRIORITY: Array<[RegExp, number]> = [
  [/^(travertine|valser_slab|micro|brushed)_/, 0],
  [/^(plaster_albedo|parquet_albedo|basalt_tile_|basalt_wall_|valser_mono_)/, 1],
  [/^(plaster|parquet|concrete|oak|birch|slate|limewash|jura)_/, 2],
];
const defaultPriority = (path: string) => PRIORITY.find(([re]) => re.test(path))?.[1] ?? 3;

/**
 * A request or decode that never answers must not keep its place in the queue for good. Only time
 * in which the page was running counts: on a slow phone the first shaders can block it for half a
 * minute, and a plain timer would then throw away pictures that had long arrived.
 */
export const within = <T>(ms: number, job: Promise<T>, what: string, steps = 30): Promise<T> => new Promise((resolve, reject) => {
  let left = steps;
  const timer = setInterval(() => {
    if (--left > 0) return;
    clearInterval(timer);
    reject(new Error(`${what} timed out`));
  }, ms / steps);
  job.then(resolve, reject).finally(() => clearInterval(timer));
});

const decode = async (url: string, flipY: boolean, signal: AbortSignal): Promise<ImageBitmap> => {
  const res = await fetch(assetUrl(url), { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return createImageBitmap(await res.blob(), {
    imageOrientation: flipY ? 'flipY' : 'none',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
};

let decodeHangs = false;
const decodeImage = async (url: string, signal: AbortSignal): Promise<HTMLImageElement> => {
  const img = new Image();
  img.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    const cancel = () => {
      img.removeAttribute('src');
      reject(signal.reason);
    };
    signal.addEventListener('abort', cancel, { once: true });
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`image ${url} failed`));
    img.addEventListener('load', () => signal.removeEventListener('abort', cancel));
    img.addEventListener('error', () => signal.removeEventListener('abort', cancel));
    img.src = assetUrl(url);
  });
  // Only a hint, onload already guarantees the pixels. Safari can leave it pending forever.
  if (img.decode && !decodeHangs) await within(1200, img.decode(), 'decode').catch((e: Error) => { decodeHangs = / timed out$/.test(e.message); });
  return img;
};

interface Upload { tex: THREE.Texture; extras?: THREE.Texture[]; resolve: (t: THREE.Texture) => void; reject: (error: Error) => void }

/**
 * Streams every image texture. Materials get a usable 1×1 texture at once, so
 * their shaders never change; images decode off the main thread and at most one
 * is uploaded per frame, which keeps walking smooth while details arrive.
 */
export class TextureStream {
  private controller = new AbortController();
  private entries = new Map<string, Entry>();
  private uploads: Entry[] = [];
  private loading = 0;
  private renderer: THREE.WebGLRenderer | null = null;
  private maxAnisotropy = 8;
  private compact = false;
  private quality: QualityPreset = 'high';
  private concurrency = 6;
  private started = false;
  private entered = false;
  private maxPriority = 1;
  private mobile = false;
  private uploadMs = 0;
  private consecutivePaintings = 0;

  get uploadTime(): number { return this.uploadMs; }

  // Read back the same decoded bitmap for CPU placement and the terrain shader.
  ready(path: string, flipY: boolean): Promise<ImageBitmap> {
    const entry = this.entries.get(`${path}|${flipY}`);
    if (!entry) return Promise.reject(new Error(`Unknown texture: ${path}`));
    // The CPU needs the cover mask before it can place any trees. Move it
    // ahead of optional surface downloads, even on the slowest GPU tier.
    if (entry.state === 'queued' || entry.state === 'decoded' || entry.state === 'loading') {
      entry.priority = -1;
      this.schedule();
    }
    return new Promise((resolve, reject) => {
      const finish = () => entry.state === 'done' ? resolve(entry.source.image as ImageBitmap) : reject(new Error(path));
      if (entry.state === 'done' || entry.state === 'failed') finish();
      else entry.onReady.push(finish);
    });
  }

  warmExterior(): void {
    if (this.maxPriority >= 1) return;
    this.maxPriority = 1;
    this.schedule();
  }

  warmInterior(): void {
    if (this.maxPriority > 1) return;
    this.maxPriority = 2;
    this.concurrency = 2;
    this.schedule();
  }

  enter(): void {
    if (this.entered) return;
    this.entered = true;
    this.maxPriority = Infinity;
    this.concurrency = this.mobile ? 2 : 4;
    this.schedule();
  }

  configure(renderer: THREE.WebGLRenderer, quality: QualityPreset, maxAnisotropy: number): void {
    this.renderer = renderer;
    this.maxPriority = 0;
    this.started = false;
    this.setQuality(quality, maxAnisotropy);
  }

  setQuality(quality: QualityPreset, maxAnisotropy: number): void {
    this.quality = quality;
    this.mobile = quality === 'mobile';
    this.compact = this.mobile || quality === 'standard';
    this.maxAnisotropy = Math.min(maxAnisotropy, this.renderer?.capabilities.getMaxAnisotropy() ?? 1);
    this.concurrency = this.entered ? (this.mobile ? 2 : 4) : (this.compact ? 4 : 6);
    if (!this.started) return;
    // Keep usable maps bound until the replacement has decoded. Never
    // re-download smaller variants when the frame controller steps down.
    for (const entry of this.entries.values()) this.queueUpgrade(entry);
    this.schedule();
  }

  private resolution({ path, priority }: Entry): number {
    if (path.startsWith('/')) return 0;
    if ((this.compact && path.endsWith('_arm')) || (this.mobile && mobileAssets.textures.includes(path))) return 512;
    const detailed = this.quality === 'ultra' || (this.quality === 'high' && (priority === 0 || path.endsWith('_albedo')));
    return detailed && MANIFEST[path]?.large ? 2048 : 1024;
  }

  private queueUpgrade(entry: Entry) {
    if (entry.state === 'done' && this.resolution(entry) > (entry.resolution ?? 0)) entry.state = 'queued';
  }

  /** `path` is relative to /tex/<size>/ and has no extension, or starts with "/" for a plain asset. */
  get(path: string, options: StreamOptions = {}): THREE.Texture {
    const flipY = options.flipY ?? true;
    const key = `${path}|${flipY}`;
    let entry = this.entries.get(key);
    if (!entry) {
      const [r, g, b, a = 255] = options.fill ?? MANIFEST[path]?.fill ?? (path.endsWith('_normal') ? NORMAL_FILL : [128, 128, 128]);
      const source = new THREE.Texture(new ImageData(new Uint8ClampedArray([r, g, b, a]), 1, 1) as unknown as HTMLImageElement);
      entry = { path, source, users: [], flipY, priority: options.priority ?? defaultPriority(path), state: 'queued', onReady: [] };
      this.entries.set(key, entry);
    }
    entry.priority = Math.min(entry.priority, options.priority ?? defaultPriority(path));
    if (this.started && entry.state === 'queued') this.schedule();
    const tex = new THREE.Texture();
    tex.source = entry.source.source;
    tex.name = path;
    tex.flipY = false; // orientation is baked in while decoding
    tex.wrapS = tex.wrapT = options.wrap === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(options.anisotropy ?? this.maxAnisotropy, this.maxAnisotropy);
    if (options.repeat) tex.repeat.set(...options.repeat);
    // Not `needsUpdate`: that bumps the shared source and re-uploads it for every user.
    tex.version = 1;
    const users = entry.users;
    users.push(tex);
    tex.addEventListener('dispose', () => {
      if (this.releasing) return;
      const i = users.indexOf(tex);
      if (i >= 0) users.splice(i, 1);
    });
    if (entry.users.length === 1) entry.source.source.needsUpdate = true;
    return tex;
  }

  private releasing = false;

  start(): void {
    this.started = true;
    this.schedule();
  }

  private schedule(): void {
    // Bound the decoded backlog on slow GPUs as well as simultaneous downloads.
    while (this.loading < this.concurrency && this.uploads.length < this.concurrency) {
      let next: Entry | null = null;
      for (const e of this.entries.values()) {
        if (e.priority > this.maxPriority || e.state !== 'queued') continue;
        if (e.resolution && this.resolution(e) <= e.resolution) {
          this.finish(e, 'done');
          continue;
        }
        if (!next || e.priority < next.priority) next = e;
      }
      if (!next) return;
      void this.fetchEntry(next);
    }
  }

  private async fetchEntry(entry: Entry): Promise<void> {
    entry.state = 'loading';
    const { signal } = this.controller;
    this.loading++;
    try {
      entry.requested = this.resolution(entry);
      const size = entry.requested === 512 ? '512' : entry.requested === 2048 ? '2k' : '1k';
      const url = entry.path.startsWith('/') ? entry.path : `/tex/${size}/${entry.path}.webp`;
      const bitmap = await decode(url, entry.flipY, signal);
      if (signal.aborted) return bitmap.close();
      entry.bitmap = bitmap;
      entry.state = 'decoded';
      this.uploads.push(entry);
    } catch (error) {
      if (signal.aborted) return;
      console.warn(`texture ${entry.path} failed`, error);
      this.finish(entry, entry.resolution ? 'done' : 'failed');
    } finally {
      if (!signal.aborted) {
        this.loading--;
        this.schedule();
      }
    }
  }

  private finish(entry: Entry, state: 'done' | 'failed'): void {
    entry.state = state;
    entry.onReady.forEach((cb) => cb());
    entry.onReady.length = 0;
  }

  /** One-off texture (paintings): resolves after its upload; the bitmap is freed. */
  async load(url: string, options: { srgb?: boolean; anisotropy?: number } = {}): Promise<THREE.Texture> {
    // Phones upload a plain <img>: ImageBitmaps that are closed right after the upload are not safe on every mobile GPU driver
    const { signal } = this.controller;
    const compact = this.compact;
    const job = compact ? decodeImage(url, signal) : decode(url, true, signal);
    const image = await within<HTMLImageElement | ImageBitmap>(30000, job, url).catch((error) => {
      void job.then((late) => { if ('close' in late) late.close(); }, () => {});
      throw error;
    });
    if (signal.aborted) {
      if ('close' in image) image.close();
      throw signal.reason;
    }
    const tex = new THREE.Texture(image as HTMLImageElement);
    tex.flipY = compact;
    tex.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(options.anisotropy ?? this.maxAnisotropy, this.maxAnisotropy);
    tex.needsUpdate = true;
    return new Promise((resolve, reject) => this.paintings.push({ tex, resolve, reject }));
  }

  /** Paintings are what people look at, so they are uploaded before anything else. */
  private paintings: Upload[] = [];
  private single: Upload[] = [];

  /** Queues GPU uploads for textures that arrived inside a GLB. */
  upload(tex: THREE.Texture): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => this.single.push({ tex, resolve, reject }));
  }

  /**
   * Groups textures by shared THREE.Source so every sibling texture (e.g. packed ORM maps
   * or differing anisotropy/wrap settings) initializes BEFORE its ImageBitmap is closed.
   */
  uploadAll(texturesList: THREE.Texture[]): Promise<void> {
    const groups = new Map<THREE.Source<unknown>, THREE.Texture[]>();
    for (const t of texturesList) {
      const src = t.source as { data?: unknown; dataReady?: boolean };
      if (!src || src.dataReady === false) continue;
      const d = src.data as Record<string, unknown> | null | undefined;
      if (d && typeof d === 'object' && !('close' in d) && !('src' in d) && !('getContext' in d) && !('data' in d)) {
        continue;
      }
      const list = groups.get(t.source);
      if (list) list.push(t);
      else groups.set(t.source, [t]);
    }
    const jobs: Array<Promise<THREE.Texture>> = [];
    for (const list of groups.values()) {
      jobs.push(new Promise((resolve, reject) => this.single.push({ tex: list[0], extras: list.slice(1), resolve, reject })));
    }
    return Promise.all(jobs).then(() => {});
  }

  /** Call once per frame. Uploads for a few milliseconds, always at least one texture. */
  pump(milliseconds = 3): void {
    if (!this.uploads.length && !this.single.length && !this.paintings.length) return;
    const start = performance.now();
    try {
      this.pumpUntil(start + milliseconds);
    } finally {
      this.uploadMs += performance.now() - start;
    }
  }

  private pumpUntil(end: number): void {
    do {
      // A continuous stream of paintings must not starve scene surfaces.
      if (this.uploads.length && (this.consecutivePaintings >= 3 || this.uploads.some(e => e.priority < 0))) {
        this.uploadNext();
        if (this.entered) return;
        continue;
      }
      const painting = this.paintings.shift();
      if (painting) this.consecutivePaintings++;
      const next = painting ?? (this.uploads.length === 0 ? this.single.shift() : undefined);
      if (next) {
        this.renderer?.initTexture(next.tex);
        if (next.extras) {
          for (const extra of next.extras) this.renderer?.initTexture(extra);
        }
        if (next.tex.image instanceof ImageBitmap) {
          // The pixels live on the GPU now; keep only the size
          const { width, height } = next.tex.image;
          next.tex.image.close();
          const src = next.tex.source as { data: unknown; dataReady?: boolean };
          src.data = { width, height };
          src.dataReady = false;
        } else if (painting) {
          // Out of memory leaves an unusable black texture; keep the placeholder instead. Asking makes the
          // page wait for the graphics process, so only the few large pictures are asked about
          const gl = (next.tex.image as HTMLImageElement).width > 800 ? this.renderer?.getContext() : undefined;
          if (gl && gl.getError() === gl.OUT_OF_MEMORY) {
            next.tex.dispose();
            next.reject(new Error('out of texture memory'));
            return;
          }
          const { width, height } = next.tex.image as HTMLImageElement;
          const src = next.tex.source as { data: unknown; dataReady?: boolean };
          src.data = { width, height };
          src.dataReady = false;
        }
        next.resolve(next.tex);
        if (this.entered && this.compact) return;
      } else if (this.uploads.length > 0) {
        this.uploadNext();
        // A driver may defer the expensive part of mip generation past initTexture.
        if (this.entered) return;
      } else return;
    } while (performance.now() < end);
  }

  private uploadNext(): void {
    this.consecutivePaintings = 0;
    {
      this.uploads.sort((a, b) => a.priority - b.priority);
      const entry = this.uploads.shift()!;
      // The 1×1 storage is immutable, so release it before switching size.
      this.releasing = true;
      entry.users.forEach((t) => t.dispose());
      this.releasing = false;
      const source = entry.source.source;
      if (entry.resolution) (source.data as ImageBitmap).close();
      entry.resolution = entry.requested;
      source.data = entry.bitmap;
      source.needsUpdate = true;
      const uploaded = new Set<string>();
      for (const t of entry.users) {
        const key = `${t.wrapS}|${t.colorSpace}|${t.anisotropy}`;
        if (uploaded.has(key)) continue;
        uploaded.add(key);
        this.renderer?.initTexture(t);
      }
      entry.bitmap = undefined;
      this.finish(entry, 'done');
      this.queueUpgrade(entry);
      this.schedule();
    }
  }

  /** Share of the textures up to `priority` that are on the GPU. */
  progress(priority = 0): number {
    let total = 0;
    let done = 0;
    for (const e of this.entries.values()) {
      if (e.priority > priority) continue;
      total++;
      if (e.state === 'done' || e.state === 'failed') done++;
      else if (e.state === 'decoded') done += 0.8;
      else if (e.state === 'loading') done += 0.2;
    }
    return total ? done / total : 1;
  }

  reset(): void {
    const previous = this.controller;
    previous.abort();
    this.controller = new AbortController();
    this.renderer = null;
    this.loading = 0;
    for (const entry of this.entries.values()) {
      entry.bitmap?.close();
      if (entry.resolution !== undefined) (entry.source.image as ImageBitmap).close();
      for (const user of [...entry.users]) user.dispose();
      this.finish(entry, 'failed');
    }
    for (const pending of [...this.single, ...this.paintings]) {
      (pending.tex.image as ImageBitmap | null)?.close?.();
      pending.tex.dispose();
      pending.extras?.forEach((tex) => tex.dispose());
      pending.reject(previous.signal.reason);
    }
    this.uploadMs = 0;
    this.consecutivePaintings = 0;
    this.entered = false;
    this.maxPriority = 1;
    this.entries.clear();
    this.uploads.length = 0;
    this.single.length = 0;
    this.paintings.length = 0;
    this.started = false;
  }
}

export const textures = new TextureStream();
