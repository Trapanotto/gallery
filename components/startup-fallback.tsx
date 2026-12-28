import { useState } from 'react';
import { assetUrl } from '@/lib/assets';
import { loadArtManifest, type ArtItem } from '@/lib/museum/artworks';

export function StartupFallback({ message }: { message: string }) {
  const [collection, setCollection] = useState<ArtItem[] | 'loading' | 'failed' | null>(null);

  async function openCollection() {
    setCollection('loading');
    try {
      const works = await loadArtManifest();
      setCollection(works.length ? works : 'failed');
    } catch {
      setCollection('failed');
    }
  }

  return (
    <main className="kh-fallback">
      <h1 className="kh-title">Kunsthalle Trapanotto</h1>
      <p className="kh-lead" role="alert">{message}</p>
      <button className="kh-enter-btn" onClick={() => window.location.reload()}>Erneut versuchen</button>
      {collection === null && (
        <button className="kh-enter-btn" onClick={openCollection}>Sammlung in 2D öffnen</button>
      )}
      {collection === 'loading' && <p role="status">Sammlung wird geladen …</p>}
      {collection === 'failed' && <p role="alert">Die Sammlung ist momentan nicht erreichbar.</p>}
      {Array.isArray(collection) && (
        <section aria-label="Sammlung">
          <h2 role="status">{collection.length} Werke · Bild für die Grossansicht auswählen</h2>
          <div className="kh-collection">
            {collection.map((work) => (
              <a key={work.id} href={assetUrl(work.src)} target="_blank" rel="noopener noreferrer">
                <img src={assetUrl(work.thumb ?? work.src)} loading="lazy" alt="" />
                {work.title}
              </a>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
