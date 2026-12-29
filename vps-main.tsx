import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { StartupFallback } from './components/startup-fallback';
import './app/globals.css';

// Keep the direct collection usable even when the 3D bundle cannot load.
const Museum = lazy(() => import('./app/page').catch(() => ({
  default: () => <StartupFallback message="Die 3D-Ansicht konnte nicht geladen werden." />,
})));
const collection = new URLSearchParams(location.search).get('mode') === '2d';
createRoot(document.getElementById('root')!).render(
  collection ? <StartupFallback /> : <Suspense fallback={null}><Museum /></Suspense>,
);
