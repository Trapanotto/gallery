import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CATEGORIES } from '@/lib/museum/architecture-spec';
import type { ArtItem } from '@/lib/museum/art-manifest';
import { defaultFilters, description, filterWorks, workLink, type Filters, type Language } from '@/lib/museum/collection';
import { TRAILS } from '@/lib/museum/trails';

const tourNames: Record<string, string> = {
  zeit: 'The lost hour', wasser: 'The sea indoors', reise: 'Without a timetable', tiere: 'Quiet animals', mond: 'Moonstruck',
};

const tourIntros: Record<string, string> = {
  zeit: 'Six clocks, each keeping its own time.',
  wasser: 'Follow the water into places where it should never be.',
  reise: 'Six journeys for which no ticket is sold.',
  tiere: 'Silent creatures carrying unusual burdens.',
  mond: 'One moon, six different jobs.',
};

function readFavorites() {
  try {
    const ids = JSON.parse(localStorage.getItem('kh-favorites') ?? '[]');
    if (Array.isArray(ids)) return new Set<string>(ids.filter(id => typeof id === 'string'));
  } catch { /* Keep the list in memory if storage is unavailable. */ }
  return new Set<string>();
}

export function useCollection(works: ArtItem[]) {
  const [language, setLanguage] = useState<Language>(() => {
    const param = new URLSearchParams(location.search).get('lang');
    if (param === 'en' || param === 'de') return param;
    try { return localStorage.getItem('kh-language') === 'en' ? 'en' : 'de'; } catch { return 'de'; }
  });
  const [favorites, setFavorites] = useState(readFavorites);
  const [temporary, setTemporary] = useState(false);
  const [filters, setFilters] = useState(defaultFilters);
  const results = useMemo(() => filterWorks(works, filters, favorites), [works, filters, favorites]);
  const en = language === 'en';
  function switchLanguage() {
    const next = en ? 'de' : 'en';
    setLanguage(next);
    try { localStorage.setItem('kh-language', next); } catch { /* session only */ }
    const url = new URL(location.href);
    url.searchParams.set('lang', next);
    history.replaceState(history.state, '', url);
  }
  function toggle(id: string) {
    const next = new Set(favorites);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFavorites(next);
    try {
      localStorage.setItem('kh-favorites', JSON.stringify([...next]));
      setTemporary(false);
    } catch { setTemporary(true); }
  }
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === 'kh-favorites' || e.key === null) setFavorites(readFavorites());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return { filters, setFilters, language, en, switchLanguage, favorites, toggle, temporary, results };
}

type Collection = ReturnType<typeof useCollection>;

export function CollectionFilters({ model }: { model: Collection }) {
  const { filters: f, setFilters, en, results, favorites, language, switchLanguage } = model;
  const update = (patch: Partial<Filters>) => setFilters({ ...f, ...patch });
  const rooms = CATEGORIES.filter(c => (f.wing === 'all' || f.wing === c.wing) && (!f.floor || String(c.floor) === f.floor));
  const count = results.length;
  const theme = TRAILS.find(t => t.id === f.tour);
  return <div className="kh-filters" lang={language}>
    <div className="kh-query">
      <input data-initial-focus className="kh-search-input" aria-label={en ? 'Search works' : 'Werke suchen'}
        placeholder={en ? 'Title, room or motif …' : 'Titel, Saal oder Motiv …'}
        value={f.query} onChange={e => update({ query: e.target.value })} />
      <button onClick={switchLanguage} aria-label={en ? 'Deutsch' : 'English'}>{en ? 'DE' : 'EN'}</button>
    </div>
    <div className="kh-search-chips">
      {['all','helvetia','oneiric'].map(wing => (
        <button key={wing} aria-pressed={f.wing === wing} className={f.wing === wing ? 'is-active' : ''}
          onClick={() => update({ wing, room: '' })}>
          {wing === 'all' ? (en ? 'All (200)' : 'Alle (200)') : wing === 'helvetia' ? 'Helvetia (100)' : 'Oneiric (100)'}
        </button>
      ))}
      <button aria-pressed={f.saved} className={f.saved ? 'is-active' : ''} onClick={() => update({ saved: !f.saved })}>
        {en ? 'Favourites' : 'Favoriten'} ({favorites.size})
      </button>
    </div>
    <div className="kh-selects">
      <select aria-label={en ? 'Floor' : 'Etage'} value={f.floor} onChange={e => update({ floor: e.target.value, room: '' })}>
        <option value="">{en ? 'All floors' : 'Alle Etagen'}</option>
        <option value="0">{en ? 'Ground floor' : 'Erdgeschoss'}</option>
        <option value="1">{en ? 'Upper floor' : 'Obergeschoss'}</option>
      </select>
      <select aria-label={en ? 'Room' : 'Saal'} value={f.room} onChange={e => update({ room: e.target.value })}>
        <option value="">{en ? 'All rooms' : 'Alle Säle'}</option>
        {rooms.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <select aria-label={en ? 'Themed tours' : 'Themenrundgänge'} value={f.tour}
        onChange={e => update({ tour: e.target.value })}>
        <option value="">{en ? 'Themed tours' : 'Rundgänge'}</option>
        {TRAILS.map(t => <option key={t.id} value={t.id}>{en ? tourNames[t.id] : t.name}</option>)}
      </select>
    </div>
    {theme && <p className="kh-tour-intro">{en ? tourIntros[theme.id] : theme.intro}</p>}
    <div className="kh-count-row">
      <p className="kh-result-count" role="status">{count
        ? count + ' ' + (en ? (count === 1 ? 'work' : 'works') : (count === 1 ? 'Werk' : 'Werke'))
        : f.saved && !favorites.size ? (en ? 'Save a work to see it here.' : 'Markiere ein Werk als Favorit.')
        : (en ? 'No matches' : 'Keine Treffer')}</p>
      <button onClick={() => setFilters(defaultFilters)}>{en ? 'Reset filters' : 'Filter zurücksetzen'}</button>
    </div>
  </div>;
}

export function WorkInfo({ model, art, children }: { model: Collection; art: ArtItem; children?: ReactNode }) {
  const { en, language, favorites, toggle, switchLanguage } = model;
  const saved = favorites.has(art.id);
  const [copy, setCopy] = useState<'ok' | 'manual'>();
  const [reading, setReading] = useState(false);
  const [speechError, setSpeechError] = useState(false);
  const link = workLink(location.href, art.id, language);
  const text = description(art, language);
  useEffect(() => {
    setCopy(undefined);
    setSpeechError(false);
    setReading(false);
    return () => window.speechSynthesis?.cancel();
  }, [art.id, language]);
  function read() {
    if (reading) { speechSynthesis.cancel(); setReading(false); return; }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = en ? 'en-GB' : 'de-CH';
    utterance.onend = () => setReading(false);
    utterance.onerror = event => {
      setReading(false);
      if (!['interrupted', 'canceled'].includes(event.error)) setSpeechError(true);
    };
    setReading(true);
    speechSynthesis.speak(utterance);
  }
  return <div lang={language} className="kh-work-info">
    <p>{text}</p>
    <div className="kh-work-actions">
      <button onClick={switchLanguage} aria-label={en ? 'Deutsch' : 'English'}>{en ? 'DE' : 'EN'}</button>
      <button aria-pressed={saved} onClick={() => toggle(art.id)}>
        {saved ? '♥' : '♡'} {en ? 'Favourite' : 'Favorit'}
      </button>
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(link); setCopy('ok'); }
        catch { setCopy('manual'); }
      }}>{copy === 'ok' ? (en ? 'Copied' : 'Kopiert') : (en ? 'Copy link' : 'Link kopieren')}</button>
      {'speechSynthesis' in window && !speechError && <button onClick={read}>
        {reading ? (en ? 'Stop' : 'Stopp') : (en ? 'Listen' : 'Vorlesen')}
      </button>}
      {children}
    </div>
    {copy === 'manual' && <input aria-label={en ? 'Work link' : 'Werklink'} readOnly value={link} onFocus={e => e.target.select()} />}
    {speechError && <p role="status">{en ? 'Speech unavailable' : 'Vorlesen nicht verfügbar'}</p>}
    {model.temporary && <p role="status">{en ? 'Favourites only saved for this visit.' : 'Favoriten gelten nur für diesen Besuch.'}</p>}
  </div>;
}
