'use client';

import { MuseumDialog } from './museum-dialog';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { HudPosition } from '@/lib/museum/hud-position';
import { assetUrl } from '@/lib/assets';
import type { ArtItem } from '@/lib/museum/artworks';
import { PAINTING_SLOTS } from '@/lib/museum/architecture-spec';
import { TRAILS, stampsOn, trailOf, type Trail, type TrailState } from '@/lib/museum/trails';

const slotOf = (art: string) => PAINTING_SLOTS.find((s) => s.id === art)!;
const germanDay = (day: string) => day.split('-').reverse().map(Number).join('. ').replace(/\. (\d{4})$/, '. $1');

/** The museum's rubber stamp: a ring of lettering, the day across the middle, never quite straight. */
export function Stamp({ day, turn, fresh }: { day: string; turn: number; fresh?: boolean }) {
  const id = `kh-ring-${turn}`;
  return (
    <svg className={`kh-stamp${fresh ? ' is-fresh' : ''}`} viewBox="0 0 120 120" style={{ rotate: `${((turn * 47) % 34) - 17}deg` }} role="img" aria-label={`Gestempelt am ${germanDay(day)}`}>
      <defs><path id={id} d="M60 60m-40 0a40 40 0 1 1 80 0a40 40 0 1 1 -80 0" /></defs>
      <circle cx="60" cy="60" r="55" fill="none" stroke="currentColor" strokeWidth="3.5" />
      <circle cx="60" cy="60" r="33" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <text fontSize="13" fontWeight="700" fill="currentColor"><textPath href={`#${id}`} textLength="244" lengthAdjust="spacing">KUNSTHALLE TRAPANOTTO ✦</textPath></text>
      <text x="60" y="64.5" textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor">{germanDay(day)}</text>
    </svg>
  );
}

interface PanelProps {
  state: TrailState;
  collection: ArtItem[];
  cabinetFull: boolean;
  onTake: (id: string | null) => void;
  onClear: (trail: Trail) => void;
  onHang: (trail: Trail) => void;
  onRide: () => void;
  onClose: () => void;
}

/** Choice of the trails on the left, the stamp card of the chosen one on the right. */
export function TrailPanel({ state, collection, cabinetFull, onTake, onClear, onHang, onRide, onClose }: PanelProps) {
  const [shownId, setShownId] = useState(state.active ?? TRAILS[0].id);
  const shown = TRAILS.find((t) => t.id === shownId)!, count = stampsOn(state, shown), done = count === shown.stops.length;
  return (
    <MuseumDialog label="Rundgänge" className="kh-catalog-backdrop" onDismiss={onClose}>
      <div className={`kh-catalog-shell kh-guest kh-trails${state.active === shown.id ? ' is-carried' : ''}`} onClick={(e) => e.stopPropagation()}>
        <button className="kh-catalog-close" onClick={onClose} aria-label="Rundgänge schliessen">✕</button>
        <div className="kh-catalog-book">
          <div className="kh-catalog-page is-left">
            <h2 className="kh-catalog-title">Rundgänge</h2>
            <ul className="kh-trail-list">
              {TRAILS.map((t) => (
                <li key={t.id}>
                  <button aria-pressed={t.id === shown.id} onClick={() => setShownId(t.id)}>
                    <strong>{t.name}</strong>
                    <span>{t.intro}</span>
                    <em>{stampsOn(state, t)} / {t.stops.length}</em>
                  </button>
                </li>
              ))}
            </ul>
            <button className="kh-catalog-nav-btn is-quiet" onClick={onRide}>Lieber zurücklehnen: Kamerafahrt</button>
          </div>
          <div className="kh-catalog-spine" aria-hidden="true" />
          <div className="kh-catalog-page is-right">
            <h3 className="kh-trail-name">{shown.name}</h3>
            <ol className="kh-trail-card">
              {shown.stops.map((s, i) => {
                const day = state.stamps[s.art], art = day ? collection.find((a) => a.id === s.art) : undefined;
                return (
                  <li key={s.art} className={day ? 'is-found' : undefined}>
                    {art ? <img src={assetUrl(art.thumb ?? art.src)} alt="" /> : <span className="kh-trail-no">{i + 1}</span>}
                    {day && <Stamp day={day} turn={i + shown.stops.length * TRAILS.indexOf(shown)} />}
                    <p>{art ? art.title : s.hint}</p>
                  </li>
                );
              })}
            </ol>
            <div className="kh-trail-act">
              {done ? (
                <>
                  <button className="kh-catalog-nav-btn" onClick={() => onHang(shown)}>{cabinetFull ? 'Ins Kabinett hängen und meines ersetzen' : 'Alle sechs ins Kabinett hängen'}</button>
                  <button className="kh-catalog-nav-btn is-quiet" onClick={() => onClear(shown)}>Neue Karte</button>
                </>
              ) : state.active === shown.id ? (
                <>
                  <button className="kh-catalog-nav-btn" onClick={onClose}>Weitersuchen</button>
                  <button className="kh-catalog-nav-btn is-quiet" onClick={() => onTake(null)}>Karte weglegen</button>
                </>
              ) : (
                <button className="kh-catalog-nav-btn" onClick={() => onTake(shown.id)}>{count ? 'Karte wieder mitnehmen' : 'Karte mitnehmen'}</button>
              )}
            </div>
            <p className="kh-guest-note">{done ? 'Alle sechs gefunden.' : 'Wer das passende Bild öffnet, bekommt den Stempel. Die Reihenfolge ist frei, die Karte bleibt auf diesem Gerät.'}</p>
          </div>
        </div>
      </div>
    </MuseumDialog>
  );
}

interface HudProps { state: TrailState; position: HudPosition; onOpen: () => void }

/** The hint one is following, with a needle that points to it. */
export function TrailHud({ state, position, onOpen }: HudProps) {
  const at = useSyncExternalStore(position.subscribe, position.snapshot);
  const trail = trailOf(state), [pick, setPick] = useState<string | null>(null);
  const open = trail ? trail.stops.filter((s) => !state.stamps[s.art]) : [];
  const far = (art: string) => { const s = slotOf(art), above = at.y > 3 ? 1 : 0; return Math.hypot(s.standPos[0] - at.x, s.standPos[2] - at.z) + (s.floor !== above ? 25 : 0); };
  const valid = open.some((s) => s.art === pick);
  // A new target only when the old one is stamped, not whenever another happens to be closer
  useEffect(() => {
    if (!valid && open.length) setPick(open.reduce((a, b) => (far(b.art) < far(a.art) ? b : a)).art);
  });
  const stop = open.find((s) => s.art === pick);
  if (!trail || !stop) return null;
  const slot = slotOf(stop.art), dx = slot.standPos[0] - at.x, dz = slot.standPos[2] - at.z, below = at.y < -4, above = at.y > 3 ? 1 : 0;
  const turn = Math.atan2(dx * Math.cos(at.yaw) - dz * Math.sin(at.yaw), -dx * Math.sin(at.yaw) - dz * Math.cos(at.yaw));
  const level = below ? 'mit dem Lift nach oben' : slot.floor > above ? 'eine Treppe höher' : slot.floor < above ? 'eine Treppe tiefer' : `noch ${Math.max(1, Math.round(Math.hypot(dx, dz)))} m`;
  return (
    <div className="kh-trail-hud">
      <button className="kh-trail-hint" onClick={onOpen} title="Stempelkarte öffnen">
        <svg viewBox="-12 -12 24 24" style={{ transform: `rotate(${(turn * 180) / Math.PI}deg)` }} aria-hidden="true"><path d="M0-10 6 8 0 4.5-6 8Z" fill="currentColor" /></svg>
        <span>
          <em>{stop.hint}</em>
          <small>{slot.wing === 'helvetia' ? 'Westflügel' : 'Ostflügel'}, {level} · {trail.stops.length - open.length} von {trail.stops.length}</small>
        </span>
      </button>
      {open.length > 1 && <button className="kh-trail-next" onClick={() => setPick(open[(open.indexOf(stop) + 1) % open.length].art)}>Anderer Hinweis</button>}
    </div>
  );
}
