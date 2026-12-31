export const CATALOG_ID_MAP: Record<string, number> = {
  architecture: 0,
  rotunda: 1,
  helvetia: 2,
  oneiric: 3,
  park: 4,
};

export const CATALOG_SPREADS: Array<{
  id: string;
  chapter: string;
  pages: string;
  kicker: string;
  title: string;
  subtitle: string;
  body: string;
  quote: string;
  specs: Array<[string, string]>;
  plateWing: 'helvetia' | 'oneiric';
  plateOffset: number;
  plateCaption: string;
}> = [
  {
    id: 'architecture',
    chapter: 'I',
    pages: '02 — 03',
    kicker: 'Architektur & Raumfolge',
    title: 'Fondation Beyeler × Therme Vals',
    subtitle: 'Schweizer Präzision zwischen Tageslicht und Stille',
    body: 'Die Architektur der Kunsthalle Trapanotto verbindet zwei maßgebliche Haltungen der Schweizer Moderne: das schwebende Oberlichtgefüge und die ruhige Landschaftseinbindung der Fondation Beyeler mit der präzisen, monolithischen Materialität aus Valser Quarzit und Jura-Kalkstein.',
    quote: '«Licht ist kein Effekt, sondern das eigentliche Baumaterial des Museums.»',
    specs: [
      ['Fassade', 'Geschliffener Jura-Kalkstein'],
      ['Sockel & Becken', 'Valser Quarzit, spaltrau'],
      ['Kuppel', 'Patinierte Zink-Bronze'],
      ['Ebenen', '3 (UG −9 m · EG 0 m · Mezzanin +5.6 m)'],
    ],
    plateWing: 'helvetia',
    plateOffset: 0,
    plateCaption: 'Abb. 1 · Raumstudie aus dem Bestand der Sammlung Helvetia',
  },
  {
    id: 'rotunda',
    chapter: 'II',
    pages: '04 — 05',
    kicker: 'Zentralraum',
    title: 'Die Rotunda & das Alpenbelvedere',
    subtitle: 'Vom Pantheon-Okulus bis zum nördlichen Seeblick',
    body: 'Das runde Zentrum ordnet alle Sichtachsen. Unter dem offenen Okulus ruht die kinetische Skulptur im stillen Lichtkegel, während der geschwungene Mezzanin-Umgang den Blick über die Empfangszone, den Büchertisch und das breite Panoramafenster auf den Alpensee öffnet.',
    quote: '«Ein stiller Übergang vom steinernen Innenraum in die Weite des Hochgebirges.»',
    specs: [
      ['Höhe Okulus', '19.9 m über Boden'],
      ['Brüstung', 'Bronze-Handlauf mit Endflanschen'],
      ['Bibliothek', 'Monografien & Sondereditionen'],
      ['Sichtachse', 'Südportal → Alpensee → Nordkette'],
    ],
    plateWing: 'helvetia',
    plateOffset: 12,
    plateCaption: 'Abb. 2 · Horizont- und Lichtstudie der Rotunda-Achse',
  },
  {
    id: 'helvetia',
    chapter: 'III',
    pages: '06 — 07',
    kicker: 'Westflügel',
    title: 'Sammlung Helvetia',
    subtitle: 'Nordlicht, Lichthof & botanische Ruhe',
    body: 'Hundert Werke versammeln sich rund um den verglasten Lichthof. Gefiltertes Tageslicht fällt durch die hochgesetzten Stahl-Oberlichter auf warmes Eichen-Fischgrätparkett. Entlang der Transome windet sich Efeu im sanften Windzug, während Schmetterlinge das stille Atrium beleben.',
    quote: '«Das Atrium hält den Atem der Landschaft im Inneren des Hauses fest.»',
    specs: [
      ['Umfang', '100 Werke (EG & Mezzanin)'],
      ['Lichthof', 'Stahl-Glas-Konstruktion mit Efeu'],
      ['Bodenbelag', 'Eichen-Fischgrätparkett, geölt'],
      ['Atmosphäre', 'Diffuses Schweizer Nordlicht'],
    ],
    plateWing: 'helvetia',
    plateOffset: 28,
    plateCaption: 'Abb. 3 · Ausgewählte Tafel aus der Sammlung Helvetia',
  },
  {
    id: 'oneiric',
    chapter: 'IV',
    pages: '08 — 09',
    kicker: 'Ostflügel',
    title: 'Sammlung Oneiric',
    subtitle: 'Nachtgewölbe, Schatten & Vitrine',
    body: 'Im östlichen Flügel weicht das Tageslicht einer konzentrierten Abendstimmung. Dunkler Basalt, mattschwarze Trennwände und punktuelle Museumsspots rahmen hundert nächtliche Arbeiten. Die freistehende Glasvitrine lenkt den Blick auf ausgewählte Preziosen ohne Streulicht.',
    quote: '«Im gedämpften Raum gewinnt jede Nuance von Gold, Schatten und Pigment an Tiefe.»',
    specs: [
      ['Umfang', '100 Werke (EG & Mezzanin)'],
      ['Trennwände', 'Anthrazit-Bronze, reflexarm'],
      ['Vitrine', 'Engstrahlender Museumsspot'],
      ['Bodenbelag', 'Dunkler Basalt, satiniert'],
    ],
    plateWing: 'oneiric',
    plateOffset: 6,
    plateCaption: 'Abb. 4 · Ausgewählte Tafel aus der Sammlung Oneiric',
  },
  {
    id: 'park',
    chapter: 'V',
    pages: '10 — 11',
    kicker: 'Landschaft & See',
    title: 'Alpenpark, Holzsteg & Wasserbecken',
    subtitle: 'Freies Rudern zwischen Uferfelsen und Alpenglühen',
    body: 'Vor der Südfassade empfangen ein beruhigter Kalkstein-Brunnen, Kieswege und niedrige Jura-Mauern die Besucher. Nach Norden führt der Steg aus geräucherter Lärche hinaus an den Gletschersee. Das Holz-Ruderboot mit Eschenrudern lädt zu einer stillen Fahrt über das spiegelnde Wasser ein.',
    quote: '«Wasser, Wind und Stein vollenden das Haus erst unter freiem Himmel.»',
    specs: [
      ['Steg', 'Geräucherte Lärche & Bronze-Poller'],
      ['Boot', 'Handgefertigtes Holz-Ruderboot'],
      ['Park', 'Kieswege, Findlinge & Farne'],
      ['Tierwelt', 'Alpine Vögel & Schmetterlinge'],
    ],
    plateWing: 'oneiric',
    plateOffset: 24,
    plateCaption: 'Abb. 5 · Spiegelung und Dämmerung in der Sammlung Oneiric',
  },
];
