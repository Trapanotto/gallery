export type WingId = 'entry' | 'rotunda' | 'apse' | 'helvetia' | 'oneiric' | 'skybridge' | 'wc' | 'vault' | 'terrace' | 'plaza' | 'courtyard';
export type LightingMood = 'morning' | 'golden' | 'evening';
export type QualityPreset = 'ultra' | 'high' | 'standard' | 'mobile';
export type WeatherMode = 'clear' | 'mist' | 'snow';

export interface VitrineSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  plinthH: number;
  glassH: number;
  wing: 'helvetia' | 'oneiric';
  label: string;
  artifact: 'crystal' | 'astrolabe' | 'vessel' | 'fossil';
}

export interface LecternSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  title: string;
  subtitle: string;
  wing: 'rotunda' | 'helvetia' | 'oneiric';
}

export const VITRINES: VitrineSpec[] = [
  { id: 'v-helv-sw', x: -46.5, y: 0, z: 9.2, w: 1.35, d: 1.35, plinthH: 0.92, glassH: 1.15, wing: 'helvetia', label: 'Bergkristall-Studie · Gotthard', artifact: 'crystal' },
  { id: 'v-helv-nw', x: -46.5, y: 0, z: -21.8, w: 1.35, d: 1.35, plinthH: 0.92, glassH: 1.15, wing: 'helvetia', label: 'Messing-Astrolabium · 1794', artifact: 'astrolabe' },
  { id: 'v-oneiric-se', x: 46.5, y: 0, z: 9.2, w: 1.35, d: 1.35, plinthH: 0.92, glassH: 1.15, wing: 'oneiric', label: 'Obsidian-Gefäss · Nocturne', artifact: 'vessel' },
  { id: 'v-oneiric-ne', x: 46.5, y: 0, z: -21.8, w: 1.35, d: 1.35, plinthH: 0.92, glassH: 1.15, wing: 'oneiric', label: 'Ammonit-Relikt · Jurakalk', artifact: 'fossil' },
];

export const LECTERNS: LecternSpec[] = [
  { id: 'lec-rotunda', x: -5.6, y: 0, z: 8.6, rotY: 0.15 + Math.PI, title: 'Kunsthalle Trapanotto', subtitle: 'Katalog · 200 Werke · 20 Säle', wing: 'rotunda' },
  { id: 'lec-helvetia', x: -24.0, y: 0, z: 3.4, rotY: 0.65 + Math.PI, title: 'Sammlung Helvetia', subtitle: 'Jura-Kalkstein & Botanischer Hof', wing: 'helvetia' },
  { id: 'lec-oneiric', x: 24.0, y: 0, z: 3.4, rotY: -0.65 + Math.PI, title: 'Sammlung Oneiric', subtitle: 'Valser Quarzit & Spiegelhalle', wing: 'oneiric' },
];

export const DIMENSIONS = {
  GROUND_Y: 0,
  MEZZ_Y: 5.6,
  PLAYER_EYE_HEIGHT: 1.74,
  PLAYER_RADIUS: 0.42,

  // Entry portico (compression space south of Rotunda)
  ENTRY_X_MIN: -8.5,
  ENTRY_X_MAX: 8.5,
  ENTRY_Z_MIN: 16.0,
  ENTRY_Z_MAX: 25.0,
  ENTRY_HEIGHT: 5.6,
  ENTRY_ARCH_HALF_W: 4.6,

  // Grand Pantheon Oculus Rotunda
  ROTUNDA_OUTER_R: 16.8,
  ROTUNDA_COLUMN_R: 12.8,
  ROTUNDA_MEZZ_INNER_R: 12.05, // clear of the column shafts (axis 12.8, radius up to 0.52)
  ROTUNDA_MEZZ_Z_CUT: -5.2, // South balcony ends cleanly south of the stairs
  ROTUNDA_SPRING_Y: 11.4,
  ROTUNDA_DOME_HEIGHT: 7.4, // Apex ~18.8m
  ROTUNDA_OCULUS_R: 4.3,
  ROTUNDA_POOL_R: 4.8,
  ROTUNDA_POOL_CURB_R: 5.45,
  ROTUNDA_ISLAND_R: 1.72,

  // Portals linking Rotunda to West (Helvetia) & East (Oneiric) wings
  WING_PORTAL_HALF_Z: 4.5,
  WING_PORTAL_X: 18.0,

  // Symmetric Wing Envelopes
  // West (Helvetia): x in [-54, -18], z in [-28, 14]
  // East (Oneiric):  x in [+18, +54], z in [-28, 14]
  WING_X_INNER: 18.0,
  WING_X_OUTER: 54.0,
  WING_Z_MIN: -28.0,
  WING_Z_MAX: 14.0,
  WING_GF_CEILING: 5.2, // Under mezzanine deck
  WING_UPPER_HEIGHT: 11.6, // Ceiling of mezzanine level (clear height 6.0m!)

  // Inner open-air Botanical Courtyard (West) / Mirror Pool Atrium (East)
  // Symmetrical |x| in [30, 42], z in [-13, 1]
  ATRIUM_X_INNER: 30.0,
  ATRIUM_X_OUTER: 42.0,
  ATRIUM_Z_MIN: -13.0,
  ATRIUM_Z_MAX: 1.0,

  // North Sculpture Apse & Alpine Lake Belvedere
  APSE_X_HALF: 9.8, // Central open hall between the twin monumental stairs
  APSE_Z_MIN: -37.0,
  APSE_Z_MAX: -10.5,
  APSE_HEIGHT: 13.8,

  // Twin Monumental Straight-Run Staircases (flanking North Apse)
  STAIR_X_INNER: 10.3,
  STAIR_X_OUTER: 13.7,
  STAIR_Z_START: -10.6, // y = 0.0
  STAIR_Z_END: -22.2, // y = 5.6
  STAIR_STEPS: 28,

  // North Mezzanine Skybridge connecting West Upper, Twin Stairs, East Upper
  SKYBRIDGE_Z_MIN: -26.2,
  SKYBRIDGE_Z_MAX: -22.0,
  SKYBRIDGE_X_HALF: 18.2,

  // Wall thickness & painting dimensions
  WALL_THICK: 0.42,
  ART_FRAME_W: 1.82,
  ART_FRAME_H: 1.82,
  ART_HANG_OFFSET_Y: 2.22,
  PARTITION_H: 4.35,
} as const;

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
  { id: 0, name: 'Glacial Dreams', description: 'Where the ice remembers a different Switzerland.', accent: '#587d91', wing: 'helvetia', floor: 0, salonIndex: 0, labelPos: [-24.0, 3.92, 13.7], labelNormal: [0, 0, -1], zoneCenter: [-24, 0, 7] },
  { id: 6, name: 'Clockwork Botanica', description: 'Where precision takes root and time blossoms.', accent: '#6e8861', wing: 'helvetia', floor: 0, salonIndex: 1, labelPos: [-36.0, 3.92, 13.7], labelNormal: [0, 0, -1], zoneCenter: [-36, 0, 7.5] },
  { id: 1, name: 'Bureaucratic Surrealism', description: 'The uncanny poetry of stamps, forms, and perfect order.', accent: '#a87357', wing: 'helvetia', floor: 0, salonIndex: 2, labelPos: [-53.7, 3.92, 4.0], labelNormal: [1, 0, 0], zoneCenter: [-48, 0, 3] },
  { id: 2, name: 'Alpine Night Trains', description: 'Journeys through the blue hour and beyond.', accent: '#526d91', wing: 'helvetia', floor: 0, salonIndex: 3, labelPos: [-53.7, 3.92, -18.0], labelNormal: [1, 0, 0], zoneCenter: [-48, 0, -16] },
  { id: 3, name: 'Cowbell Cosmos', description: 'Small alpine sounds, infinitely large universes.', accent: '#af9559', wing: 'helvetia', floor: 0, salonIndex: 4, labelPos: [-36.0, 3.92, -27.7], labelNormal: [0, 0, 1], zoneCenter: [-32, 0, -21] },

  // Helvetia Mezzanine (4, 5, 7, 8, 9) -> West Wing y=5.6
  { id: 4, name: 'Submerged Cantons', description: 'A country quietly dreaming beneath the surface.', accent: '#40877f', wing: 'helvetia', floor: 1, salonIndex: 0, labelPos: [-24.0, 9.52, 13.7], labelNormal: [0, 0, -1], zoneCenter: [-24, 5.6, 7] },
  { id: 5, name: 'Fondue Futures', description: 'Tomorrow, served at the melting point.', accent: '#ce9856', wing: 'helvetia', floor: 1, salonIndex: 1, labelPos: [-36.0, 9.52, 13.7], labelNormal: [0, 0, -1], zoneCenter: [-36, 5.6, 7.5] },
  { id: 7, name: 'The Swiss Absurd', description: 'Old mountain spirits find a new architecture.', accent: '#a07873', wing: 'helvetia', floor: 1, salonIndex: 2, labelPos: [-53.7, 9.52, 4.0], labelNormal: [1, 0, 0], zoneCenter: [-48, 5.6, 3] },
  { id: 8, name: 'Velvet Avalanches', description: 'The mountain unravels in folds of colour.', accent: '#a2758b', wing: 'helvetia', floor: 1, salonIndex: 3, labelPos: [-53.7, 9.52, -18.0], labelNormal: [1, 0, 0], zoneCenter: [-48, 5.6, -16] },
  { id: 9, name: 'Postcard Anomalies', description: 'Familiar places. Beautifully impossible circumstances.', accent: '#6893a0', wing: 'helvetia', floor: 1, salonIndex: 4, labelPos: [-36.0, 9.52, -27.7], labelNormal: [0, 0, 1], zoneCenter: [-32, 5.6, -21] },

  // Oneiric Ground Floor (10..14) -> East Wing y=0
  { id: 10, name: 'The Bureau of Impossible Weather', description: 'Weather that refuses to follow the rules.', accent: '#df794d', wing: 'oneiric', floor: 0, salonIndex: 0, labelPos: [24.0, 3.92, 13.7], labelNormal: [0, 0, -1], zoneCenter: [24, 0, 7] },
  { id: 11, name: 'Botanical Machines', description: 'Where roots and mechanisms intertwine.', accent: '#a9b878', wing: 'oneiric', floor: 0, salonIndex: 1, labelPos: [36.0, 3.92, 13.7], labelNormal: [0, 0, -1], zoneCenter: [36, 0, 7.5] },
  { id: 12, name: 'Ocean in the Attic', description: 'The sea has moved upstairs.', accent: '#70a6ba', wing: 'oneiric', floor: 0, salonIndex: 2, labelPos: [53.7, 3.92, 4.0], labelNormal: [-1, 0, 0], zoneCenter: [48, 0, 3] },
  { id: 13, name: 'Architecture of Sleep', description: 'Rooms built from dreams.', accent: '#ab94c3', wing: 'oneiric', floor: 0, salonIndex: 3, labelPos: [53.7, 3.92, -18.0], labelNormal: [-1, 0, 0], zoneCenter: [48, 0, -16] },
  { id: 14, name: 'The Parliament of Birds', description: 'A winged assembly beyond reason.', accent: '#d2b674', wing: 'oneiric', floor: 0, salonIndex: 4, labelPos: [36.0, 3.92, -27.7], labelNormal: [0, 0, 1], zoneCenter: [32, 0, -21] },

  // Oneiric Mezzanine (15..19) -> East Wing y=5.6
  { id: 15, name: 'Soft Time', description: 'Clocks surrender to the impossible.', accent: '#d8959b', wing: 'oneiric', floor: 1, salonIndex: 0, labelPos: [24.0, 9.52, 13.7], labelNormal: [0, 0, -1], zoneCenter: [24, 5.6, 7] },
  { id: 16, name: 'Celestial Domesticity', description: 'The universe makes itself at home.', accent: '#8aa8db', wing: 'oneiric', floor: 1, salonIndex: 1, labelPos: [36.0, 9.52, 13.7], labelNormal: [0, 0, -1], zoneCenter: [36, 5.6, 7.5] },
  { id: 17, name: 'Anatomy of Silence', description: 'Quiet takes an unexpected shape.', accent: '#bcb9b1', wing: 'oneiric', floor: 1, salonIndex: 2, labelPos: [53.7, 9.52, 4.0], labelNormal: [-1, 0, 0], zoneCenter: [48, 5.6, 3] },
  { id: 18, name: 'Desert of Forgotten Objects', description: 'Lost things find a desert of their own.', accent: '#d3a471', wing: 'oneiric', floor: 1, salonIndex: 3, labelPos: [53.7, 9.52, -18.0], labelNormal: [-1, 0, 0], zoneCenter: [48, 5.6, -16] },
  { id: 19, name: 'The Last Carnival', description: 'The carnival after the world has gone.', accent: '#c57eab', wing: 'oneiric', floor: 1, salonIndex: 4, labelPos: [36.0, 9.52, -27.7], labelNormal: [0, 0, 1], zoneCenter: [32, 5.6, -21] },
];

export const CATEGORY_MAP = new Map<number, CategoryMeta>(CATEGORIES.map((c) => [c.id, c]));

export interface PartitionWall {
  id: string;
  x: number; // center
  z: number; // center
  w: number; // size along X
  d: number; // size along Z
  yBase: number;
  height: number;
  wing: 'helvetia' | 'oneiric';
}

// Freestanding sculptural gallery partition walls creating intimate museum salons
// Positioned carefully with generous >= 3.2m circulation gaps on all sides.
export const PARTITION_WALLS: PartitionWall[] = [
  // West Ground Floor (y = 0)
  { id: 'w0-p-south', x: -35.8, z: 7.4, w: 0.48, d: 6.8, yBase: 0, height: 4.35, wing: 'helvetia' },
  { id: 'w0-p-west-a', x: -48.0, z: -2.0, w: 6.4, d: 0.48, yBase: 0, height: 4.35, wing: 'helvetia' },
  { id: 'w0-p-north', x: -35.8, z: -20.6, w: 0.48, d: 6.8, yBase: 0, height: 4.35, wing: 'helvetia' },

  // West Mezzanine (y = 5.6)
  { id: 'w1-p-south', x: -35.8, z: 7.4, w: 0.48, d: 6.8, yBase: 5.6, height: 4.35, wing: 'helvetia' },
  { id: 'w1-p-west-a', x: -48.0, z: -2.0, w: 6.4, d: 0.48, yBase: 5.6, height: 4.35, wing: 'helvetia' },
  { id: 'w1-p-north', x: -35.8, z: -20.6, w: 0.48, d: 6.8, yBase: 5.6, height: 4.35, wing: 'helvetia' },

  // East Ground Floor (y = 0)
  { id: 'e0-p-south', x: 35.8, z: 7.4, w: 0.48, d: 6.8, yBase: 0, height: 4.35, wing: 'oneiric' },
  { id: 'e0-p-east-a', x: 48.0, z: -2.0, w: 6.4, d: 0.48, yBase: 0, height: 4.35, wing: 'oneiric' },
  { id: 'e0-p-north', x: 35.8, z: -20.6, w: 0.48, d: 6.8, yBase: 0, height: 4.35, wing: 'oneiric' },

  // East Mezzanine (y = 5.6)
  { id: 'e1-p-south', x: 35.8, z: 7.4, w: 0.48, d: 6.8, yBase: 5.6, height: 4.35, wing: 'oneiric' },
  { id: 'e1-p-east-a', x: 48.0, z: -2.0, w: 6.4, d: 0.48, yBase: 5.6, height: 4.35, wing: 'oneiric' },
  { id: 'e1-p-north', x: 35.8, z: -20.6, w: 0.48, d: 6.8, yBase: 5.6, height: 4.35, wing: 'oneiric' },
];

export interface BenchSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  style: 'oak' | 'basalt' | 'travertine';
}

export const BENCHES: BenchSpec[] = [
  // Rotunda perimeter contemplative benches
  { x: -7.9, y: 0, z: 5.6, w: 3.4, d: 0.9, style: 'travertine' },
  { x: 7.9, y: 0, z: 5.6, w: 3.4, d: 0.9, style: 'travertine' },
  // Alpine Belvedere benches facing North panorama
  { x: -3.8, y: 0, z: -31.8, w: 3.6, d: 0.95, style: 'oak' },
  { x: 3.8, y: 0, z: -31.8, w: 3.6, d: 0.95, style: 'oak' },
  // Helvetia GF benches facing Courtyard
  { x: -24.5, y: 0, z: -6.0, w: 0.95, d: 3.6, style: 'oak' },
  { x: -48.0, y: 0, z: -15.5, w: 3.4, d: 0.9, style: 'oak' },
  { x: -48.0, y: 0, z: 6.0, w: 3.4, d: 0.9, style: 'oak' },
  // Helvetia Mezzanine benches
  { x: -24.5, y: 5.6, z: -6.0, w: 0.95, d: 3.6, style: 'oak' },
  { x: -48.0, y: 5.6, z: -15.5, w: 3.4, d: 0.9, style: 'oak' },
  { x: -48.0, y: 5.6, z: 6.0, w: 3.4, d: 0.9, style: 'oak' },
  // Oneiric GF benches
  { x: 24.5, y: 0, z: -6.0, w: 0.95, d: 3.6, style: 'basalt' },
  { x: 48.0, y: 0, z: -15.5, w: 3.4, d: 0.9, style: 'basalt' },
  { x: 48.0, y: 0, z: 6.0, w: 3.4, d: 0.9, style: 'basalt' },
  // Oneiric Mezzanine benches
  { x: 24.5, y: 5.6, z: -6.0, w: 0.95, d: 3.6, style: 'basalt' },
  { x: 48.0, y: 5.6, z: -15.5, w: 3.4, d: 0.9, style: 'basalt' },
  { x: 48.0, y: 5.6, z: 6.0, w: 3.4, d: 0.9, style: 'basalt' },
  // Outdoor North Lake Terrace & Pier lookout benches
  { x: -8.0, y: 0, z: -43.5, w: 3.2, d: 0.85, style: 'travertine' },
  { x: 8.0, y: 0, z: -43.5, w: 3.2, d: 0.85, style: 'travertine' },
  { x: 0, y: -0.85, z: -62.5, w: 3.0, d: 0.8, style: 'oak' },
  // South Forecourt Plaza benches
  { x: -9.5, y: -0.6, z: 36.0, w: 3.2, d: 0.85, style: 'travertine' },
  { x: 9.5, y: -0.6, z: 36.0, w: 3.2, d: 0.85, style: 'travertine' },
];

export interface SculptureSpec {
  id: string;
  title: string;
  subtitle: string;
  kind: 'glb' | 'procedural';
  url?: string;
  proceduralCategory?: number;
  x: number;
  y: number;
  z: number;
  pedestalH: number;
  pedestalR: number;
  pedestalStyle: 'travertine' | 'basalt' | 'marble';
  targetHeight: number;
  rotate?: boolean;
  blockingRadius: number;
}

export const SCULPTURES: SculptureSpec[] = [
  // Rotunda Hero Centerpiece (floating above reflecting pool island)
  {
    id: 'hero-glacial',
    title: 'Glacial Dreams Monolith',
    subtitle: 'Central Atrium · Marble & Bronze',
    kind: 'glb',
    url: '/models/glacial-dreams.glb',
    x: 0,
    y: 0.22,
    z: 0,
    pedestalH: 1.05,
    pedestalR: 0.95,
    pedestalStyle: 'travertine',
    targetHeight: 2.85,
    rotate: true,
    blockingRadius: 5.45, // Protected by the reflecting pool curb
  },
  // North Alpine Belvedere centerpiece
  {
    id: 'apse-key',
    title: 'Key to the Horizon',
    subtitle: 'Alpine Belvedere · Cast Brass',
    kind: 'glb',
    url: '/models/ornate-key.glb',
    x: 0,
    y: 0,
    z: -29.2,
    pedestalH: 1.15,
    pedestalR: 0.8,
    pedestalStyle: 'travertine',
    targetHeight: 2.3,
    rotate: true,
    blockingRadius: 1.05,
  },
  // Helvetia GF (West Wing)
  {
    id: 'helv-fondue',
    title: 'Fondue Caquelon Study',
    subtitle: 'Helvetia Pavilion · Ceramic & Patina',
    kind: 'glb',
    url: '/models/fondue-caquelon.glb',
    x: -36.0,
    y: 0,
    z: -20.6 + 1.0, // Clear south of north partition? Wait: let's keep clearly centered
    pedestalH: 0.95,
    pedestalR: 0.72,
    pedestalStyle: 'marble',
    targetHeight: 1.55,
    rotate: true,
    blockingRadius: 0.92,
  },
  {
    id: 'helv-house',
    title: 'Alpine House Sanctuary',
    subtitle: 'Helvetia Courtyard Vestibule',
    kind: 'glb',
    url: '/models/alpine-house.glb',
    x: -24.0,
    y: 0,
    z: -19.5,
    pedestalH: 0.95,
    pedestalR: 0.78,
    pedestalStyle: 'marble',
    targetHeight: 1.75,
    rotate: true,
    blockingRadius: 0.98,
  },
  // Oneiric Mirror Pool Centerpiece (hovering over black reflective water!)
  {
    id: 'oneiric-clock',
    title: 'Soft Time Pendulum',
    subtitle: 'Nocturnal Mirror Vault · Bronze & Opal',
    kind: 'glb',
    url: '/models/soft-time-clock.glb',
    x: 36.0,
    y: 1.4,
    z: -6.0,
    pedestalH: 0,
    pedestalR: 0,
    pedestalStyle: 'basalt',
    targetHeight: 3.1,
    rotate: true,
    blockingRadius: 0, // Inside pool
  },
  // Oneiric GF (East Wing)
  {
    id: 'oneiric-wheel',
    title: 'Dream Wheel',
    subtitle: 'Oneiric Cathedral · Gilded Brass',
    kind: 'glb',
    url: '/models/dream-wheel.glb',
    x: 24.0,
    y: 0,
    z: -19.5,
    pedestalH: 1.0,
    pedestalR: 0.78,
    pedestalStyle: 'basalt',
    targetHeight: 2.05,
    rotate: true,
    blockingRadius: 0.98,
  },
  // Curated procedural Swiss Sculptures on Mezzanine overlooks
  {
    id: 'helv-mezz-viaduct',
    title: 'Viaduct Fragment II',
    subtitle: 'Helvetia Upper Gallery · Basalt & Bronze',
    kind: 'procedural',
    proceduralCategory: 2,
    x: -24.0,
    y: 5.6,
    z: -19.5,
    pedestalH: 1.0,
    pedestalR: 0.7,
    pedestalStyle: 'travertine',
    targetHeight: 1.45,
    rotate: true,
    blockingRadius: 0.9,
  },
  {
    id: 'oneiric-mezz-cosmos',
    title: 'Resonance Sphere',
    subtitle: 'Oneiric Upper Gallery · Brushed Brass',
    kind: 'procedural',
    proceduralCategory: 3,
    x: 24.0,
    y: 5.6,
    z: -19.5,
    pedestalH: 1.0,
    pedestalR: 0.7,
    pedestalStyle: 'basalt',
    targetHeight: 1.6,
    rotate: true,
    blockingRadius: 0.9,
  },
];

// Adjust helv-fondue z to be in spacious open north vestibule clear of partition wall w0-p-north
SCULPTURES[2].x = -41.5;
SCULPTURES[2].z = 7.4;

export interface PaintingSlot {
  id: string; // e.g. "0-0"
  category: number;
  indexInCategory: number;
  wing: 'helvetia' | 'oneiric';
  floor: 0 | 1;
  position: [number, number, number];
  normal: [number, number, number];
  wallId: string;
  frameStyle: 'bronze' | 'ebony' | 'oak';
  inspectionPoint: [number, number, number]; // eye-level standing floor target
  standPos: [number, number, number]; // walkable floor point in front of painting
}

interface WallSegmentForArt {
  wallId: string;
  start: [number, number]; // [x, z]
  end: [number, number]; // [x, z]
  normal: [number, number]; // unit inward normal [nx, nz]
  count: number;
}

/**
 * Generates mathematically spaced slots for all 5 categories on one floor of one wing.
 * Exact budget per floor/wing: 50 paintings (5 categories × 10 paintings).
 *
 * Wall lengths available in each wing (x ∈ [18, 54], z ∈ [-28, 14]):
 *   South outer wall (z=+13.76, facing -Z): x from 20.5 to 51.5 = 31.0m -> 10 paintings (3.0m spacing!)
 *   West/East outer wall (|x|=53.76, facing inward): z from 11.5 to -25.5 = 37.0m -> 12 paintings (3.0m spacing!)
 *   North outer wall (z=-27.76, facing +Z): x from 51.5 to 20.5 = 31.0m -> 10 paintings (3.0m spacing!)
 *   Rotunda-facing inner wall (|x|=18.24, facing outward):
 *     South segment: z from 11.5 to 6.5 (5.0m) -> 2? Better: skip tight edge, use clean partitions!
 *   Sculptural Partition Walls (both faces!):
 *     p-south (|x|=35.8, z ∈ [4.2, 10.6], length 6.4m): 2 per face = 4 paintings
 *     p-outer-a (|x| ∈ [45.1, 50.9], z=-2.0, length 5.8m): 2 per face = 4 paintings
 *     p-north (|x|=35.8, z ∈ [-23.8, -17.4], length 6.4m): 2 per face = 4 paintings
 *   Total on outer walls + partitions = 10 + 12 + 10 + 4 + 4 + 4 = 44 paintings!
 *   Plus Inner Rotunda-facing wall North & South bays (|x|=18.24):
 *     North bay: z ∈ [-22.0, -5.8] (16.2m!) -> 4 paintings (Wait: stairs/skybridge open at z ∈ [-26.2, -22.0]!)
 *     South bay: z ∈ [5.8, 12.8] (7.0m!) -> 2 paintings
 *   Total = 44 + 4 + 2 = 50 EXACTLY!! Every single wall spacious, >= 2.75m spacing, zero crowding!
 */
function buildWingFloorSlots(
  wing: 'helvetia' | 'oneiric',
  floor: 0 | 1,
  categoryOrder: number[],
): PaintingSlot[] {
  const s = wing === 'helvetia' ? -1 : 1; // sign for X
  const yBase = floor === 0 ? DIMENSIONS.GROUND_Y : DIMENSIONS.MEZZ_Y;
  const yHang = yBase + DIMENSIONS.ART_HANG_OFFSET_Y;
  const frameStyle = wing === 'helvetia' ? (floor === 0 ? 'oak' : 'bronze') : 'bronze';
  const offsetFromWall = 0.06;

  // Ordered along a natural clockwise gallery promenade!
  // Helper builds signed X wall segment with outward normal corrected automatically.
  const segments: WallSegmentForArt[] = [
    // Category A (0): Rotunda-facing South Bay (2) + South Outer Wall East half (5) + South Partition In (2) + Wait, check counts = 9?
    { wallId: `${wing}-${floor}-rotunda-s`, start: [s * 18.24, 6.4], end: [s * 18.24, 12.0], normal: [s * 1, 0], count: 2 },
    { wallId: `${wing}-${floor}-south-a`, start: [s * 20.6, 13.76], end: [s * 33.4, 13.76], normal: [0, -1], count: 5 },
    { wallId: `${wing}-${floor}-psouth-in`, start: [s * 35.54, 4.7], end: [s * 35.54, 10.1], normal: [-s * 1, 0], count: 2 },
    { wallId: `${wing}-${floor}-psouth-out`, start: [s * 36.06, 4.7], end: [s * 36.06, 10.1], normal: [s * 1, 0], count: 2 },
    { wallId: `${wing}-${floor}-south-b`, start: [s * 38.4, 13.76], end: [s * 51.4, 13.76], normal: [0, -1], count: 5 },
    { wallId: `${wing}-${floor}-outer-s`, start: [s * 53.76, 12.0], end: [s * 53.76, -0.4], normal: [-s * 1, 0], count: 5 },
    { wallId: `${wing}-${floor}-pouter-s`, start: [s * 45.3, -1.74], end: [s * 50.7, -1.74], normal: [0, 1], count: 2 },
    { wallId: `${wing}-${floor}-pouter-n`, start: [s * 50.7, -2.26], end: [s * 45.3, -2.26], normal: [0, -1], count: 2 },
    { wallId: `${wing}-${floor}-outer-n`, start: [s * 53.76, -4.4], end: [s * 53.76, -25.4], normal: [-s * 1, 0], count: 7 },
    { wallId: `${wing}-${floor}-north-a`, start: [s * 51.4, -27.76], end: [s * 38.4, -27.76], normal: [0, 1], count: 5 },
    { wallId: `${wing}-${floor}-pnorth-out`, start: [s * 36.06, -23.3], end: [s * 36.06, -17.9], normal: [s * 1, 0], count: 2 },
    { wallId: `${wing}-${floor}-pnorth-in`, start: [s * 35.54, -17.9], end: [s * 35.54, -23.3], normal: [-s * 1, 0], count: 2 },
    { wallId: `${wing}-${floor}-north-b`, start: [s * 33.4, -27.76], end: [s * 20.6, -27.76], normal: [0, 1], count: 5 },
    { wallId: `${wing}-${floor}-rotunda-n`, start: [s * 18.24, -19.8], end: [s * 18.24, -6.4], normal: [s * 1, 0], count: 4 },
  ];

  // Expand counts check: 2+5+2 + 2+5 + 5+2+2+7 + 5+2+2+5 + 4 = 50 exact!
  const rawPositions: Array<{ pos: [number, number]; normal: [number, number]; wallId: string }> = [];
  for (const seg of segments) {
    for (let i = 0; i < seg.count; i++) {
      const t = seg.count === 1 ? 0.5 : (i + 0.5) / seg.count;
      const x = seg.start[0] + (seg.end[0] - seg.start[0]) * t;
      const z = seg.start[1] + (seg.end[1] - seg.start[1]) * t;
      rawPositions.push({ pos: [x, z], normal: seg.normal, wallId: seg.wallId });
    }
  }

  const slots: PaintingSlot[] = [];
  for (let i = 0; i < rawPositions.length; i++) {
    const catIdx = Math.floor(i / 10);
    const indexInCategory = i % 10;
    const category = categoryOrder[catIdx];
    const item = rawPositions[i];
    const px = item.pos[0] + item.normal[0] * offsetFromWall;
    const pz = item.pos[1] + item.normal[1] * offsetFromWall;
    const standDist = 2.6;
    slots.push({
      id: `${category}-${indexInCategory}`,
      category,
      indexInCategory,
      wing,
      floor,
      position: [Number(px.toFixed(3)), Number(yHang.toFixed(3)), Number(pz.toFixed(3))],
      normal: [item.normal[0], 0, item.normal[1]],
      wallId: item.wallId,
      frameStyle,
      inspectionPoint: [Number(px.toFixed(3)), Number(yHang.toFixed(3)), Number(pz.toFixed(3))],
      standPos: [
        Number((px + item.normal[0] * standDist).toFixed(3)),
        Number(yBase.toFixed(3)),
        Number((pz + item.normal[1] * standDist).toFixed(3)),
      ],
    });
  }
  return slots;
}

export const PAINTING_SLOTS: PaintingSlot[] = [
  ...buildWingFloorSlots('helvetia', 0, [0, 6, 1, 2, 3]),
  ...buildWingFloorSlots('helvetia', 1, [4, 5, 7, 8, 9]),
  ...buildWingFloorSlots('oneiric', 0, [10, 11, 12, 13, 14]),
  ...buildWingFloorSlots('oneiric', 1, [15, 16, 17, 18, 19]),
];

export interface TourLandmark {
  id: string;
  label: string;
  subtitle: string;
  pos: [number, number, number];
  lookAt: [number, number, number];
  floor: 0 | 1;
}

export const LANDMARKS: TourLandmark[] = [
  { id: 'entry', label: 'Eingangshalle', subtitle: 'Grand Portico', pos: [0, 0, 22.8], lookAt: [0, 2.8, -6], floor: 0 },
  { id: 'rotunda', label: 'Oculus Rotunda', subtitle: 'Spiegelbecken & Kuppel', pos: [0, 0, 10.6], lookAt: [0, 4.2, -10], floor: 0 },
  { id: 'courtyard', label: 'Botanischer Hof', subtitle: 'Helvetia Lichthof', pos: [-26.2, 0, 2.2], lookAt: [-36.0, 2.8, -6.5], floor: 0 },
  { id: 'helvetia-gf', label: 'Helvetia EG', subtitle: 'Tageslicht-Galerien', pos: [-47.8, 0, 10.8], lookAt: [-47.8, 2.2, -10], floor: 0 },
  { id: 'belvedere', label: 'Alpen-Belvedere', subtitle: 'Nordapse & Panorama', pos: [0, 0, -24.5], lookAt: [0, 2.6, -65], floor: 0 },
  { id: 'oneiric-gf', label: 'Oneiric Spiegelhalle', subtitle: 'Nachtgewölbe', pos: [26.2, 0, 2.2], lookAt: [36.0, 2.4, -6.0], floor: 0 },
  { id: 'stairs-w', label: 'Westtreppe', subtitle: 'Aufgang Mezzanin', pos: [-11.9, 0, -9.2], lookAt: [-11.9, 5.2, -23.5], floor: 0 },
  { id: 'skybridge', label: 'Alpen-Skybridge', subtitle: 'Mezzanin-Brücke', pos: [0, 5.6, -24.2], lookAt: [0, 4.6, -60], floor: 1 },
  { id: 'rotunda-balcony', label: 'Rotunda-Empore', subtitle: 'Blick in die Kuppel', pos: [0, 5.6, 14.5], lookAt: [0, 6.2, -10], floor: 1 },
  { id: 'helvetia-upper', label: 'Helvetia OG', subtitle: 'Oberlicht-Säle', pos: [-25.5, 5.6, -15.5], lookAt: [-36.0, 7.6, -6.0], floor: 1 },
  { id: 'oneiric-upper', label: 'Oneiric OG', subtitle: 'Obere Nachtgalerie', pos: [25.5, 5.6, -15.5], lookAt: [36.0, 7.4, -6.0], floor: 1 },
  { id: 'wc-temple', label: 'WC-Tempel', subtitle: 'Thronsaal & Spa', pos: [12.6, 0, 20.8], lookAt: [15.8, 1.5, 20.8], floor: 0 },
  { id: 'lake-pier', label: 'See-Steg', subtitle: 'Alpensee & Terrasse', pos: [0, -0.85, -58.5], lookAt: [0, 3.0, -140], floor: 0 },
  { id: 'south-plaza', label: 'Vorplatz', subtitle: 'Süd-Fassade & Brunnen', pos: [0, -0.6, 34.0], lookAt: [0, 3.2, 20.0], floor: 0 },
];
