import { lang } from './text.ts';
import { ROOMS } from './rooms.ts';

export interface Info { id: string; room: number; title: string; de: string; en: string }
export const works: Info[] = [];
export const BASE = import.meta.env.BASE_URL;
let job: Promise<void> | null = null;
export function loadWorks(): Promise<void> {
  return job ??= fetch(`${BASE}works.json`).then(r => { if (!r.ok) throw new Error('works'); return r.json() as Promise<[string, string, string][]>; })
    .then(l => { l.forEach(([title, de, en], i) => works.push({ id: `${Math.floor(i / 10)}-${i % 10}`, room: Math.floor(i / 10), title, de, en })); })
    .catch(e => { job = null; throw e; });
}
export const note = (w: Info) => (lang === 'de' ? w.de : w.en);
export function search(q: string): Info[] {
  const terms = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return works.filter(w => { const s = `${w.title} ${w.de} ${w.en} ${ROOMS[w.room]!.name}`.toLowerCase(); return terms.every(x => s.includes(x)); });
}
