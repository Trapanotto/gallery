import { useEffect, useState } from 'react';
import { assetUrl } from '@/lib/assets';
import { loadArtManifest, type ArtItem } from '@/lib/museum/art-manifest';
import { CATEGORY_MAP } from '@/lib/museum/architecture-spec';
import { workLink } from '@/lib/museum/collection';
import { CollectionFilters, useCollection, WorkInfo } from './collection';
import { MuseumDialog } from './museum-dialog';

export function galleryHref(mode: '2d' | '3d') {
  const url = new URL(window.location.href);
  if (mode === '2d') url.searchParams.set('mode', '2d');
  else url.searchParams.delete('mode');
  return url.href;
}

function CollectionView({ works, model }: { works: ArtItem[]; model: ReturnType<typeof useCollection> }) {
  const { results, language, en } = model;
  const [id, setId] = useState(() => new URLSearchParams(location.search).get('work'));
  const selected = works.find(a => a.id === id);
  // Deep links open above the collection. Delay its 200 cards until dismissal,
  // but keep an already visible grid mounted to preserve scroll and focus.
  const [gridReady, setGridReady] = useState(!selected);
  const index = results.findIndex(a => a.id === id);
  function select(next: string | null) {
    const url = new URL(location.href);
    if (next) url.searchParams.set('work', next);
    else url.searchParams.delete('work');
    history.replaceState(history.state, '', url);
    if (next === null) setGridReady(true);
    setId(next);
  }
  function step(delta: number) {
    if (!results.length) return;
    select(results[index < 0 ? 0 : (index + delta + results.length) % results.length].id);
  }
  return <section aria-label={en ? 'Collection' : 'Sammlung'} lang={language}>
    <CollectionFilters model={model} />
    {id && !selected && <p role="alert">{en ? 'Work not found.' : 'Werk nicht gefunden.'}</p>}
    <div className="kh-collection">
      {gridReady && results.map(work => <article key={work.id}>
        <button onClick={() => select(work.id)}>
          <img src={assetUrl(work.thumb ?? work.src)} loading="lazy" alt="" />
          <strong>{model.favorites.has(work.id) ? '♥ ' : ''}{work.title}</strong>
        </button>
        <a href={assetUrl(work.src)} target="_blank" rel="noopener noreferrer"
          aria-label={(en ? 'Full image' : 'Grossansicht') + ' · ' + work.title}>
          {en ? 'Full image' : 'Grossansicht'} ↗
        </a>
      </article>)}
    </div>
    {selected && <MuseumDialog label={en ? 'Work details' : 'Werkansicht'} className="kh-lightbox"
      onDismiss={() => select(null)} onStep={step}>
      <button className="kh-lb-close" onClick={() => select(null)} aria-label={en ? 'Close' : 'Schliessen'}>✕</button>
      {(results.length > 1 || (index < 0 && results.length === 1)) && <>
        <button className="kh-lb-nav prev" aria-label={en ? 'Previous work' : 'Vorheriges Werk'} onClick={() => step(-1)}>←</button>
        <button className="kh-lb-nav next" aria-label={en ? 'Next work' : 'Nächstes Werk'} onClick={() => step(1)}>→</button>
      </>}
      <a className="kh-lb-stage" href={assetUrl(selected.src)} target="_blank" rel="noopener noreferrer">
        <img src={assetUrl(selected.src)} alt={selected.title} fetchPriority="high" />
      </a>
      <div className="kh-lb-caption" aria-live="polite">
        <span className="kh-lb-meta">{CATEGORY_MAP.get(selected.category)?.name}{index >= 0 && ` · ${index + 1} / ${results.length}`}</span>
        <h2>{selected.title}</h2>
        <WorkInfo art={selected} model={model}>
          <a href={workLink(location.href, selected.id, language, '3d')}>{en ? 'Visit in 3D' : 'In 3D besuchen'}</a>
        </WorkInfo>
      </div>
    </MuseumDialog>}
  </section>;
}

export function StartupFallback({ message }: { message?: string }) {
  const [collection, setCollection] = useState<ArtItem[] | 'loading' | 'failed' | null>(null);
  const model = useCollection(Array.isArray(collection) ? collection : []);
  const { en } = model;
  async function openCollection() {
    setCollection('loading');
    try {
      const works = await loadArtManifest();
      setCollection(works.length ? works : 'failed');
    } catch {
      setCollection('failed');
    }
  }

  useEffect(() => {
    document.getElementById('boot')?.remove();
    document.getElementById('root')!.inert = false;
    if (!message) void openCollection();
  }, [message]);

  return (
    <main className="kh-fallback" lang={model.language}>
      <h1 className="kh-title">Kunsthalle Trapanotto</h1>
      {message ? <>
        <p className="kh-lead" role="alert">{message}</p>
        <button className="kh-enter-btn" onClick={() => window.location.reload()}>Erneut versuchen</button>
      </> : <a className="kh-enter-btn" href={galleryHref('3d')}>{en ? 'Enter the 3D gallery' : 'Zur 3D-Kunsthalle'}</a>}
      {message && collection === null && (
        <button className="kh-enter-btn" onClick={openCollection}>Sammlung in 2D öffnen</button>
      )}
      {collection === 'loading' && <p role="status">{en ? 'Loading collection …' : 'Sammlung wird geladen …'}</p>}
      {collection === 'failed' && <p role="alert">Die Sammlung ist momentan nicht erreichbar. <button className="kh-collection-link" onClick={openCollection}>Nochmals laden</button></p>}
      {Array.isArray(collection) && <CollectionView works={collection} model={model} />}
    </main>
  );
}
