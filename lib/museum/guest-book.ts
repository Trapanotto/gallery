export interface GuestEntry { name: string; text: string; date: string }

const KEY = 'kh-guestbook';

/** Entries stay on this device: the museum has no server to send them to. */
export function readGuestBook(): GuestEntry[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((e): e is GuestEntry => !!e && typeof e.text === 'string' && typeof e.name === 'string' && typeof e.date === 'string').slice(-40);
  } catch {
    return [];
  }
}

export function signGuestBook(name: string, text: string): GuestEntry[] {
  const entry = { name: name.trim().slice(0, 40), text: text.trim().slice(0, 180), date: new Date().toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }) };
  const all = entry.text || entry.name ? [...readGuestBook(), entry].slice(-40) : readGuestBook();
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Private windows may refuse to store; the entry then lasts as long as the visit
  }
  return all;
}
