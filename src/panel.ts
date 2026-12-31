// The only menu: search, twenty rooms, a line of settings. Doubles as the collection without 3D.
import { ROOMS } from './rooms.ts';
import { lang, setLang, t } from './text.ts';
import { BASE, note, search, works, type Info } from './works.ts';
import { ATRIUM, TERRACE } from './world.ts';

export interface Actions { room(cell: number): void; work(index: number): void; sound(): boolean; soundOn(): boolean; quality(): string; nextQuality(): void; language(): void }
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

export class Panel {
  root = $('#panel'); button = $<HTMLButtonElement>('#menu'); open = false; flat = false; private act: Actions; private query = ''; private eyes: IntersectionObserver;
  constructor(act: Actions) {
    this.act = act;
    this.eyes = new IntersectionObserver(l => { for (const e of l) if (e.isIntersecting) { this.eyes.unobserve(e.target); (e.target as HTMLElement).querySelectorAll<HTMLElement>('button').forEach(b => { b.style.backgroundImage = `url(${BASE}art/s/${b.dataset.room}.webp)`; }); } }, { root: null, rootMargin: '300px' });
    this.button.onclick = () => this.toggle();
    this.button.setAttribute('aria-label', t('menu'));
  }
  toggle(on = !this.open) {
    if (this.flat || on === this.open) return;
    this.open = on;
    if (on) this.render();
    this.root.classList.toggle('open', on); this.root.inert = !on; document.documentElement.classList.toggle('menu', on);
    this.button.setAttribute('aria-expanded', String(on)); this.button.setAttribute('aria-label', t(on ? 'close' : 'menu'));
    if (on && matchMedia('(pointer:fine)').matches) this.root.querySelector('input')?.focus({ preventScroll: true });
    if (!on) (this.root.contains(document.activeElement) ? this.button : null)?.focus();
  }
  /** Full-page collection when there is no 3D. */
  showFlat() { this.flat = true; this.open = true; this.root.inert = false; document.documentElement.classList.add('flat'); this.render(); this.root.tabIndex = -1; this.root.focus({ preventScroll: true }); }
  render() {
    const r = this.root; r.textContent = '';
    const box = el('input'); box.type = 'search'; box.placeholder = t('search'); box.setAttribute('aria-label', t('search')); box.value = this.query; box.autocomplete = 'off'; box.enterKeyHint = 'search';
    const list = el('div'); box.oninput = () => { this.query = box.value; this.list(list); };
    r.append(box, list); this.list(list);
    const f = el('footer'), line = (text: () => string, run: () => void) => { const b = el('button', '', text()); b.type = 'button'; b.onclick = () => { run(); b.textContent = text(); }; f.append(b); };
    if (!this.flat) {
      line(() => `${t('sound')} ${t(this.act.soundOn() ? 'on' : 'off')}`, () => this.act.sound());
      line(() => `${t('quality')} ${this.act.quality()}`, () => this.act.nextQuality());
    }
    line(() => t('other'), () => { setLang(lang === 'de' ? 'en' : 'de'); this.act.language(); this.render();
      this.button.setAttribute('aria-label', t(this.flat ? 'menu' : 'close')); r.querySelector<HTMLElement>('footer button:last-child')!.focus({ preventScroll: true }); });
    r.append(f);
  }
  private strip(items: Info[]) {
    const s = el('div', 'strip');
    for (const w of items) {
      const b = el('button'), i = +w.id.split('-')[1]!; b.type = 'button'; b.title = w.title; b.setAttribute('aria-label', w.title); b.dataset.room = String(w.room);
      b.style.backgroundPosition = `${(i % 5) * 25}% ${Math.floor(i / 5) * 100}%`;
      b.onclick = () => this.act.work(works.indexOf(w)); s.append(b);
    }
    this.eyes.observe(s);
    return s;
  }
  private list(at: HTMLElement) {
    at.textContent = '';
    if (this.query.trim()) { const hits = search(this.query); at.append(hits.length ? el('h2', '', String(hits.length)) : el('p', 'none', t('none'))); if (hits.length) at.append(this.strip(hits)); return; }
    const room = (name: string, cell: number) => { const b = el('button', 'room', name); b.type = 'button'; b.onclick = () => this.act.room(cell); return b; };
    if (!this.flat) at.append(el('h2', '', t('house')), room(t('hall'), ATRIUM), room(t('terrace'), TERRACE));
    for (const wing of ['helvetia', 'oneiric'] as const) {
      at.append(el('h2', '', t(wing)));
      ROOMS.forEach((r, i) => { if (r.wing !== wing) return; const h = this.flat ? el('p', 'room', r.name) : room(r.name, i); h.title = lang === 'de' ? r.de : r.en; at.append(h, this.strip(works.filter(w => w.room === i))); });
    }
  }
}

/** Large view without 3D. */
export function lightbox(index: number) {
  const d = $<HTMLDialogElement>('#work'), w = works[index]; if (!w) return;
  const held = Math.max(0, [...d.querySelectorAll('button')].findIndex(b => b === document.activeElement)), fresh = !d.open;
  d.textContent = '';
  const img = el('img'), nav = el('div'); img.alt = `${w.title}. ${note(w)}`; img.src = `${BASE}art/l/${w.id}.webp`; img.style.background = `url(${BASE}art/m/${w.id}.webp) center/cover`;
  const p = el('p', '', note(w)); img.onerror = () => { p.textContent = t('error'); };
  const go = (label: string, run: () => void) => { const b = el('button', '', label); b.type = 'button'; b.onclick = run; nav.append(b); };
  go(t('prev'), () => lightbox((index + works.length - 1) % works.length)); go(t('close'), () => d.close()); go(t('next'), () => lightbox((index + 1) % works.length));
  d.setAttribute('aria-label', w.title); d.append(img, el('h2', '', w.title), p, nav);
  d.onkeydown = e => { if (e.key === 'ArrowRight') lightbox((index + 1) % works.length); if (e.key === 'ArrowLeft') lightbox((index + works.length - 1) % works.length); };
  d.onclick = e => { if (e.target === d) d.close(); };
  if (fresh) d.showModal();
  (nav.children[fresh ? 1 : held] as HTMLElement).focus({ preventScroll: true });
}
