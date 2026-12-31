// The 20 rooms, in catalogue order. Everything a room needs to look like itself lives here.
export type Ceiling = 'laylight' | 'slots' | 'coffers' | 'quad' | 'dark';
export interface Room {
  name: string;
  wing: 'helvetia' | 'oneiric';
  /** Wall colour (sRGB). */
  wall: string;
  ceiling: Ceiling;
  floor: 'parquet' | 'slate' | 'stone';
  frame: 'oak' | 'black' | 'brass' | 'white';
  /** Sculpture or plant on the central plinth; rooms without one get benches. */
  model?: string;
  de: string;
  en: string;
}

const H = 'helvetia', O = 'oneiric';
export const ROOMS: Room[] = [
  { name: 'Glacial Dreams', wing: H, wall: '#8fa9b5', ceiling: 'laylight', floor: 'parquet', frame: 'white', model: 'glacial', de: 'Wo das Eis sich an eine andere Schweiz erinnert.', en: 'Where the ice remembers a different Switzerland.' },
  { name: 'Bureaucratic Surrealism', wing: H, wall: '#b5785c', ceiling: 'coffers', floor: 'parquet', frame: 'black', model: 'key', de: 'Die Poesie von Stempeln, Formularen und vollkommener Ordnung.', en: 'The uncanny poetry of stamps, forms and perfect order.' },
  { name: 'Alpine Night Trains', wing: H, wall: '#2c3d5c', ceiling: 'dark', floor: 'parquet', frame: 'brass', de: 'Reisen durch die blaue Stunde und darüber hinaus.', en: 'Journeys through the blue hour and beyond.' },
  { name: 'Cowbell Cosmos', wing: H, wall: '#c2a562', ceiling: 'quad', floor: 'parquet', frame: 'black', de: 'Kleine Klänge der Alpen, unendlich grosse Universen.', en: 'Small alpine sounds, infinitely large universes.' },
  { name: 'Submerged Cantons', wing: H, wall: '#1f5a59', ceiling: 'slots', floor: 'parquet', frame: 'brass', de: 'Ein Land träumt still unter der Oberfläche.', en: 'A country quietly dreaming beneath the surface.' },
  { name: 'Fondue Futures', wing: H, wall: '#d6a45e', ceiling: 'laylight', floor: 'parquet', frame: 'black', model: 'fondue', de: 'Das Morgen, serviert am Schmelzpunkt.', en: 'Tomorrow, served at the melting point.' },
  { name: 'Clockwork Botanica', wing: H, wall: '#5e7a55', ceiling: 'coffers', floor: 'parquet', frame: 'oak', model: 'fern', de: 'Wo Präzision Wurzeln schlägt und Zeit erblüht.', en: 'Where precision takes root and time blossoms.' },
  { name: 'The Swiss Absurd', wing: H, wall: '#a5605a', ceiling: 'quad', floor: 'parquet', frame: 'white', model: 'wc', de: 'Alte Berggeister finden eine neue Architektur.', en: 'Old mountain spirits find a new architecture.' },
  { name: 'Velvet Avalanches', wing: H, wall: '#6d3b54', ceiling: 'dark', floor: 'parquet', frame: 'brass', de: 'Der Berg entfaltet sich in Stoffen und Farben.', en: 'The mountain unravels in folds of colour.' },
  { name: 'Postcard Anomalies', wing: H, wall: '#d9d2c2', ceiling: 'slots', floor: 'parquet', frame: 'oak', model: 'house', de: 'Vertraute Orte unter wunderbar unmöglichen Umständen.', en: 'Familiar places, beautifully impossible circumstances.' },
  { name: 'The Bureau of Impossible Weather', wing: O, wall: '#cf7a52', ceiling: 'laylight', floor: 'slate', frame: 'black', de: 'Wetter, das sich an keine Regel hält.', en: 'Weather that refuses to follow the rules.' },
  { name: 'Botanical Machines', wing: O, wall: '#9aa96d', ceiling: 'coffers', floor: 'slate', frame: 'black', model: 'calathea', de: 'Wo Wurzeln und Mechanik ineinandergreifen.', en: 'Where roots and mechanisms intertwine.' },
  { name: 'Ocean in the Attic', wing: O, wall: '#3c7389', ceiling: 'slots', floor: 'slate', frame: 'white', model: 'whale', de: 'Das Meer ist nach oben gezogen.', en: 'The sea has moved upstairs.' },
  { name: 'Architecture of Sleep', wing: O, wall: '#5d5080', ceiling: 'dark', floor: 'slate', frame: 'brass', de: 'Räume, aus Träumen gebaut.', en: 'Rooms built from dreams.' },
  { name: 'The Parliament of Birds', wing: O, wall: '#d8bd7f', ceiling: 'quad', floor: 'slate', frame: 'oak', de: 'Eine geflügelte Versammlung jenseits der Vernunft.', en: 'A winged assembly beyond reason.' },
  { name: 'Soft Time', wing: O, wall: '#d3999c', ceiling: 'laylight', floor: 'slate', frame: 'black', model: 'clock', de: 'Uhren ergeben sich dem Unmöglichen.', en: 'Clocks surrender to the impossible.' },
  { name: 'Celestial Domesticity', wing: O, wall: '#31456f', ceiling: 'dark', floor: 'slate', frame: 'brass', de: 'Das Universum richtet sich häuslich ein.', en: 'The universe makes itself at home.' },
  { name: 'Anatomy of Silence', wing: O, wall: '#d4d1c9', ceiling: 'slots', floor: 'slate', frame: 'black', model: 'bust', de: 'Die Stille nimmt eine unerwartete Form an.', en: 'Quiet takes an unexpected shape.' },
  { name: 'Desert of Forgotten Objects', wing: O, wall: '#cda06c', ceiling: 'coffers', floor: 'slate', frame: 'oak', model: 'horse', de: 'Verlorene Dinge finden ihre eigene Wüste.', en: 'Lost things find a desert of their own.' },
  { name: 'The Last Carnival', wing: O, wall: '#8c3f6b', ceiling: 'quad', floor: 'slate', frame: 'brass', model: 'wheel', de: 'Der Karneval, nachdem die Welt gegangen ist.', en: 'The carnival after the world has gone.' },
];
