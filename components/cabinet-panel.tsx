'use client';

import { MuseumDialog } from './museum-dialog';
import { useState } from 'react';
import { assetUrl } from '@/lib/assets';
import type { ArtItem } from '@/lib/museum/artworks';
import { WALL_COLOURS, cabinetLink, type CabinetState } from '@/lib/museum/cabinet-store';

interface Props {
  own: CabinetState;
  guest: CabinetState | null;
  collection: ArtItem[];
  onChange: (state: CabinetState) => void;
  onKeep: () => void;
  onDropGuest: () => void;
  onVisit: () => void;
  onClose: () => void;
  onNote: (text: string) => void;
}

/** Plan of the cabinet: eight places, wall cloth, title, and a link that carries the whole hang. */
export function CabinetPanel({ own, guest, collection, onChange, onKeep, onDropGuest, onVisit, onClose, onNote }: Props) {
  const [picked, setPicked] = useState<number | null>(null);
  const [link, setLink] = useState('');
  const shown = guest ?? own;
  const find = (id: string | null) => (id ? collection.find((a) => a.id === id) : undefined);
  const count = own.works.filter(Boolean).length;
  const touch = (i: number) => {
    if (guest) return;
    if (picked === null) { if (own.works[i]) setPicked(i); return; }
    if (picked !== i) {
      const works = [...own.works];
      [works[picked], works[i]] = [works[i], works[picked]];
      onChange({ ...own, works });
    }
    setPicked(null);
  };
  const share = async () => {
    const url = cabinetLink(own, window.location.href);
    try {
      await navigator.clipboard.writeText(url);
      onNote('Link kopiert. Wer ihn öffnet, sieht Ihre Hängung.');
    } catch {
      setLink(url);
    }
  };
  return (
    <MuseumDialog label="Mein Kabinett" className="kh-catalog-backdrop" onDismiss={onClose}>
      <div className="kh-catalog-shell kh-guest kh-cabinet" onClick={(e) => e.stopPropagation()}>
        <button className="kh-catalog-close" onClick={onClose} aria-label="Kabinett schliessen">✕</button>
        <div className="kh-catalog-book">
          <div className="kh-catalog-page is-left">
            <p className="kh-catalog-kicker">Untergeschoss, beim Lift</p>
            <h2 className="kh-catalog-title">{guest ? guest.title || 'Ein geteiltes Kabinett' : 'Mein Kabinett'}</h2>
            <ol className="kh-cabinet-places">
              {shown.works.map((id, i) => {
                const art = find(id);
                return (
                  <li key={i} className={picked === i ? 'is-picked' : undefined} style={{ background: WALL_COLOURS[shown.colour].hex }}>
                    <button onClick={() => touch(i)} disabled={!!guest || (!art && picked === null)} aria-label={art ? `Platz ${i + 1}: ${art.title}` : `Platz ${i + 1}, frei`}>
                      {art ? <img src={assetUrl(art.thumb ?? art.src)} alt="" /> : <span>{i + 1}</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="kh-guest-note">
              {guest ? 'Diese Hängung kam mit dem Link. Ihre eigene bleibt daneben erhalten.'
                : picked !== null ? `${find(own.works[picked])?.title ?? 'Bild'}: Tippen Sie auf den Platz, an den es soll.`
                  : count ? 'Bild antippen, dann den neuen Platz. Weitere Bilder kommen aus dem Rundgang dazu.'
                    : 'Noch hängt nichts. Öffnen Sie im Rundgang ein Bild und wählen Sie «Ins Kabinett hängen».'}
            </p>
            {picked !== null && !guest && (
              <button className="kh-catalog-nav-btn is-quiet" onClick={() => { const works = [...own.works]; works[picked] = null; onChange({ ...own, works }); setPicked(null); }}>Bild abhängen</button>
            )}
          </div>
          <div className="kh-catalog-spine" aria-hidden="true" />
          <div className="kh-catalog-page is-right">
            {guest ? (
              <>
                <button className="kh-catalog-nav-btn" onClick={onVisit}>Hinuntergehen</button>
                <button className="kh-catalog-nav-btn is-quiet" onClick={onDropGuest}>Mein eigenes zeigen</button>
                <button className="kh-catalog-nav-btn is-quiet" onClick={onKeep}>{count ? 'Übernehmen und meines ersetzen' : 'Als meines übernehmen'}</button>
              </>
            ) : (
              <>
                <label className="kh-guest-field">
                  <span>Titel an der Wand</span>
                  <input value={own.title} maxLength={40} autoComplete="off" placeholder="Mein Kabinett" onChange={(e) => onChange({ ...own, title: e.target.value })} />
                </label>
                <fieldset className="kh-cabinet-cloth">
                  <legend>Wandstoff</legend>
                  {WALL_COLOURS.map((c, i) => (
                    <button key={c.name} type="button" aria-pressed={own.colour === i} style={{ background: c.hex }} title={c.name} aria-label={c.name} onClick={() => onChange({ ...own, colour: i })} />
                  ))}
                  <span>{WALL_COLOURS[own.colour].name}</span>
                </fieldset>
                <button className="kh-catalog-nav-btn" onClick={onVisit}>Hinuntergehen</button>
                <button className="kh-catalog-nav-btn is-quiet" disabled={!count} onClick={() => void share()}>Link kopieren</button>
                {link && <input className="kh-cabinet-link" readOnly value={link} aria-label="Link zum Kabinett" onFocus={(e) => e.currentTarget.select()} />}
                <p className="kh-guest-note">Die Hängung bleibt auf diesem Gerät. Der Link enthält nur Bildnummern, Wandstoff und Titel.</p>
              </>
            )}
          </div>
        </div>
      </div>
    </MuseumDialog>
  );
}
