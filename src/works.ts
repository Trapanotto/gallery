import { lang } from './text.ts';
import { ROOMS } from './rooms.ts';

export interface Info { id: string; room: number; title: string; de: string; en: string }
export const works: Info[] = [];
export const BASE = import.meta.env.BASE_URL;
/** Keeps trying until the list is there. */
export async function loadWorks() {
  for (let n = 0; !works.length; n++) try {
    const r = await fetch(`${BASE}works.json`); if (!r.ok) throw new Error('works');
    (await r.json() as [string, string, string][]).forEach(([title, de, en], i) => works.push({ id: `${Math.floor(i / 10)}-${i % 10}`, room: Math.floor(i / 10), title, de, en }));
  } catch { await new Promise(r => setTimeout(r, Math.min(8000, 500 * 2 ** n))); }
}
export const note = (w: Info) => (lang === 'de' ? w.de : w.en);
export function search(q: string): Info[] {
  const terms = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return works.filter(w => { const s = `${w.title} ${w.de} ${w.en} ${ROOMS[w.room]!.name}`.toLowerCase(); return terms.every(x => s.includes(x)); });
}
