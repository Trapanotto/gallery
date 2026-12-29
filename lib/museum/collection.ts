import type { ArtItem } from './art-manifest.ts';
import { CATEGORY_MAP } from './architecture-spec.ts';
import { TRAILS } from './trails.ts';

export type Language = 'de' | 'en';
export const defaultFilters = { query: '', wing: 'all', floor: '', room: '', tour: '', saved: false };
export type Filters = typeof defaultFilters;

export function description(art: ArtItem, lang: Language) {
  return (lang === 'de' ? art.descriptionDe : art.description) || art.description || art.title;
}

export function filterWorks(works: ArtItem[], filters: Filters, favorites: Set<string>) {
  const terms = filters.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const trail = TRAILS.find(t => t.id === filters.tour);
  const order = trail?.stops.map(stop => stop.art);
  const results = works.filter(art => {
    const room = CATEGORY_MAP.get(art.category);
    if (!room || (filters.wing !== 'all' && room.wing !== filters.wing)
      || (filters.floor && String(room.floor) !== filters.floor)
      || (filters.room && String(room.id) !== filters.room)
      || (filters.saved && !favorites.has(art.id))
      || (order && !order.includes(art.id))) return false;
    if (!terms.length) return true;
    const text = [art.title, room.name, art.description, art.descriptionDe].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });
  return order ? results.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : results;
}

// Only share the work and language. Cabinet invitations and diagnostics stay private.
export function workLink(base: string, id: string, lang: Language, mode: '2d' | '3d' = '2d') {
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  if (mode === '2d') url.searchParams.set('mode', mode);
  url.searchParams.set('work', id);
  url.searchParams.set('lang', lang);
  return url.href;
}
