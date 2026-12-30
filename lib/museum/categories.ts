// Shared with the 2D collection so browsing rooms does not build the 3D floor plan.
export interface CategoryMeta {
  id: number;
  name: string;
  description: string;
  accent: string;
  wing: 'helvetia' | 'oneiric';
  floor: 0 | 1; // 0 = Ground, 1 = Mezzanine
  salonIndex: number; // 0..4 within floor/wing
  labelPos: [number, number, number];
  labelNormal: [number, number, number];
  zoneCenter: [number, number, number];
}

export const CATEGORIES: CategoryMeta[] = [
  // Helvetia Ground Floor (0, 6, 1, 2, 3) -> West Wing y=0
  { id: 0, name: 'Glacial Dreams', description: 'Where the ice remembers a different Switzerland.', accent: '#587d91', wing: 'helvetia', floor: 0, salonIndex: 0, labelPos: [-27.0, 3.92, 13.76], labelNormal: [0, 0, -1], zoneCenter: [-26.5, 0, 7.5] },
  { id: 6, name: 'Clockwork Botanica', description: 'Where precision takes root and time blossoms.', accent: '#6e8861', wing: 'helvetia', floor: 0, salonIndex: 1, labelPos: [-44.9, 3.92, 13.76], labelNormal: [0, 0, -1], zoneCenter: [-45.0, 0, 6.5] },
  { id: 1, name: 'Bureaucratic Surrealism', description: 'The uncanny poetry of stamps, forms, and perfect order.', accent: '#a87357', wing: 'helvetia', floor: 0, salonIndex: 2, labelPos: [-53.76, 3.92, -12.2], labelNormal: [1, 0, 0], zoneCenter: [-48.0, 0, -11.5] },
  { id: 2, name: 'Alpine Night Trains', description: 'Journeys through the blue hour and beyond.', accent: '#526d91', wing: 'helvetia', floor: 0, salonIndex: 3, labelPos: [-44.7, 3.92, -27.76], labelNormal: [0, 0, 1], zoneCenter: [-45.0, 0, -22.5] },
  { id: 3, name: 'Cowbell Cosmos', description: 'Small alpine sounds, infinitely large universes.', accent: '#af9559', wing: 'helvetia', floor: 0, salonIndex: 4, labelPos: [-27.1, 3.92, -27.76], labelNormal: [0, 0, 1], zoneCenter: [-26.5, 0, -20.5] },

  // Helvetia Mezzanine (4, 5, 7, 8, 9) -> West Wing y=5.6
  { id: 4, name: 'Submerged Cantons', description: 'A country quietly dreaming beneath the surface.', accent: '#40877f', wing: 'helvetia', floor: 1, salonIndex: 0, labelPos: [-27.0, 9.52, 13.76], labelNormal: [0, 0, -1], zoneCenter: [-26.5, 5.6, 7.5] },
  { id: 5, name: 'Fondue Futures', description: 'Tomorrow, served at the melting point.', accent: '#ce9856', wing: 'helvetia', floor: 1, salonIndex: 1, labelPos: [-44.9, 9.52, 13.76], labelNormal: [0, 0, -1], zoneCenter: [-45.0, 5.6, 6.5] },
  { id: 7, name: 'The Swiss Absurd', description: 'Old mountain spirits find a new architecture.', accent: '#a07873', wing: 'helvetia', floor: 1, salonIndex: 2, labelPos: [-53.76, 9.52, -12.2], labelNormal: [1, 0, 0], zoneCenter: [-48.0, 5.6, -11.5] },
  { id: 8, name: 'Velvet Avalanches', description: 'The mountain unravels in folds of colour.', accent: '#a2758b', wing: 'helvetia', floor: 1, salonIndex: 3, labelPos: [-44.7, 9.52, -27.76], labelNormal: [0, 0, 1], zoneCenter: [-45.0, 5.6, -22.5] },
  { id: 9, name: 'Postcard Anomalies', description: 'Familiar places. Beautifully impossible circumstances.', accent: '#6893a0', wing: 'helvetia', floor: 1, salonIndex: 4, labelPos: [-27.1, 9.52, -27.76], labelNormal: [0, 0, 1], zoneCenter: [-26.5, 5.6, -20.5] },

  // Oneiric Ground Floor (10..14) -> East Wing y=0
  { id: 10, name: 'The Bureau of Impossible Weather', description: 'Weather that refuses to follow the rules.', accent: '#df794d', wing: 'oneiric', floor: 0, salonIndex: 0, labelPos: [27.0, 3.92, 13.76], labelNormal: [0, 0, -1], zoneCenter: [26.5, 0, 7.5] },
  { id: 11, name: 'Botanical Machines', description: 'Where roots and mechanisms intertwine.', accent: '#a9b878', wing: 'oneiric', floor: 0, salonIndex: 1, labelPos: [44.9, 3.92, 13.76], labelNormal: [0, 0, -1], zoneCenter: [45.0, 0, 6.5] },
  { id: 12, name: 'Ocean in the Attic', description: 'The sea has moved upstairs.', accent: '#70a6ba', wing: 'oneiric', floor: 0, salonIndex: 2, labelPos: [53.76, 3.92, -12.2], labelNormal: [-1, 0, 0], zoneCenter: [48.0, 0, -11.5] },
  { id: 13, name: 'Architecture of Sleep', description: 'Rooms built from dreams.', accent: '#ab94c3', wing: 'oneiric', floor: 0, salonIndex: 3, labelPos: [44.7, 3.92, -27.76], labelNormal: [0, 0, 1], zoneCenter: [45.0, 0, -22.5] },
  { id: 14, name: 'The Parliament of Birds', description: 'A winged assembly beyond reason.', accent: '#d2b674', wing: 'oneiric', floor: 0, salonIndex: 4, labelPos: [27.1, 3.92, -27.76], labelNormal: [0, 0, 1], zoneCenter: [26.5, 0, -20.5] },

  // Oneiric Mezzanine (15..19) -> East Wing y=5.6
  { id: 15, name: 'Soft Time', description: 'Clocks surrender to the impossible.', accent: '#d8959b', wing: 'oneiric', floor: 1, salonIndex: 0, labelPos: [27.0, 9.52, 13.76], labelNormal: [0, 0, -1], zoneCenter: [26.5, 5.6, 7.5] },
  { id: 16, name: 'Celestial Domesticity', description: 'The universe makes itself at home.', accent: '#8aa8db', wing: 'oneiric', floor: 1, salonIndex: 1, labelPos: [44.9, 9.52, 13.76], labelNormal: [0, 0, -1], zoneCenter: [45.0, 5.6, 6.5] },
  { id: 17, name: 'Anatomy of Silence', description: 'Quiet takes an unexpected shape.', accent: '#bcb9b1', wing: 'oneiric', floor: 1, salonIndex: 2, labelPos: [53.76, 9.52, -12.2], labelNormal: [-1, 0, 0], zoneCenter: [48.0, 5.6, -11.5] },
  { id: 18, name: 'Desert of Forgotten Objects', description: 'Lost things find a desert of their own.', accent: '#d3a471', wing: 'oneiric', floor: 1, salonIndex: 3, labelPos: [44.7, 9.52, -27.76], labelNormal: [0, 0, 1], zoneCenter: [45.0, 5.6, -22.5] },
  { id: 19, name: 'The Last Carnival', description: 'The carnival after the world has gone.', accent: '#c57eab', wing: 'oneiric', floor: 1, salonIndex: 4, labelPos: [27.1, 9.52, -27.76], labelNormal: [0, 0, 1], zoneCenter: [26.5, 5.6, -20.5] },
];

export const CATEGORY_MAP = new Map<number, CategoryMeta>(CATEGORIES.map((c) => [c.id, c]));
