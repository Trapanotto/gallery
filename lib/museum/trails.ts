/** Six pictures that belong together, found by hint; whoever finds one gets it stamped on the card. */
export interface Trail { id: string; name: string; intro: string; stops: Array<{ art: string; hint: string }> }
export interface TrailState { active: string | null; /** picture → day of the stamp, YYYY-MM-DD */ stamps: Record<string, string> }

export const TRAILS: Trail[] = [
  { id: 'zeit', name: 'Die verlorene Stunde', intro: 'Sechs Uhren, von denen keine richtig geht.', stops: [
    { art: '15-0', hint: 'Aus dem Glas rinnt Gold statt Sand.' },
    { art: '6-6', hint: 'Der Wind trägt Zahnräder und Zeiger über die Wiese.' },
    { art: '12-9', hint: 'Fische ziehen um eine Standuhr voller Korallen.' },
    { art: '4-1', hint: 'Quallen leuchten über den Lauben, der Zeitturm steht unter Wasser.' },
    { art: '15-2', hint: 'Ein Zifferblatt läuft als langes Band in die Wüste.' },
    { art: '15-4', hint: 'Ein Ballon hebt eine Standuhr über das Haus.' },
  ] },
  { id: 'wasser', name: 'Das Meer im Zimmer', intro: 'Wasser, wo es nicht hingehört.', stops: [
    { art: '7-6', hint: 'In jeder Schublade liegt ein See.' },
    { art: '4-0', hint: 'Die Kapellbrücke, von einem Fisch aus gesehen.' },
    { art: '12-1', hint: 'Aus dem Schrank kommen Segelboote.' },
    { art: '12-5', hint: 'Unter dem Dachstuhl hängt ein Leuchter mit Tentakeln.' },
    { art: '12-8', hint: 'Der Spiegel zeigt keinen Dachboden, sondern Brandung.' },
    { art: '10-8', hint: 'Das Messgerät in der Wüste steht auf Welle.' },
  ] },
  { id: 'reise', name: 'Ohne Fahrplan', intro: 'Sechs Reisen, für die es kein Billett gibt.', stops: [
    { art: '2-3', hint: 'Ein roter Zug verlässt den Berg und fährt auf Wolken weiter.' },
    { art: '2-4', hint: 'Ein leerer Bahnsteig im grünen Licht, es schneit.' },
    { art: '5-3', hint: 'Auf dem Dach dieses Trams wird gerührt.' },
    { art: '9-7', hint: 'Die Gondeln kreisen um die Sonne und kommen nie an.' },
    { art: '10-5', hint: 'Im offenen Koffer geht gerade die Sonne unter.' },
    { art: '18-6', hint: 'Aus einem schwebenden Koffer fällt eine Treppe aus Hemden.' },
  ] },
  { id: 'tiere', name: 'Stille Tiere', intro: 'Sie sagen nichts und tragen viel.', stops: [
    { art: '9-6', hint: 'Diese Herde weidet am Himmel.' },
    { art: '12-0', hint: 'Der grösste Bewohner des Dachbodens.' },
    { art: '14-2', hint: 'In den Flügeln wird gelesen.' },
    { art: '14-9', hint: 'Ein Vogel trägt ein Gewitter am Band.' },
    { art: '11-1', hint: 'Federn aus Metall vor einer silbernen Blüte.' },
    { art: '19-5', hint: 'Blauer Samt auf vier Stelzen.' },
  ] },
  { id: 'mond', name: 'Mondsüchtig', intro: 'Sechsmal derselbe Mond, jedes Mal mit einer anderen Aufgabe.', stops: [
    { art: '2-2', hint: 'Das Gleis endet nicht am Berg.' },
    { art: '9-4', hint: 'In der Sichel brennt Licht im Chalet.' },
    { art: '13-2', hint: 'Ein Schlafzimmer mit runden Wänden und Aussicht.' },
    { art: '16-1', hint: 'Zwischen zwei Sicheln trocknet die Wäsche.' },
    { art: '19-0', hint: 'Auf diesem Karussell reitet niemand auf Pferden.' },
    { art: '19-8', hint: 'Silbern und schmal, mit einer langen Balancierstange.' },
  ] },
];
const KEY = 'kh-trail', DAY = /^\d{4}-\d{2}-\d{2}$/;
const KNOWN = new Set(TRAILS.flatMap((t) => t.stops.map((s) => s.art)));

export const trailOf = (state: TrailState): Trail | undefined => TRAILS.find((t) => t.id === state.active);
export const stampsOn = (state: TrailState, trail: Trail): number => trail.stops.filter((s) => state.stamps[s.art]).length;

export function tidyTrail(raw: unknown): TrailState {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { active?: unknown; stamps?: unknown };
  const stamps: Record<string, string> = {};
  if (o.stamps && typeof o.stamps === 'object') for (const [art, day] of Object.entries(o.stamps)) if (KNOWN.has(art) && typeof day === 'string' && DAY.test(day)) stamps[art] = day;
  return { active: TRAILS.some((t) => t.id === o.active) ? (o.active as string) : null, stamps };
}

/** Stays on this device, like the guest book and the cabinet. */
export function readTrail(): TrailState {
  try { return tidyTrail(JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { return { active: null, stamps: {} }; }
}
export function saveTrail(state: TrailState): TrailState {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window: the card lasts as long as the visit */ }
  return state;
}

/** Stamps the picture if it is on the card one is carrying; null if there is nothing to stamp. */
export function stamp(state: TrailState, art: string, today: Date): TrailState | null {
  const trail = trailOf(state);
  if (!trail || state.stamps[art] || !trail.stops.some((s) => s.art === art)) return null;
  const day = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  return { ...state, stamps: { ...state.stamps, [art]: day } };
}

/** Takes a card back to the start. */
export function clearTrail(state: TrailState, trail: Trail): TrailState {
  const stamps = { ...state.stamps };
  for (const s of trail.stops) delete stamps[s.art];
  return { ...state, stamps };
}
