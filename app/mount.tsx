import { createRoot } from 'react-dom/client';
import type { ComponentType } from 'react';
import { StartupFallback } from '@/components/startup-fallback';
import './globals.css';

export function mountGallery(Museum: ComponentType | undefined, collection: boolean) {
  createRoot(document.getElementById('app')!).render(
    Museum ? <Museum /> : <StartupFallback message={collection ? undefined : 'Die 3D-Ansicht konnte nicht geladen werden.'} />,
  );
}
