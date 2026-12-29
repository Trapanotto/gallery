'use client';

import { MuseumDialog } from './museum-dialog';
import { useState } from 'react';
import { readGuestBook, signGuestBook, type GuestEntry } from '@/lib/museum/guest-book';

/** The open book on its stand in the lake pavilion. */
export function GuestBook({ onClose, onSigned }: { onClose: () => void; onSigned: (entries: GuestEntry[]) => void }) {
  const [entries, setEntries] = useState(readGuestBook);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const sign = () => {
    if (!name.trim() && !text.trim()) return;
    const all = signGuestBook(name, text);
    setEntries(all);
    setName('');
    setText('');
    onSigned(all);
  };
  return (
    <MuseumDialog label="Gästebuch" className="kh-catalog-backdrop" onDismiss={onClose}>
      <div className="kh-catalog-shell kh-guest" onClick={(e) => e.stopPropagation()}>
        <button className="kh-catalog-close" onClick={onClose} aria-label="Gästebuch schließen">✕</button>
        <div className="kh-catalog-book">
          <div className="kh-catalog-page is-left">
            <p className="kh-catalog-kicker">Seepavillon</p>
            <h2 className="kh-catalog-title">Gästebuch</h2>
            <div className="kh-guest-list">
              {entries.length === 0 && <p className="kh-catalog-body">Diese Seite ist noch leer. Hier liest man, was auf diesem Gerät eingetragen wurde.</p>}
              {[...entries].reverse().map((e, i) => (
                <figure key={`${entries.length - i}`}>
                  <blockquote>{e.text || '—'}</blockquote>
                  <figcaption>{[e.name, e.date].filter(Boolean).join(', ')}</figcaption>
                </figure>
              ))}
            </div>
          </div>
          <div className="kh-catalog-spine" aria-hidden="true" />
          <form className="kh-catalog-page is-right" onSubmit={(e) => { e.preventDefault(); sign(); }}>
            <label className="kh-guest-field">
              <span>Ihre Zeilen</span>
              <textarea value={text} maxLength={180} rows={6} onChange={(e) => setText(e.target.value)} />
            </label>
            <label className="kh-guest-field">
              <span>Name</span>
              <input value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} />
            </label>
            <button type="submit" className="kh-catalog-nav-btn" disabled={!name.trim() && !text.trim()}>Eintragen</button>
            <p className="kh-guest-note">Der Eintrag bleibt auf diesem Gerät und steht danach im aufgeschlagenen Buch.</p>
          </form>
        </div>
      </div>
    </MuseumDialog>
  );
}
