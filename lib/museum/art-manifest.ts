import { assetUrl } from '../assets.ts';

export interface ArtItem {
  id: string;
  category: number;
  title: string;
  src: string;
  thumb?: string;
  description?: string;
  descriptionDe?: string;
}

let manifestPromise: Promise<ArtItem[]> | null = null;
/** Call early so the list downloads while the building is constructed. */
export function loadArtManifest(): Promise<ArtItem[]> {
  manifestPromise ??= fetch(assetUrl('/art/manifest.json')).then((r) => r.json() as Promise<ArtItem[]>).then((list) => {
    // A few files carry names of their own; everywhere else a work is known by the place where it hangs
    const count = new Map<number, number>();
    return list.map((art) => { const i = count.get(art.category) ?? 0; count.set(art.category, i + 1); return { ...art, id: `${art.category}-${i}` }; });
  }).catch((error) => {
    // Allow the 2D collection to retry after a failed scene preload.
    manifestPromise = null;
    throw error;
  });
  return manifestPromise;
}
