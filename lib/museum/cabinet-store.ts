import { PLACES } from './cabinet-spec.ts';

/** One's own cabinet: which work hangs in which place, the colour of the walls, a title. */
export interface CabinetState { works: Array<string | null>; colour: number; title: string }
export interface WallColour { name: string; hex: string }

export const WALL_COLOURS: WallColour[] = [
  { name: 'Tannengrün', hex: '#4b5a4f' }, { name: 'Nachtblau', hex: '#3d4857' },
  { name: 'Englischrot', hex: '#75483c' }, { name: 'Leinen', hex: '#bdb3a0' },
];
const KEY = 'kh-cabinet', ID = /^\d{1,2}-\d{1,2}$/;
export const emptyCabinet = (): CabinetState => ({ works: PLACES.map(() => null), colour: 0, title: '' });

/** Whatever comes from storage or from a link is only taken over if it makes sense. */
function tidy(raw: { works?: unknown; colour?: unknown; title?: unknown }): CabinetState {
  const list = Array.isArray(raw.works) ? raw.works : [], seen = new Set<string>();
  const works = PLACES.map((_, i) => {
    const id: unknown = list[i];
    if (typeof id !== 'string' || !ID.test(id) || seen.has(id)) return null;
    seen.add(id);
    return id;
  });
  const colour = Number(raw.colour);
  return {
    works,
    colour: Number.isInteger(colour) && colour >= 0 && colour < WALL_COLOURS.length ? colour : 0,
    title: typeof raw.title === 'string' ? raw.title.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 40) : '',
  };
}

/** Stays on this device: the museum has no server to send it to. */
export function readCabinet(): CabinetState {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return tidy(raw && typeof raw === 'object' ? raw : {});
  } catch {
    return emptyCabinet();
  }
}
export function saveCabinet(state: CabinetState): CabinetState {
  const clean = tidy(state);
  try {
    localStorage.setItem(KEY, JSON.stringify(clean));
  } catch {
    // Private windows may refuse to store; the hang then lasts as long as the visit
  }
  return clean;
}

/** Hangs a work in the first free place, or takes it down again. */
export function toggleWork(state: CabinetState, id: string): { state: CabinetState; done: 'hung' | 'taken' | 'full' } {
  const works = [...state.works], at = works.indexOf(id);
  if (at >= 0) works[at] = null;
  else {
    const free = works.indexOf(null);
    if (free < 0) return { state, done: 'full' };
    works[free] = id;
  }
  return { state: { ...state, works }, done: at >= 0 ? 'taken' : 'hung' };
}

/** The whole hang fits into the link, so nothing has to be stored anywhere else. */
export function cabinetLink(state: CabinetState, page: string): string {
  const url = new URL(page);
  url.search = '';
  url.hash = '';
  url.searchParams.set('kabinett', state.works.map((w) => w ?? '').join('.'));
  if (state.colour) url.searchParams.set('wand', String(state.colour));
  if (state.title) url.searchParams.set('titel', state.title);
  return url.toString();
}
export function cabinetFromLink(search: string): CabinetState | null {
  const q = new URLSearchParams(search), list = q.get('kabinett');
  if (!list) return null;
  const state = tidy({ works: list.split('.'), colour: q.get('wand') ?? 0, title: q.get('titel') ?? '' });
  return state.works.some(Boolean) ? state : null;
}
