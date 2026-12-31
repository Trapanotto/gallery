import { useLayoutEffect } from 'react';
import type { useCollection } from '@/components/collection';

// Keep the original DOM and focus while the runtime streams in. Only replace
// the progress indicator after the renderer has drawn its first real frame.
export function useEntrance(
  ready: boolean, entered: boolean, progress: number, enter: () => void,
  { language, switchLanguage }: ReturnType<typeof useCollection>,
) {
  useLayoutEffect(() => {
    const boot = document.getElementById('boot');
    if (!boot) return;
    if (entered) {
      document.getElementById('app')!.inert = false;
      boot.remove();
      return;
    }
    const syncLanguage = () => {
      if (document.documentElement.lang.slice(0, 2) !== language) switchLanguage();
    };
    syncLanguage();
    window.addEventListener('gallery-language', syncLanguage);
    const gate = document.getElementById('gate')!;
    if (ready) {
      let button = gate.querySelector('button');
      if (!button) {
        button = document.createElement('button');
        button.className = 'entry kh-enter-btn';
        gate.replaceChildren(button);
      }
      button.textContent = language === 'en' ? 'Enter gallery' : 'Kunsthalle betreten';
      const arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '→';
      button.append(arrow);
      button.onclick = enter;
    } else {
      gate.querySelector('b')!.textContent = progress + ' %';
      gate.querySelector('i')!.style.transform = 'scaleX(' + progress / 100 + ')';
      gate.querySelector('[role="progressbar"]')!.setAttribute('aria-valuenow', String(progress));
    }
    return () => window.removeEventListener('gallery-language', syncLanguage);
  }, [ready, entered, progress, enter, language, switchLanguage]);
}
