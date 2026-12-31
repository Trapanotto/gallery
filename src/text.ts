import { store } from './store.ts';

export type Lang = 'de' | 'en';
const T = {
  de: { menu: 'Sammlung öffnen', close: 'Schliessen', search: 'Suchen', none: 'Nichts gefunden.', sound: 'Ton', on: 'ein', off: 'aus', quality: 'Grafik', auto: 'automatisch', q0: 'einfach', q1: 'mittel', q2: 'hoch', other: 'English', hall: 'Lichthof', terrace: 'Seeterrasse',
    touch: 'Links gehen, rechts umsehen, Bild antippen', mouse: 'Ziehen zum Umsehen, klicken oder WASD zum Gehen', prev: 'Zurück', next: 'Weiter', full: 'Originalgrösse', lost: 'Die Grafik wurde unterbrochen. Die Kunsthalle lädt neu.', error: 'Bild konnte nicht geladen werden.', helvetia: 'Helvetia, Westflügel', oneiric: 'Oneiric, Ostflügel', house: 'Haus' },
  en: { menu: 'Open collection', close: 'Close', search: 'Search', none: 'Nothing found.', sound: 'Sound', on: 'on', off: 'off', quality: 'Graphics', auto: 'automatic', q0: 'simple', q1: 'medium', q2: 'high', other: 'Deutsch', hall: 'Atrium', terrace: 'Lake terrace',
    touch: 'Walk on the left, look on the right, tap a painting', mouse: 'Drag to look, click or WASD to walk', prev: 'Previous', next: 'Next', full: 'Full size', lost: 'Graphics were interrupted. Reloading the gallery.', error: 'The picture could not be loaded.', helvetia: 'Helvetia, west wing', oneiric: 'Oneiric, east wing', house: 'Building' },
};
const wanted = new URLSearchParams(location.search).get('lang') ?? store.get('lang');
export let lang: Lang = wanted === 'en' || wanted === 'de' ? wanted : navigator.language.startsWith('de') || !navigator.language ? 'de' : 'en';
export const t = (k: keyof (typeof T)['de']) => T[lang][k];
export function setLang(l: Lang) { lang = l; store.set('lang', l); document.documentElement.lang = l === 'de' ? 'de-CH' : 'en'; }
document.documentElement.lang = lang === 'de' ? 'de-CH' : 'en';
