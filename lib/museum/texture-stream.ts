import * as THREE from 'three';
import { assetUrl } from '../assets.ts';
import manifest from './texture-manifest.json';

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
  state: 'queued' | 'loading' | 'decoded' | 'done' | 'failed';
  onReady: Array<() => void>;
}

const NORMAL_FILL: [number, number, number] = [128, 128, 255];
const MANIFEST = manifest as unknown as Record<string, { fill: [number, number, number]; large: boolean }>;
// Surfaces around the entrance block the loading bar; everything else follows.
const PRIORITY: Array<[RegExp, number]> = [
  [/^(travertine|valser_slab|micro|brushed)_/, 0],
  [/^(plaster|parquet|basalt_tile|basalt_wall|valser_mono|concrete)_/, 1],
];
const defaultPriority = (path: string) => PRIORITY.find(([re]) => re.test(path))?.[1] ?? 2;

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

const decode = async (url: string, flipY: boolean): Promise<ImageBitmap> => {
  const res = await fetch(assetUrl(url));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return createImageBitmap(await res.blob(), {
    imageOrientation: flipY ? 'flipY' : 'none',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
};

let decodeHangs = false;
const decodeImage = async (url: string): Promise<HTMLImageElement> => {
  const img = new Image();
  img.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`image ${url} failed`));
    img.src = assetUrl(url);
  });
  // Only a hint, onload already guarantees the pixels. Safari can leave it pending forever.
  if (img.decode && !decodeHangs) await within(1200, img.decode(), 'decode').catch((e: Error) => { decodeHangs = / timed out$/.test(e.message); });
  return img;
};

interface Upload { tex: THREE.Texture; extras?: THREE.Texture[]; resolve: (t: THREE.Texture) => void; reject?: (error: Error) => void }

/**
 * Streams every image texture. Materials get a usable 1×1 texture at once, so
 * their shaders never change; images decode off the main thread and at most one
 * is uploaded per frame, which keeps walking smooth while details arrive.
 */
export class TextureStream {
  private entries = new Map<string, Entry>();
  private uploads: Entry[] = [];
  private loading = 0;
  private renderer: THREE.WebGLRenderer | null = null;
  private maxAnisotropy = 8;
  private compact = false;
  private folder = '2k';
  private concurrency = 6;
  private started = false;

  configure(renderer: THREE.WebGLRenderer, compact: boolean, maxAnisotropy: number): void {
    this.renderer = renderer;
    this.compact = compact;
    this.folder = compact ? '1k' : '2k';
    this.maxAnisotropy = Math.min(maxAnisotropy, renderer.capabilities.getMaxAnisotropy());
    this.concurrency = compact ? 4 : 8;
    this.started = false;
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
      if (this.started) this.schedule();
    }
    entry.priority = Math.min(entry.priority, options.priority ?? defaultPriority(path));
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
    while (this.loading < this.concurrency) {
      let next: Entry | null = null;
      for (const e of this.entries.values()) {
        if (e.state === 'queued' && (!next || e.priority < next.priority)) next = e;
      }
      if (!next) return;
      void this.fetchEntry(next);
    }
  }

  private async fetchEntry(entry: Entry): Promise<void> {
    entry.state = 'loading';
    this.loading++;
    try {
      const url = entry.path.startsWith('/') ? entry.path : `/tex/${this.compact && entry.path.endsWith('_arm') ? '512' : MANIFEST[entry.path]?.large ? this.folder : '1k'}/${entry.path}.webp`;
      entry.bitmap = await decode(url, entry.flipY);
      entry.state = 'decoded';
      this.uploads.push(entry);
    } catch (error) {
      console.warn(`texture ${entry.path} failed`, error);
      this.finish(entry, 'failed');
    } finally {
      this.loading--;
      this.schedule();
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
    const tex = new THREE.Texture(await within(30000, this.compact ? decodeImage(url) : decode(url, true) as unknown as Promise<HTMLImageElement>, url));
    tex.flipY = this.compact;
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
    return new Promise((resolve) => this.single.push({ tex, resolve }));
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
      jobs.push(new Promise((resolve) => this.single.push({ tex: list[0], extras: list.slice(1), resolve })));
    }
    return Promise.all(jobs).then(() => {});
  }

  /** Call once per frame. Uploads for a few milliseconds, always at least one texture. */
  pump(milliseconds = 3): void {
    const end = performance.now() + milliseconds;
    do {
      const next = this.paintings.shift() ?? (this.uploads.length === 0 ? this.single.shift() : undefined);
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
        } else if (next.reject && this.compact) {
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
      } else if (this.uploads.length > 0) this.uploadNext();
      else return;
    } while (performance.now() < end);
  }

  private uploadNext(): void {
    {
      this.uploads.sort((a, b) => a.priority - b.priority);
      const entry = this.uploads.shift()!;
      // The 1×1 storage is immutable, so release it before switching size.
      this.releasing = true;
      entry.users.forEach((t) => t.dispose());
      this.releasing = false;
      const source = entry.source.source;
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
    this.entries.clear();
    this.uploads.length = 0;
    this.single.length = 0;
    this.paintings.length = 0;
    this.started = false;
  }
}

export const textures = new TextureStream();
