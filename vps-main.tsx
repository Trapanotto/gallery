import { createRoot } from 'react-dom/client';
import { StartupFallback } from './components/startup-fallback';

// The inline mobile preview stays interactive while the app and its styles load.
async function start() {
  const collection = new URLSearchParams(location.search).get('mode') === '2d';
  const [scene] = await Promise.all([
    collection ? null : import('./app/page').catch(() => null),
    import('./app/globals.css'),
  ]);
  const Museum = scene?.default;
  createRoot(document.getElementById('root')!).render(
    Museum ? <Museum /> : <StartupFallback message={collection ? undefined : 'Die 3D-Ansicht konnte nicht geladen werden.'} />,
  );
}

void start().catch(() => {
  // Keep the collection link usable even when a stylesheet deployment failed.
  const status = document.querySelector('#boot span');
  if (status) {
    status.removeAttribute('data-prefix');
    status.textContent = 'Laden fehlgeschlagen. Bitte Seite neu laden.';
  }
});
