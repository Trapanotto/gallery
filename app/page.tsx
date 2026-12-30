'use client';
import { useEffect, useLayoutEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Camera,
  ChevronDown,
  ChevronUp,
  CloudFog,
  CloudSun,
  Compass,
  Download,
  Feather,
  Frame,
  Map as MapIcon,
  Play,
  Search,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Square,
  Sun,
  Sunset,
  Moon,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CollectionFilters, useCollection, WorkInfo } from '@/components/collection';
import { MuseumDialog } from '@/components/museum-dialog';
import { galleryHref, StartupFallback } from '@/components/startup-fallback';
import { createHudPosition, mapFloor, type HudPosition } from '@/lib/museum/hud-position';
import { AnalogStick } from '@/components/analog-stick';
import {
  BENCHES,
  CATEGORIES,
  DIMENSIONS,
  LANDMARKS,
  PAINTING_SLOTS,
  type LightingMood,
  type QualityPreset,
  type TourLandmark,
  type WeatherMode,
} from '@/lib/museum/architecture-spec';
import { SWIM_FLOOR_Y, getCurrentZone, getFloorHeight, getSurfaceType, getTerrainHeight, inOpenLake, isSwimming, resolveMovement, setNavigationHeightField, settleJumpLanding, type ZoneInfo } from '@/lib/museum/navigation';
import { createMaterialLibrary } from '@/lib/museum/materials';
import { DetailWork } from '@/lib/museum/detail-work';
import { createAlpineEnvironment } from '@/lib/museum/environment';
import { loadHeightField } from '@/lib/museum/landscape';
import { GuestBook } from '@/components/guest-book';
import { readGuestBook } from '@/lib/museum/guest-book';
import type { Depot } from '@/lib/museum/depot';
import { DEPOT, LIFT, LIFT_ABOVE, PARTITION, RACK, depotAt, isBelow } from '@/lib/museum/depot-spec';
import type { Cabinet } from '@/lib/museum/cabinet';
import { CABINET, DOOR as CABINET_DOOR_SPEC, cabinetAt } from '@/lib/museum/cabinet-spec';
import { WALL_COLOURS, cabinetFromLink, emptyCabinet, readCabinet, saveCabinet, toggleWork, type CabinetState } from '@/lib/museum/cabinet-store';
import { CabinetPanel } from '@/components/cabinet-panel';
import { Stamp, TrailHud, TrailPanel } from '@/components/trail-card';
import { clearTrail, readTrail, saveTrail, stamp, stampsOn, trailOf, type TrailState } from '@/lib/museum/trails';
import { ISLAND, PAVILION_BENCHES } from '@/lib/museum/pavilion-spec';
import { buildMuseumArchitecture } from '@/lib/museum/builder';
import { collectPickables } from '@/lib/museum/art-picking';
import { buildArtworksAndSculptures, loadArtManifest, type ArtItem } from '@/lib/museum/artworks';
import { createLightingSystem, type PhotoParams, type AAAPipelineStats } from '@/lib/museum/lighting';
import { createMuseumAudio } from '@/lib/museum/audio';
import { FrameBudget, renderRatio } from '@/lib/museum/frame-budget';
import { TIER_PROFILES, QUALITY_ORDER, detectBrowserQualityPreset } from '@/lib/museum/device-profile';
import { assetUrl } from '@/lib/assets';
import { installFastLights } from '@/lib/museum/fast-lights';
import { installSceneWatch } from '@/lib/museum/still-matrices';
import { textures } from '@/lib/museum/texture-stream';
import { updateModels, resetModels } from '@/lib/museum/ph-models';

installFastLights();
installSceneWatch();

declare global {
  interface Window {
    __MUSEUM_DEBUG__?: {
      enter: () => void;
      lift: (down: boolean) => Promise<void>;
      setCamera: (pos: [number, number, number], lookAt: [number, number, number]) => void;
      setPlayer: (pos: [number, number, number], lookAt?: [number, number, number]) => void;
      setMood: (mood: LightingMood) => void;
      setWeather: (mode: WeatherMode) => void;
      setQuality: (q: QualityPreset) => void;
      setMinimap: (open: boolean, floor?: -1 | 0 | 1) => void;
      setSearchOpen: (open: boolean) => void;
      setCornerMinimap: (visible: boolean) => void;
      setPhotoMode: (open: boolean, params?: Partial<PhotoParams>) => void;
      openArtwork: (id: string) => void;
      closeArtwork: () => void;
      openCatalog: (id: string) => void;
      closeCatalog: () => void;
      interact: (id: string) => void;
      jump: () => void;
      setCrouch: (on: boolean) => void;
      setFlying: (on: boolean) => void;
      stepPlayer: () => void;
      stepTime: (dt: number) => void;
      renderNow: () => void;
      showAmbientOcclusion: (on: boolean) => void;
      getAAAPipelineStats: () => AAAPipelineStats | null;
      getStats: () => {
        pos: [number, number, number];
        yaw: number;
        pitch: number;
        zone: ZoneInfo;
        mood: LightingMood;
        weather: WeatherMode;
        quality: QualityPreset;
        ready: boolean;
        entered: boolean;
        touring: boolean;
        flying: boolean;
        loadMs: number;
        pointerLocked: boolean;
        sceneFrames: number;
        drawCalls: number;
        triangles: number;
        loadedArt: { thumbs: number; full: number; total: number; waiting: number; failed: number; lastError: string };
      };
    };
  }
}

const CATALOG_ID_MAP: Record<string, number> = {
  architecture: 0,
  rotunda: 1,
  helvetia: 2,
  oneiric: 3,
  park: 4,
};

const CATALOG_SPREADS: Array<{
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

const TOUR_WAYPOINTS: Array<{ pos: [number, number, number]; look: [number, number, number] }> = [
  { pos: [0, 1.74, 22.8], look: [0, 3.2, -12] },
  { pos: [0, 1.9, 10.6], look: [0, 5.2, -8] },
  { pos: [-8.2, 1.9, 6.2], look: [0, 2.2, 0] },
  { pos: [-24.8, 1.74, 1.8], look: [-36, 3.0, -6.2] },
  { pos: [-47.8, 1.74, 6.5], look: [-47.8, 2.2, -16] },
  { pos: [-11.9, 1.74, -10.5], look: [-11.9, 5.0, -24] },
  { pos: [-11.9, 7.34, -22.5], look: [0, 5.2, -62] },
  { pos: [0, 7.34, -24.2], look: [0, 4.4, -75] },
  { pos: [25.0, 7.34, -12.5], look: [36.0, 5.6, -6.0] },
  { pos: [25.0, 1.74, 3.2], look: [36.0, 2.8, -6.0] },
  { pos: [0, 1.74, -24.8], look: [0, 3.0, -75] },
];

/** Canvas signs are painted once, so the web fonts must be there first (but never hold up the visit). */
async function museumFonts(): Promise<void> {
  const deadline = performance.now() + 2500;
  // The stylesheet itself arrives asynchronously
  while (document.fonts.size === 0 && performance.now() < deadline) await new Promise((r) => setTimeout(r, 30));
  const faces = ['500 40px "Cormorant Garamond"', '600 40px "Cormorant Garamond"', '400 20px Inter', '500 20px Inter', '600 20px Inter'];
  await Promise.race([
    Promise.all(faces.map((face) => document.fonts.load(face, 'KUNSTHALLE Trapanotto äöü'))),
    new Promise((r) => setTimeout(r, Math.max(0, deadline - performance.now()))),
  ]).catch(() => {});
}

const SEATS = [...BENCHES, ...PAVILION_BENCHES];

const recoveryKey = 'kunsthalle.walking-position';

function resumeWalk() {
  try {
    const saved = sessionStorage.getItem(recoveryKey);
    if (!saved) return;
    sessionStorage.removeItem(recoveryKey);
    const values = JSON.parse(saved);
    if (!Array.isArray(values) || values.length !== 6 || !values.every(Number.isFinite)) return;
    const [x, y, z, yaw, pitch, time] = values;
    if (Date.now() - time > 10 * 60_000 || Math.abs(x) > 500 || Math.abs(z) > 500) return;
    const floor = getFloorHeight(x, z, y, DIMENSIONS.PLAYER_RADIUS, { vaultOpen: false, wcOpen: false });
    if (floor === null || Math.abs(floor - y) > 0.5) return;
    return { x, y: floor, z, yaw, pitch };
  } catch {
    // Storage can be unavailable in a private tab. The entrance is always safe.
    return;
  }
}

const mapX = (wx: number) => (wx + 56) * 4;
const mapY = (wz: number) => (wz + 40) * 4;
const ISLAND_MAP_Y = -112;
const mapRadarX = (wx: number) => Math.max(10, Math.min(438, mapX(wx)));
const mapRadarY = (wz: number) =>
  wz >= -63.5 ? Math.min(344, mapY(wz)) : -94 - ((-63.5 - Math.max(-124, wz)) / (112 - 63.5)) * 18;

function PlayerMarker({ position, below, compact = false }: { position: HudPosition; below: boolean; compact?: boolean }) {
  const { x, z, yaw } = useSyncExternalStore(position.subscribe, position.snapshot);
  const scale = below ? (compact ? ' scale(0.45)' : ' scale(0.48)') : '';
  return (
    <g transform={`translate(${below ? mapX(x) : mapRadarX(x)}, ${below ? mapY(z) : mapRadarY(z)}) rotate(${(-yaw * 180) / Math.PI})${scale}`}>
      {compact ? <>
        <path d="M 0 0 L -24 -42 A 48 48 0 0 1 24 -42 Z" fill="rgba(201,75,56,0.28)" />
        <polygon points="0,-13 7,8 0,4 -7,8" fill="#d44a35" stroke="#fff" strokeWidth="1.8" />
      </> : <polygon points="0,-10 5,6 0,3 -5,6" fill="#c94b38" stroke="#fff" strokeWidth="1" />}
    </g>
  );
}

export default function Museum() {
  const [error, setError] = useState('');
  return error ? <StartupFallback message={error} /> : <MuseumScene setError={setError} />;
}

function MuseumScene({ setError }: { setError: (message: string) => void }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState(10);
  const [loadStage, setLoadStage] = useState('Galerie wird vorbereitet');
  const [entered, setEntered] = useState(false);
  const [mood, setMood] = useState<LightingMood>('morning');
  const [weather, setWeather] = useState<WeatherMode>('clear');
  const [quality, setQuality] = useState<QualityPreset>('high');
  const [audioOn, setAudioOn] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [showLockHint, setShowLockHint] = useState(true);
  const [vaultFound, setVaultFound] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [lift, setLift] = useState<{ shut: boolean; down: boolean } | null>(null);
  const [guestOpen, setGuestOpen] = useState(false);
  const [cabinetOpen, setCabinetOpen] = useState(false);
  const [trailOpen, setTrailOpen] = useState(false);
  const [trail, setTrail] = useState<TrailState>({ active: null, stamps: {} });
  const [freshStamp, setFreshStamp] = useState<string | null>(null);
  const trailRef = useRef(trail);
  const applyTrail = useCallback((next: TrailState) => { trailRef.current = saveTrail(next); setTrail(next); }, []);
  useEffect(() => { trailRef.current = readTrail(); setTrail(trailRef.current); }, []);
  const [shareSeen, setShareSeen] = useState(false);
  const [cabinet, setCabinet] = useState<CabinetState>(emptyCabinet);
  /** A hang that came with a link; it never replaces one's own unasked. */
  const [guestCabinet, setGuestCabinet] = useState<CabinetState | null>(null);
  const invitedRef = useRef(false);
  const cabinetRef = useRef<{ own: CabinetState; guest: CabinetState | null }>({ own: emptyCabinet(), guest: null });
  const guestBookRef = useRef<(entries: ReturnType<typeof readGuestBook>) => void>(() => {});
  const [catalogSpread, setCatalogSpread] = useState<number | null>(null);
  const [cornerMapVisible, setCornerMapVisible] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 640 : true));
  const [inBoatActive, setInBoatActive] = useState(false);
  const [telescopeActive, setTelescopeActive] = useState(false);
  const [sittingActive, setSittingActive] = useState(false);
  const [crouchingActive, setCrouchingActive] = useState(false);
  const [flyingActive, setFlyingActive] = useState(false);
  const [activePrompt, setActivePrompt] = useState<{ title: string; subtitle: string; cta: string; kind: 'art' | 'obj' | 'bench' } | null>(null);
  const [photoMode, setPhotoMode] = useState(false);
  const [photoParams, setPhotoParams] = useState<PhotoParams>({
    dofEnabled: false,
    focus: 8.5,
    aperture: 0.0008,
    exposure: 1.0,
    fov: 58,
  });
  const [zone, setZone] = useState<ZoneInfo>({
    id: 'entry',
    wing: 'entry',
    title: 'Eingangshalle',
    subtitle: 'Kunsthalle Trapanotto',
    floor: 0,
  });
  const [nearbyArt, setNearbyArt] = useState<ArtItem | null>(null);
  const [selectedArt, setSelectedArt] = useState<ArtItem | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [orderedArt, setOrderedArt] = useState<ArtItem[]>([]);
  const collection = useCollection(orderedArt);
  const { en, results, filters } = collection;
  const searchGrid = useRef<HTMLDivElement>(null);
  // Reset the scroll position without remounting the surviving thumbnails on every keystroke.
  useLayoutEffect(() => {
    if (searchGrid.current) searchGrid.current.scrollTop = 0;
  }, [filters]);
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [minimapFloor, setMinimapFloor] = useState<-1 | 0 | 1>(0);
  const [tourActive, setTourActive] = useState(false);
  const [hudPosition] = useState(createHudPosition);
  const activeFloor = useSyncExternalStore(hudPosition.subscribe, () => mapFloor(hudPosition.snapshot(), flyingActive));

  const stateRef = useRef({
    entered: false,
    inspecting: false,
    minimap: false,
    search: false,
    catalogOpen: false,
    photoMode: false,
    tour: false,
    tourT: 0,
    simTime: 0,
    loadMs: 0,
    manualCam: false,
    playerX: 0,
    playerY: 0,
    playerZ: 22.8,
    yaw: 0,
    pitch: 0.04,
    jumpOffset: 0,
    jumpVel: 0,
    crouching: false,
    flying: false,
    flyVelX: 0,
    flyVelY: 0,
    flyVelZ: 0,
    eyeHeight: DIMENSIONS.PLAYER_EYE_HEIGHT as number,
    sitting: null as null | { x: number; y: number; z: number; yaw: number },
    inBoat: false,
    telescope: false,
    telescopeBaseYaw: 0,
    strafeTilt: 0,
    keys: new Set<string>(),
    stickMove: { x: 0, y: 0 },
    stickLook: { x: 0, y: 0 },
    dragging: false,
    dragDist: 0,
    lastMouseX: 0,
    lastMouseY: 0,
    headBobPhase: 0,
    lastStepHalf: 0,
    mood: 'morning' as LightingMood,
    weather: 'clear' as WeatherMode,
    quality: 'high' as QualityPreset,
    userSelectedQuality: false,
    currentZoneId: 'entry',
    nearbyArtId: null as string | null,
    nearbyInteractId: null as string | null,
    nearbyBenchIdx: null as number | null,
    promptKey: '',
  });

  const actionsRef = useRef<{
    setMood?: (m: LightingMood) => void;
    setWeather?: (w: WeatherMode) => void;
    setQuality?: (q: QualityPreset) => void;
    setPhotoParams?: (p: Partial<PhotoParams>) => void;
    toggleAudio?: () => void;
    requestLock?: () => void;
    interactById?: (id: string) => void;
    clearPrompt?: () => void;
    teleport?: (pos: [number, number, number], lookAt?: [number, number, number]) => void;
    teleportToLandmark?: (lm: TourLandmark) => void;
    openArtById?: (id: string) => void;
    openCatalogById?: (id: string) => void;
    closeCatalog?: () => void;
    exitPosture?: () => void;
    toggleFlight?: (force?: boolean) => void;
    showCabinet?: () => void;
    openCabinet?: () => void;
    openTrails?: () => void;
    stampSound?: () => void;
    visitCabinet?: () => void;
    turnCatalog?: (dir: number) => void;
    capturePhoto?: () => void;
    renderNow?: () => void;
  }>({});

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4200);
  }, []);

  const applyCabinet = useCallback((own: CabinetState, guest: CabinetState | null = null) => {
    const saved = saveCabinet(own);
    cabinetRef.current = { own: saved, guest };
    setCabinet(saved);
    setGuestCabinet(guest);
    invitedRef.current = !!guest;
    actionsRef.current.showCabinet?.();
  }, []);
  useEffect(() => {
    const own = readCabinet(), guest = cabinetFromLink(window.location.search);
    cabinetRef.current = { own, guest };
    setCabinet(own);
    setGuestCabinet(guest);
    invitedRef.current = !!guest;
  }, []);

  const applyWeather = useCallback((nextW: WeatherMode) => {
    stateRef.current.weather = nextW;
    setWeather(nextW);
    actionsRef.current.setWeather?.(nextW);
  }, []);

  const cycleWeather = useCallback(() => {
    const order: WeatherMode[] = ['clear', 'mist', 'snow'];
    applyWeather(order[(order.indexOf(stateRef.current.weather) + 1) % order.length]);
  }, [applyWeather]);

  const applyMood = useCallback((nextMood: LightingMood) => {
    stateRef.current.mood = nextMood;
    setMood(nextMood);
    actionsRef.current.setMood?.(nextMood);
  }, []);

  const cycleMood = useCallback(() => {
    const order: LightingMood[] = ['morning', 'golden', 'evening'];
    const idx = order.indexOf(stateRef.current.mood);
    applyMood(order[(idx + 1) % order.length]);
  }, [applyMood]);

  const applyQuality = useCallback((nextQ: QualityPreset, manual = true) => {
    stateRef.current.quality = nextQ;
    if (manual) stateRef.current.userSelectedQuality = true;
    setQuality(nextQ);
    actionsRef.current.setQuality?.(nextQ);
  }, []);

  const cycleQuality = useCallback(() => {
    const idx = QUALITY_ORDER.indexOf(stateRef.current.quality);
    applyQuality(QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length], true);
  }, [applyQuality]);

  const updatePhotoParams = useCallback((patch: Partial<PhotoParams>) => {
    setPhotoParams((prev) => {
      const next = { ...prev, ...patch };
      actionsRef.current.setPhotoParams?.(patch);
      return next;
    });
  }, []);

  const togglePhotoMode = useCallback((force?: boolean) => {
    const next = force !== undefined ? force : !stateRef.current.photoMode;
    stateRef.current.photoMode = next;
    setPhotoMode(next);
    if (next) {
      actionsRef.current.clearPrompt?.();
      if (document.pointerLockElement) document.exitPointerLock?.();
    }
    if (!next) {
      updatePhotoParams({ dofEnabled: false, fov: 58, exposure: 1.0 });
    }
  }, [updatePhotoParams]);

  const stampVisitedArtwork = useCallback((art: ArtItem) => {
    const stamped = stamp(trailRef.current, art.id, new Date());
    setFreshStamp(stamped ? art.id : null);
    if (stamped) { applyTrail(stamped); actionsRef.current.stampSound?.(); }
    setVisited((prev) => {
      if (prev.has(art.id)) return prev;
      const next = new Set(prev);
      next.add(art.id);
      return next;
    });
  }, [applyTrail]);

  const openArtwork = useCallback((art: ArtItem) => {
    stateRef.current.inspecting = true;
    stateRef.current.keys.clear();
    actionsRef.current.clearPrompt?.();
    if (document.pointerLockElement) document.exitPointerLock?.();
    setSelectedArt(art);
    setZoomed(false);
    stampVisitedArtwork(art);
  }, [stampVisitedArtwork]);

  // A 3D link is consumed on entry. Closing it must not reopen it on reload.
  const closeArtwork = useCallback(() => {
    const url = new URL(location.href);
    if (url.searchParams.has('work')) {
      url.searchParams.delete('work');
      history.replaceState(history.state, '', url);
    }
    stateRef.current.inspecting = false;
    setSelectedArt(null);
    setZoomed(false);
  }, []);

  const sequence = selectedArt && results.length > 1 && results.some(a => a.id === selectedArt.id) ? results : orderedArt;
  const changeArtworkRef = useRef<(dir: number) => void>(() => {});
  const changeArtwork = useCallback(
    (dir: number) => {
      if (!selectedArt || !sequence.length) return;
      const idx = sequence.findIndex((a) => a.id === selectedArt.id);
      if (idx < 0) return;
      const next = sequence[(idx + dir + sequence.length) % sequence.length];
      setSelectedArt(next);
      setZoomed(false);
      stampVisitedArtwork(next);
    },
    [selectedArt, sequence, stampVisitedArtwork],
  );
  useEffect(() => {
    changeArtworkRef.current = changeArtwork;
  }, [changeArtwork]);

  const enterMuseum = useCallback(() => {
    stateRef.current.entered = true;
    stateRef.current.manualCam = false;
    setEntered(true);
    setMinimapOpen(false);
    setSearchOpen(false);
    stateRef.current.minimap = false;
    stateRef.current.search = false;
    const walk = resumeWalk();
    const destination = new URLSearchParams(location.search).get('work');
    const slot = destination && PAINTING_SLOTS.find(p => p.id === destination);
    if (slot) {
      actionsRef.current.teleport?.(slot.standPos, slot.inspectionPoint);
      actionsRef.current.openArtById?.(slot.id);
      return;
    }
    if (walk) {
      const { x, y, z, yaw, pitch } = walk;
      actionsRef.current.teleportToLandmark?.({
        id: 'resume', label: 'Letzter Standort', subtitle: '', floor: isBelow(y) ? -1 : y >= 5 ? 1 : 0,
        pos: [x, y, z],
        lookAt: [x - Math.sin(yaw), y + DIMENSIONS.PLAYER_EYE_HEIGHT + Math.tan(pitch), z - Math.cos(yaw)],
      });
    }
    // Someone who came by a shared link needs the mouse to accept the invitation
    if (!invitedRef.current) actionsRef.current.requestLock?.();
  }, []);

  useEffect(() => {
    const boot = document.getElementById('boot');
    if (!boot) return;
    if (ready || !boot.querySelector('figure')) {
      const focused = boot.contains(document.activeElement);
      boot.remove();
      document.getElementById('root')!.inert = false;
      if (focused) document.querySelector<HTMLButtonElement>('.kh-welcome .kh-enter-btn')?.focus();
      return;
    }
    boot.dataset.scene = 'true';
    boot.querySelector('i')!.style.transform = `scaleX(${loadProgress / 100})`;
    boot.querySelector('span')!.textContent = `${loadProgress} %`;
    boot.querySelector('[role="progressbar"]')!.setAttribute('aria-valuenow', String(loadProgress));
  }, [ready, loadProgress]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;
    let disposed = false;

    let renderer: THREE.WebGLRenderer;
    try {
      // Three requests WebGL 2 here. A separate probe canvas would allocate a second context.
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
    } catch (cause) {
      console.error(cause);
      setError('Die 3D-Ansicht benötigt WebGL 2. Prüfe die Grafikbeschleunigung im Browser oder öffne die Sammlung direkt hier.');
      return;
    }
    renderer.info.autoReset = false;
    // Reading program logs forces a synchronous link and defeats parallel compilation.
    renderer.debug.checkShaderErrors = import.meta.env.DEV;
    const detectedQuality = detectBrowserQualityPreset(renderer);
    const budget = new FrameBudget();
    renderer.setPixelRatio(renderRatio(detectedQuality, host.clientWidth, host.clientHeight, window.devicePixelRatio));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute('aria-label', '3D-Rundgang, mit WASD oder Pfeiltasten bewegen');
    host.appendChild(renderer.domElement);

    const requestLock = () => {
      if (window.matchMedia('(pointer: coarse)').matches) return;
      try {
        const res = renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {}
    };
    actionsRef.current.requestLock = requestLock;

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === renderer.domElement;
      if (locked) renderer.domElement.focus({ preventScroll: true });
      setPointerLocked(locked);
      if (!locked) {
        stateRef.current.dragging = false;
        stateRef.current.keys.clear();
      }
    };
    document.addEventListener('pointerlockchange', onPointerLockChange);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#cfdce8');
    scene.fog = new THREE.Fog('#cfdfec', 115, 420);

    const camera = new THREE.PerspectiveCamera(
      58,
      host.clientWidth / Math.max(host.clientHeight, 1),
      0.35,
      1500,
    );
    camera.rotation.order = 'YXZ';
    camera.position.set(0, DIMENSIONS.PLAYER_EYE_HEIGHT, 22.8);
    camera.lookAt(0, 3.0, -10);

    const audio = createMuseumAudio();
    let mats: ReturnType<typeof createMaterialLibrary> | null = null;
    let env: ReturnType<typeof createAlpineEnvironment> | null = null;
    let arch: ReturnType<typeof buildMuseumArchitecture> | null = null;
    let artworksSys: Awaited<ReturnType<typeof buildArtworksAndSculptures>> | null = null;
    let copiesTimer = 0;
    let lighting: ReturnType<typeof createLightingSystem> | null = null;
    let shadersReady = false;
    let entranceReadyAt = Infinity;
    let exteriorPending = true;
    const details = new DetailWork();
    let nextShaderBatch = 0;
    let depot: Depot | null = null;
    let cabinetRoom: Cabinet | null = null;
    let liftBusy = false;

    /** Upstairs or downstairs: never both are drawn. */
    const showSurroundings = () => {
      const { x, y, z } = camera.position, below = isBelow(y);
      for (const g of [arch?.group, env?.group, artworksSys?.group]) if (g) g.visible = !below;
      if (depot) depot.group.visible = below;
      if (cabinetRoom) cabinetRoom.group.visible = below;
      if (below) return;
      arch?.updateVisibility(x, z, y);
      env?.updateVisibility(x, z, y);
      artworksSys?.updateVisibility(x, z, y);
    };
    let belowLoading: Promise<void> | null = null;
    const ensureBelowLoaded = async () => {
      if (depot && cabinetRoom) return;
      if (belowLoading) return belowLoading;
      if (!lighting || !artworksSys || !env) return;
      const st = stateRef.current;
      const curLighting = lighting;
      const curArtworks = artworksSys;
      const curEnv = env;
      belowLoading = (async () => {
        // Fetched only by those who go there
        const [{ createDepot }, { createCabinet }] = await Promise.all([import('@/lib/museum/depot'), import('@/lib/museum/cabinet')]);
        if (disposed) return;
        depot = createDepot({
          noise: curEnv.noise, collection: curArtworks.paintings.map((a) => a.art), compact: st.quality === 'mobile' || st.quality === 'standard',
          onSfx: (k) => audio.triggerEffect(k), onNote: (t) => showToast(t), onLift: () => { void takeLift(false); },
        });
        cabinetRoom = createCabinet({
          noise: curEnv.noise, collection: curArtworks.paintings.map((a) => a.art), compact: st.quality === 'mobile' || st.quality === 'standard',
          onEdit: () => actionsRef.current.openCabinet?.(),
          onColour: () => {
            const { own, guest } = cabinetRef.current, next = ((guest ?? own).colour + 1) % WALL_COLOURS.length;
            if (guest) applyCabinet(own, { ...guest, colour: next }); else applyCabinet({ ...own, colour: next });
            audio.triggerEffect('page');
            showToast(`Wandstoff: ${WALL_COLOURS[next].name}`);
          },
        });
        actionsRef.current.showCabinet = () => cabinetRoom?.show(cabinetRef.current.guest ?? cabinetRef.current.own, !!cabinetRef.current.guest);
        actionsRef.current.showCabinet();
        scene.add(depot.group, cabinetRoom.group);
        curArtworks.pickables.push(...depot.studies, ...cabinetRoom.pictures);
        await Promise.all([curLighting.prepareModel(depot.group), curLighting.prepareModel(cabinetRoom.group), depot.ready, cabinetRoom.ready]);
      })();
      try {
        await belowLoading;
      } finally {
        belowLoading = null;
      }
    };
    const takeLift = async (down: boolean, toCabinet = false) => {
      if (liftBusy || !lighting || !artworksSys || !env) return;
      liftBusy = true;
      const st = stateRef.current, pause = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
      st.keys.clear();
      st.sitting = null;
      budget.reset();
      actionsRef.current.clearPrompt?.();
      setSittingActive(false);
      setLift({ shut: false, down });
      audio.triggerEffect('door');
      await pause(40);
      setLift({ shut: true, down });
      try {
        await pause(860);
        if (down && !depot) {
          await ensureBelowLoaded();
          if (disposed) return;
        }
        if (down && toCabinet) {
          const [x, y, z] = cabinetAt(6.5, 5.9), [ax, , az] = cabinetAt(3.1, 0.6);
          actionsRef.current.teleport?.([x, y, z], [ax, y + 1.5, az]);
        } else if (down) {
          const [x, y, z] = depotAt(20.9, LIFT.z), [ax, ay, az] = depotAt(8, LIFT.z - 0.4);
          actionsRef.current.teleport?.([x, y, z], [ax, ay + 1.5, az]);
        } else {
          actionsRef.current.teleport?.([LIFT_ABOVE.x - 1.3, 0, LIFT_ABOVE.z], [0, 1.6, LIFT_ABOVE.z - 5]);
          lighting.refreshShadows();
        }
        await pause(420);
        audio.triggerEffect('chime');
      } catch (e) {
        console.error(e);
        showToast('Der Lift ist gerade ausser Betrieb. Bitte später noch einmal versuchen.');
      } finally {
        if (!disposed) {
          setLift({ shut: false, down });
          setTimeout(() => { if (!disposed) setLift(null); }, 900);
        }
        liftBusy = false;
      }
    };

    let currentSunDir = new THREE.Vector3(0.66, 0.42, -0.62).normalize();
    let currentSunCol = new THREE.Color('#fff2d8');

    const raycaster = new THREE.Raycaster();
    raycaster.far = 9.0;
    const centerNDC = new THREE.Vector2(0, 0);
    const tapNDC = new THREE.Vector2();
    const isVisibleInHierarchy = (o: THREE.Object3D | null): boolean => {
      for (; o; o = o.parent) if (!o.visible) return false;
      return true;
    };
    const visibleInteractables: Array<{ mesh: THREE.Object3D; maxDist?: number; title: string; getLabel: () => string; id: string; onInteract: () => void }> = [];
    const visibleInteractMeshes: THREE.Object3D[] = [];
    const visiblePickables: THREE.Object3D[] = [];
    const collectInteractables = (includeHidden = false) => {
      visibleInteractables.length = 0;
      visibleInteractMeshes.length = 0;
      const groups = [
        arch?.interactables,
        arch?.furnishingsInteractables,
        env?.interactables,
        artworksSys?.interactables,
        depot?.interactables,
        cabinetRoom?.interactables,
      ];
      for (const list of groups) {
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const it = list[i];
          if (includeHidden || isVisibleInHierarchy(it.mesh)) {
            visibleInteractables.push(it);
            visibleInteractMeshes.push(it.mesh);
          }
        }
      }
    };
    // Let the browser paint the bar between two heavy steps (rAF never fires in a hidden tab).
    const yieldUI = () => new Promise<void>((r) => {
      const t = setTimeout(r, 60);
      requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); r(); }, 0));
    });
    let shownProgress = 0;
    const report = (pct: number, stage?: string) => {
      if (disposed) return;
      if (stage) setLoadStage(stage);
      const next = Math.min(100, Math.floor(pct));
      if (next > shownProgress) {
        shownProgress = next;
        setLoadProgress(next);
      }
    };
    // Mobile signs can use fallback fonts even if a remote font server stalls.
    const compact = detectedQuality === 'mobile' || detectedQuality === 'standard';
    const fontsReady = compact ? Promise.resolve() : museumFonts();
    textures.reset();
    void loadArtManifest().catch(() => {}); // awaited again when building the exhibition
    // Keep the first attempt so a late network failure gets the same single retry as an early one.
    const initialHeight = loadHeightField().catch(() => null);

    const init = async () => {
      const tStart = performance.now();
      try {
        const mobile = detectedQuality === 'mobile';
        resetModels(mobile);
        stateRef.current.quality = detectedQuality;
        setQuality(detectedQuality);
        textures.configure(renderer, detectedQuality, TIER_PROFILES[detectedQuality].maxAnisotropy);
        report(12, 'Materialien werden geladen');
        await yieldUI();
        if (disposed) return;
        mats = createMaterialLibrary(renderer);
        textures.start();
        report(16, 'Landschaft entsteht');
        await yieldUI();
        if (disposed) return;
        await fontsReady; // signs and labels are painted once
        const preloaded = await initialHeight;
        if (disposed) return;
        const heightField = preloaded ?? await loadHeightField();
        if (disposed) return;
        setNavigationHeightField(heightField.at);
        env = createAlpineEnvironment(heightField, compact);
        if (disposed) return;
        env.onPlanted(() => { lighting?.refreshShadows(); lighting?.resetTemporalHistory(); });
        env.setCallbacks({
          onSfx: (k) => audio.triggerEffect(k),
          onBoardBoat: () => {
            const st = stateRef.current;
            st.inBoat = true;
            st.flying = false;
            st.flyVelX = st.flyVelY = st.flyVelZ = 0;
            st.jumpOffset = 0;
            st.jumpVel = 0;
            st.telescope = false;
            st.sitting = null;
            setFlyingActive(false);
            setSittingActive(false);
            st.yaw = 0.0;
            st.pitch = 0.0;
            setInBoatActive(true);
            setTelescopeActive(false);
          },
          onUseTelescope: () => {
            const st = stateRef.current;
            st.telescope = true;
            st.inBoat = false;
            st.sitting = null;
            setSittingActive(false);
            st.telescopeBaseYaw = 0.0;
            st.yaw = 0.0;
            st.pitch = 0.08;
            setTelescopeActive(true);
            setInBoatActive(false);
          },
        });
        scene.add(env.group);
        report(28, 'Räume werden gebaut');
        await yieldUI();
        if (disposed) return;
        arch = buildMuseumArchitecture(mats);
        arch.setCallbacks({
          onSfx: (k) => audio.triggerEffect(k),
          onToggleLights: (zone) => {
            const on = lighting?.toggleAccentLights(zone) ?? true;
            showToast(`${zone === 'rotunda' ? 'Rotunda' : zone === 'helvetia' ? 'Helvetia' : 'Oneiric'}: Saallicht ${on ? 'eingeschaltet' : 'gedimmt'}`);
            return on;
          },
          onOpenCatalog: (id) => {
            actionsRef.current.openCatalogById?.(id);
          },
        });
        arch.sanctuary.setCallbacks({
          onSfx: (k) => audio.triggerEffect(k),
          onVaultDiscovered: () => {
            setVaultFound(true);
            showToast('Geheimraum entdeckt: Die Schatzkammer');
          },
        });
        scene.add(arch.group);
        arch.group.userData.lakeside = true; // mirrored by the lake
        env.furnish(arch.outdoorFurniture);
        report(38, 'Gemälde werden gehängt');
        await yieldUI();
        if (disposed) return;
        artworksSys = await buildArtworksAndSculptures(
          renderer,
          mats,
          undefined,
          () => { lighting?.refreshShadows(); arch?.forceReflectorsRefresh(); },
        );
        if (disposed) { artworksSys.dispose(); return; }
        artworksSys.setSfxCallback((k) => audio.triggerEffect(k));
        scene.add(artworksSys.group);
        setOrderedArt(artworksSys.paintings.map((p) => p.art));
        env.pavilion.setCollection(artworksSys.paintings.map((p) => p.art));
        // Nobody sees the easels upstairs in the first seconds; the entrance comes first
        copiesTimer = window.setTimeout(() => {
          if (!disposed) arch?.paintCopies(artworksSys!.paintings.map((p) => ({ position: p.slot.position, normal: p.slot.normal, src: p.art.thumb ?? p.art.src })), details);
        }, 9000);
        artworksSys.pickables.push(env.pavilion.picture);
        const liftHit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.5, 2.1), new THREE.MeshBasicMaterial({ visible: false }));
        liftHit.position.set(LIFT_ABOVE.x - 0.1, 1.25, LIFT_ABOVE.z - 0.15);
        liftHit.updateMatrixWorld();
        env.interactables.push({ id: 'lift-down', mesh: liftHit, title: 'Lift', getLabel: () => 'Hinunter ins Schaulager', maxDist: 4, onInteract: () => { void takeLift(true); } });
        const cardHit = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.24), new THREE.MeshBasicMaterial({ visible: false }));
        cardHit.position.set(5.35 + 0.8, 1.16, 18.2 + 0.24);
        cardHit.updateMatrixWorld();
        env.interactables.push({ id: 'trail-cards', mesh: cardHit, title: 'Stempelkarten', getLabel: () => 'Rundgang aussuchen', maxDist: 3, onInteract: () => actionsRef.current.openTrails?.() });
        env.pavilion.setGuestBook(readGuestBook());
        guestBookRef.current = env.pavilion.setGuestBook;
        env.interactables.push({
          id: 'guest-book',
          mesh: env.pavilion.book,
          title: 'Gästebuch',
          getLabel: () => 'Lesen und eintragen',
          maxDist: 3,
          onInteract: () => {
            stateRef.current.catalogOpen = true;
            stateRef.current.keys.clear();
            actionsRef.current.clearPrompt?.();
            setGuestOpen(true);
            if (document.pointerLockElement) document.exitPointerLock?.();
          },
        });

        report(46, 'Licht wird eingerichtet');
        await yieldUI();
        if (disposed) return;
        lighting = createLightingSystem(renderer, scene, camera, arch, env);
        lighting.setQuality(detectedQuality);
        artworksSys.setQualityTier(detectedQuality);
        const s0 = lighting.setMood('morning');
        currentSunDir.copy(s0.sunDir);
        currentSunCol.copy(s0.sunColor);
        arch.updateVisibility(camera.position.x, camera.position.z, camera.position.y);
        env.updateVisibility(camera.position.x, camera.position.z, camera.position.y);
        artworksSys?.updateVisibility(camera.position.x, camera.position.z, camera.position.y);

        // Shaders and entrance textures finish side by side; both feed the bar.
        let shaderShare = 0;
        const showShare = () => report(50 + shaderShare * 24 + textures.progress() * 24, 'Licht und Oberflächen');
        const compileStart = performance.now();
        const compiled = lighting.precompile((f) => { shaderShare = f; showShare(); }).then(() => {
          performance.measure('gallery:shader-precompile', { start: compileStart });
        });
        const textureDeadline = performance.now() + 12000;
        while (!compact && !disposed && textures.progress() < 1 && performance.now() < textureDeadline) {
          showShare();
          await new Promise((r) => setTimeout(r, 30));
        }
        await compiled;
        if (disposed) return;
        report(98, 'Türen öffnen sich');
        await yieldUI();
        if (disposed) return;
        lighting.render(); // warms the post-processing chain behind the curtain
        textures.warmExterior();
        shadersReady = true;
        entranceReadyAt = performance.now();
        // While the visitor reads the welcome, the rooms beyond are drawn once, unseen
        void (async () => {
          if (mobile) return;
          for (const [x, y, z] of [[0, 1.7, 6], [-26, 1.7, 3], [26, 1.7, 3], [-44, 1.7, -20], [44, 1.7, -20], [0, 7.3, -24], [-36, 7.3, -22], [36, 7.3, -22], [0, 1.7, -42]]) {
            await new Promise((r) => { setTimeout(r, stateRef.current.quality === 'mobile' ? 220 : 120); });
            if (disposed || stateRef.current.entered || stateRef.current.manualCam || !lighting) return;
            const here = camera.position.clone();
            camera.position.set(x, y, z);
            showSurroundings();
            try { lighting.warm(camera.position, stateRef.current.quality === 'mobile' ? 2 : 4); } finally { camera.position.copy(here); showSurroundings(); }
          }
        })();

        actionsRef.current.setMood = (m: LightingMood) => {
          if (!lighting) return;
          const r = lighting.setMood(m);
          currentSunDir.copy(r.sunDir);
          currentSunCol.copy(r.sunColor);
          if (scene.fog instanceof THREE.Fog) {
            scene.fog.color.set(
              m === 'morning' ? '#bcd3e7' : m === 'golden' ? '#d09e7d' : '#1a2840',
            );
          }
          scene.background = new THREE.Color(
            m === 'morning' ? '#bcd3e7' : m === 'golden' ? '#d09e7d' : '#162133',
          );
          arch?.forceReflectorsRefresh();
        };

        actionsRef.current.setWeather = (wMode: WeatherMode) => {
          lighting?.setWeather(wMode);
        };

        actionsRef.current.interactById = (id: string) => {
          const all = [
            ...(arch?.interactables ?? []),
            ...(arch?.furnishingsInteractables ?? []),
            ...(env?.interactables ?? []),
            ...(artworksSys?.interactables ?? []),
            ...(depot?.interactables ?? []),
            ...(cabinetRoom?.interactables ?? []),
          ];
          const hit = all.find((x) => x.id === id);
          if (hit) hit.onInteract();
        };

        actionsRef.current.setQuality = (q: QualityPreset) => {
          budget.reset(1);
          lighting?.setQuality(q);
          artworksSys?.setQualityTier(q);
        };

        actionsRef.current.setPhotoParams = (p: Partial<PhotoParams>) => {
          lighting?.setPhotoParams(p);
        };

        actionsRef.current.toggleAudio = () => {
          if (audio.isEnabled()) {
            audio.disable();
            setAudioOn(false);
          } else {
            audio.enable();
            setAudioOn(audio.isEnabled());
          }
        };

        actionsRef.current.capturePhoto = () => {
          lighting?.render();
          const url = renderer.domElement.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = url;
          a.download = `kunsthalle-trapanotto-${Date.now()}.png`;
          a.click();
        };

        const clearPrompt = () => {
          const st = stateRef.current;
          st.nearbyArtId = null;
          st.nearbyInteractId = null;
          st.nearbyBenchIdx = null;
          st.promptKey = '';
          frameIndex = 0;
          setNearbyArt(null);
          setActivePrompt(null);
        };
        actionsRef.current.clearPrompt = clearPrompt;

        actionsRef.current.teleport = (pos, lookAt) => {
          const st = stateRef.current;
          clearPrompt();
          st.manualCam = false;
          st.tour = false;
          st.sitting = null;
          setSittingActive(false);
          if (st.inBoat || env?.boatAtIsland()) {
            env?.resetBoatToPier();
          }
          st.inBoat = false;
          st.telescope = false;
          st.flying = false;
          st.flyVelX = st.flyVelY = st.flyVelZ = 0;
          setFlyingActive(false);
          setInBoatActive(false);
          setTelescopeActive(false);
          camera.fov = 58;
          camera.updateProjectionMatrix();
          st.jumpOffset = 0;
          st.jumpVel = 0;
          setTourActive(false);
          st.playerX = pos[0];
          st.playerY = pos[1];
          st.playerZ = pos[2];
          if (lookAt) {
            const dx = lookAt[0] - pos[0];
            const dy = lookAt[1] - (pos[1] + DIMENSIONS.PLAYER_EYE_HEIGHT);
            const dz = lookAt[2] - pos[2];
            st.yaw = Math.atan2(-dx, -dz);
            st.pitch = Math.max(-0.95, Math.min(0.95, Math.atan2(dy, Math.hypot(dx, dz))));
          }
          camera.position.set(st.playerX, st.playerY + DIMENSIONS.PLAYER_EYE_HEIGHT, st.playerZ);
          camera.rotation.set(st.pitch, st.yaw, 0);
          showSurroundings();
          arch?.forceReflectorsRefresh();
          env?.forceLakeReflectorRefresh();
          lighting?.resetTemporalHistory();
          budget.reset();
          artworksSys?.updateProgressiveTextures(camera.position, st.yaw, true);
          hudPosition.update({ x: st.playerX, y: st.playerY, z: st.playerZ, yaw: st.yaw });
          const zInfo = getCurrentZone(st.playerX, st.playerY, st.playerZ);
          st.currentZoneId = zInfo.id;
          setZone(zInfo);
        };

        actionsRef.current.teleportToLandmark = (lm) => {
          const wasBelow = isBelow(stateRef.current.playerY);
          const go = () => {
            actionsRef.current.teleport?.(lm.pos, lm.lookAt);
            if (wasBelow && lm.floor >= 0) lighting?.refreshShadows();
          };
          if (lm.floor === -1 && !depot) {
            setLift({ shut: true, down: true });
            void ensureBelowLoaded()
              .then(() => {
                if (disposed) return;
                go();
                audio.triggerEffect('chime');
              })
              .catch((e) => {
                console.error(e);
                showToast('Das Untergeschoss konnte gerade nicht geladen werden.');
              })
              .finally(() => {
                if (!disposed) {
                  setLift({ shut: false, down: true });
                  setTimeout(() => { if (!disposed) setLift(null); }, 900);
                }
              });
          } else {
            go();
          }
        };

        actionsRef.current.openArtById = (id: string) => {
          const found = artworksSys?.paintings.find((p) => p.art.id === id);
          if (found) openArtwork(found.art);
        };

        actionsRef.current.openCatalogById = (id: string) => {
          const idx = CATALOG_ID_MAP[id] ?? 0;
          stateRef.current.catalogOpen = true;
          stateRef.current.keys.clear();
          actionsRef.current.clearPrompt?.();
          if (document.pointerLockElement) document.exitPointerLock?.();
          setCatalogSpread(idx);
          audio.triggerEffect('page');
        };

        actionsRef.current.closeCatalog = () => {
          stateRef.current.catalogOpen = false;
          setCatalogSpread(null);
          setGuestOpen(false);
          setCabinetOpen(false);
          setTrailOpen(false);
        };
        actionsRef.current.stampSound = () => audio.triggerEffect('stamp');
        actionsRef.current.openTrails = () => {
          stateRef.current.catalogOpen = true;
          stateRef.current.keys.clear();
          actionsRef.current.clearPrompt?.();
          if (document.pointerLockElement) document.exitPointerLock?.();
          setTrailOpen(true);
          audio.triggerEffect('page');
        };
        actionsRef.current.openCabinet = () => {
          stateRef.current.catalogOpen = true;
          stateRef.current.keys.clear();
          actionsRef.current.clearPrompt?.();
          if (document.pointerLockElement) document.exitPointerLock?.();
          setCabinetOpen(true);
          audio.triggerEffect('page');
        };
        actionsRef.current.visitCabinet = () => {
          actionsRef.current.closeCatalog?.();
          stateRef.current.tour = false;
          setTourActive(false);
          if (isBelow(camera.position.y)) {
            const [x, y, z] = cabinetAt(6.5, 5.9), [ax, , az] = cabinetAt(3.1, 0.6);
            actionsRef.current.teleport?.([x, y, z], [ax, y + 1.5, az]);
          } else void takeLift(true, true);
        };

        actionsRef.current.turnCatalog = (dir: number) => {
          setCatalogSpread((prev) => {
            if (prev === null) return null;
            return (prev + dir + CATALOG_SPREADS.length) % CATALOG_SPREADS.length;
          });
          audio.triggerEffect('page');
        };

        const renderFrame = () => {
          if (!lighting) return;
          renderer.info.reset();
          lighting.render();
        };
        actionsRef.current.renderNow = renderFrame;

        // Clean debug/capture hook for automated GPU visual inspection & playtesting
        window.__MUSEUM_DEBUG__ = {
          enter: () => enterMuseum(),
          lift: (down) => takeLift(down),
          setCamera: (pos, lookAt) => {
            clearPrompt();
            stateRef.current.manualCam = true;
            stateRef.current.tour = false;
            setTourActive(false);
            setShowLockHint(false);
            camera.position.set(pos[0], pos[1], pos[2]);
            camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
            const dx = lookAt[0] - pos[0];
            const dz = lookAt[2] - pos[2];
            hudPosition.update({
              x: pos[0],
              y: Math.max(0, pos[1] - DIMENSIONS.PLAYER_EYE_HEIGHT),
              z: pos[2],
              yaw: Math.atan2(-dx, -dz),
            });
            const zInfo = getCurrentZone(pos[0], isBelow(pos[1]) ? pos[1] - DIMENSIONS.PLAYER_EYE_HEIGHT : Math.max(0, pos[1] - DIMENSIONS.PLAYER_EYE_HEIGHT), pos[2]);
            stateRef.current.currentZoneId = zInfo.id;
            setZone(zInfo);
            showSurroundings();
            arch?.forceReflectorsRefresh();
            env?.forceLakeReflectorRefresh();
            lighting?.resetTemporalHistory();
            artworksSys?.updateProgressiveTextures(camera.position, Math.atan2(-dx, -dz), true);
            renderFrame();
          },
          setPlayer: (pos, lookAt) => {
            actionsRef.current.teleport?.(pos, lookAt);
            renderFrame();
          },
          setMood: (m) => {
            applyMood(m);
            renderFrame();
          },
          setWeather: (wMode) => {
            applyWeather(wMode);
            renderFrame();
          },
          showAmbientOcclusion: (on) => {
            lighting?.showAmbientOcclusion(on);
          },
          setQuality: (q) => {
            applyQuality(q, true);
            renderFrame();
          },
          setMinimap: (open, floor) => {
            stateRef.current.minimap = open;
            setMinimapOpen(open);
            if (floor !== undefined) setMinimapFloor(floor);
          },
          setSearchOpen: (open) => {
            stateRef.current.search = open;
            setSearchOpen(open);
          },
          setCornerMinimap: (visible) => setCornerMapVisible(visible),
          setPhotoMode: (open, params) => {
            togglePhotoMode(open);
            if (params) updatePhotoParams(params);
            renderFrame();
          },
          openArtwork: (id) => actionsRef.current.openArtById?.(id),
          closeArtwork: () => closeArtwork(),
          openCatalog: (id) => actionsRef.current.openCatalogById?.(id),
          closeCatalog: () => actionsRef.current.closeCatalog?.(),
          interact: (id) => actionsRef.current.interactById?.(id),
          jump: () => {
            if (stateRef.current.jumpOffset < 0.02) {
              stateRef.current.jumpVel = 5.4;
              stateRef.current.sitting = null;
              setSittingActive(false);
            }
          },
          setCrouch: (on) => { stateRef.current.crouching = on; setCrouchingActive(on); },
          setFlying: (on) => actionsRef.current.toggleFlight?.(on),
          stepPlayer: () => advancePlayer(1 / 60),
          stepTime: (dt) => {
            stateRef.current.simTime += dt;
            env?.update(stateRef.current.simTime);
            arch?.update(dt, stateRef.current.simTime, currentSunDir, currentSunCol, camera.position);
            artworksSys?.updateAnimations(stateRef.current.simTime);
            renderFrame();
          },
          renderNow: () => renderFrame(),
          getAAAPipelineStats: () => lighting?.getAAAPipelineStats() ?? null,
          getStats: () => ({
            pos: [
              Number(stateRef.current.playerX.toFixed(2)),
              Number((stateRef.current.playerY + stateRef.current.jumpOffset).toFixed(2)),
              Number(stateRef.current.playerZ.toFixed(2)),
            ],
            yaw: Number(stateRef.current.yaw.toFixed(3)),
            pitch: Number(stateRef.current.pitch.toFixed(3)),
            zone: getCurrentZone(stateRef.current.playerX, stateRef.current.playerY, stateRef.current.playerZ),
            mood: stateRef.current.mood,
            weather: stateRef.current.weather,
            quality: stateRef.current.quality,
            ready: true,
            entered: stateRef.current.entered,
            touring: stateRef.current.tour,
            flying: stateRef.current.flying,
            loadMs: Math.round(stateRef.current.loadMs),
            pointerLocked: document.pointerLockElement === renderer.domElement,
            sceneFrames,
            drawCalls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
            loadedArt: artworksSys?.getLoadedStats() ?? { thumbs: 0, full: 0, total: 200, waiting: 0, failed: 0, lastError: '' },
          }),
        };

        stateRef.current.loadMs = performance.now() - tStart;
        report(100, 'Bereit');
        setReady(true);
        performance.measure('gallery:startup', { start: tStart });
        performance.measure('gallery:texture-upload-cpu', { start: 0, duration: textures.uploadTime });
      } catch (e) {
        console.error(e);
        if (!disposed) setError('Die Ausstellung konnte nicht vollständig geladen werden. Prüfe deine Internetverbindung und versuche es erneut.');
      }
    };

    void init();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      const k = e.key.toLowerCase();
      const st = stateRef.current;
      if (!st.entered || recoveryTimer !== undefined) return;
      // Native dialogs own Escape, Tab and button activation. Keep page-turn shortcuts.
      if (st.catalogOpen || st.inspecting || st.search || st.minimap) {
        if (target?.closest('input, textarea, select, [contenteditable]')) return;
        if (k === 'arrowleft' || k === 'arrowright') {
          const direction = k === 'arrowleft' ? -1 : 1;
          if (st.inspecting) changeArtworkRef.current(direction);
          else if (st.catalogOpen) actionsRef.current.turnCatalog?.(direction);
        }
        return;
      }
      if (target?.closest('input, textarea, select, [contenteditable]')) {
        if (k === 'escape' && st.photoMode) togglePhotoMode(false);
        return;
      }
      if (target?.closest('button, a, [role="button"]') &&
        [' ', 'enter', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'c'].includes(k)) return;
      if (k === 'escape' && stateRef.current.inBoat) {
        leaveBoat();
        return;
      }
      if (k === 'escape' && stateRef.current.telescope) {
        stateRef.current.telescope = false;
        setTelescopeActive(false);
        return;
      }
      if (k === 'escape' && stateRef.current.photoMode) {
        togglePhotoMode(false);
        return;
      }
      if (k === 'escape' && stateRef.current.sitting) {
        stateRef.current.sitting = null;
        setSittingActive(false);
        return;
      }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
        e.preventDefault();
      }
      stateRef.current.keys.add(k);
      if (stateRef.current.entered && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown'].includes(k)) {
        if (stateRef.current.tour) {
          stateRef.current.tour = false;
          setTourActive(false);
        }
        stateRef.current.sitting = null;
        setSittingActive(false);
        if (stateRef.current.telescope) {
          stateRef.current.telescope = false;
          setTelescopeActive(false);
        }
        stateRef.current.manualCam = false;
      }
      // Jump with Spacebar (or exit rowboat cleanly; ignored while flying where Space ascends)
      if (k === ' ' && stateRef.current.entered && !stateRef.current.minimap && !stateRef.current.search) {
        if (stateRef.current.flying) {
          // handled continuously in tick for vertical climb
        } else if (stateRef.current.inBoat) {
          leaveBoat();
        } else if (stateRef.current.telescope) {
          stateRef.current.telescope = false;
          setTelescopeActive(false);
        } else if (stateRef.current.sitting) {
          stateRef.current.sitting = null;
          setSittingActive(false);
        } else if (stateRef.current.jumpOffset < 0.03) {
          stateRef.current.jumpVel = isSwimming(stateRef.current.playerY) ? 5.0 : 6.0;
        }
      }
      // Crouch with C / Control! (in Flight Mode C descends)
      if ((k === 'c' || k === 'control') && stateRef.current.entered && !stateRef.current.flying) {
        stateRef.current.crouching = true;
        setCrouchingActive(true);
      }
      if (k === 'm' && stateRef.current.entered) {
        const next = !stateRef.current.minimap;
        stateRef.current.minimap = next;
        setMinimapOpen(next);
        if (next) {
          actionsRef.current.clearPrompt?.();
          if (document.pointerLockElement) document.exitPointerLock?.();
        }
        setMinimapFloor(isBelow(stateRef.current.playerY) ? -1 : stateRef.current.playerY >= DIMENSIONS.MEZZ_Y * 0.55 ? 1 : 0);
      }
      if (k === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && stateRef.current.entered && !stateRef.current.minimap && !stateRef.current.search) {
        actionsRef.current.toggleFlight?.();
      }
      if ((k === 'k' || k === '/') && stateRef.current.entered) {
        e.preventDefault(); // Keep the shortcut out of the newly focused search field.
        const next = !stateRef.current.search;
        stateRef.current.search = next;
        setSearchOpen(next);
        if (next) {
          actionsRef.current.clearPrompt?.();
          if (document.pointerLockElement) document.exitPointerLock?.();
        }
      }
      if (k === 'l' && stateRef.current.entered) cycleMood();
      if (k === 'g' && stateRef.current.entered) cycleWeather();
      if (k === 'p' && stateRef.current.entered) togglePhotoMode();
      if (k === 'v' && stateRef.current.entered) actionsRef.current.toggleAudio?.();
      if (k === 't' && stateRef.current.entered) {
        if (!stateRef.current.tour) { actionsRef.current.openTrails?.(); return; }
        const next = !stateRef.current.tour;
        stateRef.current.tour = next;
        stateRef.current.manualCam = false;
        setTourActive(next);
      }
      if (k === 'e' && stateRef.current.entered) {
        if (stateRef.current.inBoat) {
          leaveBoat();
        } else if (stateRef.current.telescope) {
          stateRef.current.telescope = false;
          setTelescopeActive(false);
        } else if (stateRef.current.sitting) {
          stateRef.current.sitting = null;
          setSittingActive(false);
        } else if (stateRef.current.nearbyInteractId) {
          actionsRef.current.interactById?.(stateRef.current.nearbyInteractId);
        } else if (stateRef.current.nearbyBenchIdx !== null) {
          const b = SEATS[stateRef.current.nearbyBenchIdx];
          stateRef.current.sitting = { x: b.x, y: b.y, z: b.z, yaw: stateRef.current.yaw };
          setSittingActive(true);
        } else if (stateRef.current.nearbyArtId) {
          actionsRef.current.openArtById?.(stateRef.current.nearbyArtId);
        }
      }
    };
    const toggleFlight = (force?: boolean) => {
      const st = stateRef.current;
      const next = force !== undefined ? force : !st.flying;
      if (next === st.flying) return;
      if (next) {
        if (st.inBoat) {
          st.inBoat = false;
          setInBoatActive(false);
          st.playerY = Math.max(-0.2, st.playerY);
        }
        if (st.telescope) { st.telescope = false; setTelescopeActive(false); }
        if (st.sitting) { st.sitting = null; setSittingActive(false); }
        if (st.tour) { st.tour = false; setTourActive(false); }
        st.manualCam = false;
        st.crouching = false;
        setCrouchingActive(false);
        st.flying = true;
        st.flyVelX = st.flyVelY = st.flyVelZ = 0;
        st.playerY = st.playerY + st.jumpOffset + 0.45;
        st.jumpOffset = 0;
        st.jumpVel = 0;
        setFlyingActive(true);
        void ensureBelowLoaded();
        showToast('Flugmodus aktiv · WASD + Blick fliegen · Space Steigen · C Sinken · Shift Turbo · F Landen');
      } else {
        st.flying = false;
        st.flyVelX = st.flyVelY = st.flyVelZ = 0;
        setFlyingActive(false);
        const sancStateL = arch?.sanctuary.getState();
        const dStatesL = arch?.getDoorStates();
        const doors = {
          wcOpen: sancStateL?.wcOpen ?? true,
          vaultOpen: sancStateL?.vaultOpen ?? false,
          pedestalY: sancStateL?.pedestalY ?? 0,
          courtyardOpen: dStatesL?.courtyardOpen ?? true,
          northOpen: dStatesL?.northOpen ?? true,
          southOpen: dStatesL?.southOpen ?? true,
          rack: depot?.pulled() ?? -1,
          jumpOffset: 0.65,
        };
        const findGround = (px: number, pz: number): number | null => {
          const candidates = isBelow(camera.position.y)
            ? [-9]
            : [st.playerY, st.playerY >= 3.5 ? DIMENSIONS.MEZZ_Y : 0, 0, -0.6, -0.85, getTerrainHeight(px, pz)];
          for (const cy of candidates) {
            const h = getFloorHeight(px, pz, cy, DIMENSIONS.PLAYER_RADIUS, doors);
            if (h !== null) return h;
          }
          if (!isBelow(camera.position.y) && inOpenLake(px, pz, DIMENSIONS.PLAYER_RADIUS * 0.75)) return SWIM_FLOOR_Y;
          return null;
        };
        let lx = st.playerX;
        let lz = st.playerZ;
        let ly = findGround(lx, lz);
        if (ly === null) {
          outer: for (const dist of [0.6, 1.4, 2.6, 4.5, 8.0, 14.0, 24.0]) {
            for (let i = 0; i < 16; i++) {
              const a = (i / 16) * Math.PI * 2;
              const tx = st.playerX + Math.cos(a) * dist;
              const tz = st.playerZ + Math.sin(a) * dist;
              const th = findGround(tx, tz);
              if (th !== null) { lx = tx; lz = tz; ly = th; break outer; }
            }
          }
        }
        if (ly === null) {
          let bestLm = LANDMARKS[0];
          let bestD = Infinity;
          for (const lm of LANDMARKS) {
            if (lm.floor === -1 && !depot) continue;
            const d = Math.hypot(lm.pos[0] - st.playerX, lm.pos[2] - st.playerZ);
            if (d < bestD) { bestD = d; bestLm = lm; }
          }
          lx = bestLm.pos[0]; ly = bestLm.pos[1]; lz = bestLm.pos[2];
        }
        if (!isBelow(ly) && st.playerY > ly + 0.12) {
          st.playerX = lx;
          st.playerZ = lz;
          st.jumpOffset = Math.min(24, st.playerY - ly);
          st.playerY = ly;
          st.jumpVel = 0;
        } else {
          st.playerX = lx;
          st.playerY = ly;
          st.playerZ = lz;
          st.jumpOffset = 0;
          st.jumpVel = 0;
        }
        showToast('Flugmodus beendet');
      }
    };
    actionsRef.current.toggleFlight = toggleFlight;

    /** At the island one steps on to its quay; near the pier it moors; on open water one dives in to swim! */
    const leaveBoat = () => {
      const st = stateRef.current;
      st.inBoat = false;
      const ashore = env?.landOnIsland();
      if (ashore) {
        [st.playerX, st.playerZ] = ashore;
        st.playerY = -1.08;
        st.yaw = ISLAND.turn;
        st.pitch = 0;
      } else if (env) {
        const bt = env.getBoatTransform();
        if (Math.abs(bt.x) < 6.5 && bt.z > -66.5) {
          env.resetBoatToPier();
          st.playerX = -1.6;
          st.playerY = -0.85;
          st.playerZ = -59.2;
        } else {
          st.playerX = bt.x - Math.cos(bt.yaw) * 1.15;
          st.playerZ = bt.z + Math.sin(bt.yaw) * 1.15;
          st.playerY = SWIM_FLOOR_Y;
          st.jumpOffset = 0;
          st.jumpVel = 0;
          env.lake.addRipple?.(st.playerX, st.playerZ, 1.25);
          audio.triggerJumpLanding('water');
        }
      }
      setInBoatActive(false);
      audio.triggerEffect('oar');
    };
    const exitPosture = () => {
      const st = stateRef.current;
      if (st.inBoat) {
        leaveBoat();
      } else if (st.telescope) {
        st.telescope = false;
        setTelescopeActive(false);
      } else if (st.sitting) {
        st.sitting = null;
        setSittingActive(false);
      }
    };
    actionsRef.current.exitPosture = exitPosture;
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      stateRef.current.keys.delete(k);
      if (k === 'c' || k === 'control') {
        stateRef.current.crouching = false;
        setCrouchingActive(false);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (!stateRef.current.entered || stateRef.current.inspecting || stateRef.current.catalogOpen || stateRef.current.minimap || stateRef.current.search) return;
      stateRef.current.dragging = true;
      stateRef.current.dragDist = 0;
      stateRef.current.lastMouseX = e.clientX;
      stateRef.current.lastMouseY = e.clientY;
    };
    const onMouseUp = () => {
      stateRef.current.dragging = false;
    };
    const onMouseMove = (e: MouseEvent) => {
      const st = stateRef.current;
      if (!st.entered || st.inspecting || st.catalogOpen || st.minimap || st.search) return;
      if (document.pointerLockElement === renderer.domElement) {
        // Clamp Chromium first-frame pointerlock jump spikes!
        const mx = Math.max(-140, Math.min(140, e.movementX));
        const my = Math.max(-140, Math.min(140, e.movementY));
        if (Math.abs(mx) > 0.5 || Math.abs(my) > 0.5) {
          const sens = st.telescope ? 0.00085 : 0.0022;
          st.yaw -= mx * sens;
          if (st.telescope) {
            st.yaw = Math.max(st.telescopeBaseYaw - 0.55, Math.min(st.telescopeBaseYaw + 0.55, st.yaw));
            st.pitch = Math.max(-0.12, Math.min(0.42, st.pitch - my * sens));
          } else {
            st.pitch = Math.max(-1.15, Math.min(1.15, st.pitch - my * sens));
          }
          st.manualCam = false;
          if (st.tour) {
            st.tour = false;
            setTourActive(false);
          }
        }
      } else if (st.dragging) {
        const dx = e.clientX - st.lastMouseX;
        const dy = e.clientY - st.lastMouseY;
        st.dragDist += Math.hypot(dx, dy);
        st.lastMouseX = e.clientX;
        st.lastMouseY = e.clientY;
        st.yaw += dx * 0.0042;
        st.pitch = Math.max(-1.15, Math.min(1.15, st.pitch + dy * 0.0036));
        st.manualCam = false;
      }
    };

    const onClickCanvas = (e: MouseEvent) => {
      const st = stateRef.current;
      if (!st.entered || st.inspecting || st.catalogOpen || st.minimap || st.search || st.photoMode || !artworksSys) return;
      if (document.pointerLockElement === renderer.domElement) {
        if (st.nearbyInteractId) {
          actionsRef.current.interactById?.(st.nearbyInteractId);
          return;
        }
        if (st.nearbyBenchIdx !== null) {
          const b = SEATS[st.nearbyBenchIdx];
          st.sitting = { x: b.x, y: b.y, z: b.z, yaw: st.yaw };
          setSittingActive(true);
          return;
        }
        raycaster.setFromCamera(centerNDC, camera);
        collectPickables(artworksSys.pickables, raycaster, visiblePickables);
        const hit = raycaster.intersectObjects(visiblePickables, false)[0];
        if (hit && hit.distance <= 8.5 && hit.object.userData.art) {
          openArtwork(hit.object.userData.art as ArtItem);
        }
      } else if (st.dragDist < 6) {
        // Single click on viewport captures mouse pointer cleanly!
        requestLock();
      }
      void e;
    };

    let touchLookId: number | null = null;
    let touchLastX = 0;
    let touchLastY = 0;
    let touchTravel = 0;

    const onPointerDownCanvas = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const st = stateRef.current;
      if (touchLookId !== null || !st.entered || st.inspecting || st.catalogOpen || st.minimap || st.search) return;
      touchLookId = e.pointerId;
      touchLastX = e.clientX;
      touchLastY = e.clientY;
      touchTravel = 0;
    };
    const onPointerMoveTouch = (e: PointerEvent) => {
      if (e.pointerId !== touchLookId) return;
      const st = stateRef.current;
      if (!st.entered || st.inspecting || st.catalogOpen || st.minimap || st.search) {
        touchLookId = null;
        return;
      }
      const dx = e.clientX - touchLastX;
      const dy = e.clientY - touchLastY;
      touchLastX = e.clientX;
      touchLastY = e.clientY;
      touchTravel += Math.hypot(dx, dy);
      const sens = st.telescope ? 0.0016 : 0.0044;
      st.yaw -= dx * sens;
      if (st.telescope) {
        st.yaw = Math.max(st.telescopeBaseYaw - 0.55, Math.min(st.telescopeBaseYaw + 0.55, st.yaw));
        st.pitch = Math.max(-0.12, Math.min(0.42, st.pitch - dy * sens));
      } else {
        st.pitch = Math.max(-1.15, Math.min(1.15, st.pitch - dy * sens));
      }
      if (touchTravel > 8) {
        st.manualCam = false;
        if (st.tour) {
          st.tour = false;
          setTourActive(false);
        }
      }
    };
    const onPointerEndTouch = (e: PointerEvent) => {
      if (e.pointerId !== touchLookId) return;
      const traveled = touchTravel;
      touchLookId = null;
      if (e.type !== 'pointerup' || traveled >= 12) return;
      const st = stateRef.current;
      if (!st.entered || st.inspecting || st.catalogOpen || st.minimap || st.search || st.photoMode || !artworksSys) return;
      const rect = renderer.domElement.getBoundingClientRect();
      tapNDC.set(
        ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      );
      raycaster.setFromCamera(tapNDC, camera);
      if (!st.inBoat && !st.telescope) {
        collectInteractables();
        const ih = raycaster.intersectObjects(visibleInteractMeshes, false)[0];
        if (ih) {
          const it = visibleInteractables.find((x) => x.mesh === ih.object);
          if (it && ih.distance <= (it.maxDist ?? 4.8)) {
            it.onInteract();
            return;
          }
        }
      }
      collectPickables(artworksSys.pickables, raycaster, visiblePickables);
      const hit = raycaster.intersectObjects(visiblePickables, false)[0];
      if (hit && hit.distance <= 8.5 && hit.object.userData.art) {
        openArtwork(hit.object.userData.art as ArtItem);
      }
    };

    const onDoubleClick = () => {
      if (stateRef.current.entered && !stateRef.current.inspecting && !stateRef.current.catalogOpen && !stateRef.current.minimap && !stateRef.current.search) {
        requestLock();
      }
    };

    const onResize = () => {
      if (!host) return;
      const w = host.clientWidth;
      const h = Math.max(host.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      lighting?.resize(w, h);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('pointermove', onPointerMoveTouch);
    window.addEventListener('pointerup', onPointerEndTouch);
    window.addEventListener('pointercancel', onPointerEndTouch);
    window.addEventListener('resize', onResize);
    renderer.domElement.addEventListener('pointerdown', onPointerDownCanvas);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    renderer.domElement.addEventListener('click', onClickCanvas);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

    const tourPosCurve = new THREE.CatmullRomCurve3(
      TOUR_WAYPOINTS.map((w) => new THREE.Vector3(...w.pos)),
      true,
    );
    const tourLookCurve = new THREE.CatmullRomCurve3(
      TOUR_WAYPOINTS.map((w) => new THREE.Vector3(...w.look)),
      true,
    );

    let rafId = 0;
    let lastNow = performance.now();
    let lastHudUpdate = 0;
    let lastHudX = 1e5;
    let lastHudY = 1e5;
    let lastHudZ = 1e5;
    let lastHudYaw = 1e5;
    const playerFootPos = new THREE.Vector3();

    let sceneFrames = 0;
    let lastSceneFrame = -Infinity;
    let frameIndex = 0;
    let recoveryTimer: number | undefined;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      if (recoveryTimer !== undefined) return;
      const st = stateRef.current;
      st.keys.clear();
      audio.disable();
      setAudioOn(false);
      if (document.pointerLockElement) document.exitPointerLock?.();
      if (st.entered && !st.inBoat && !st.flying && !st.tour && !st.telescope) {
        try {
          sessionStorage.setItem(recoveryKey, JSON.stringify([st.playerX, st.playerY, st.playerZ, st.yaw, st.pitch, Date.now()]));
        } catch { /* Recovery also works without storage. */ }
      }
      showToast('Grafik unterbrochen. Die Kunsthalle versucht, die Ansicht wiederherzustellen.');
      recoveryTimer = window.setTimeout(() => {
        recoveryTimer = undefined;
        setError('Die Grafik konnte nicht wiederhergestellt werden. Öffne die Sammlung in 2D oder starte die Kunsthalle neu.');
      }, 5000);
    };
    const onContextRestored = () => {
      if (disposed || recoveryTimer === undefined) return;
      window.clearTimeout(recoveryTimer);
      window.location.reload();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);
    // ?diagnose: what this device makes of the paintings, readable from a screenshot
    let diagnosis: HTMLPreElement | null = null;
    let diagnosisTimer = 0;
    if (new URLSearchParams(window.location.search).has('diagnose')) {
      diagnosis = document.createElement('pre');
      diagnosis.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;margin:0;padding:8px;background:#000c;color:#fff;font:11px/1.4 monospace;white-space:pre-wrap;pointer-events:none';
      document.body.append(diagnosis);
      const gl = renderer.getContext();
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      diagnosisTimer = window.setInterval(() => {
        const art = artworksSys?.getLoadedStats();
        diagnosis!.textContent = [
          `Gemälde: ${art?.thumbs ?? 0} klein, ${art?.full ?? 0} gross von ${art?.total ?? 0} | lädt ${art?.waiting ?? 0} | Fehler ${art?.failed ?? 0}`,
          art?.lastError ? `Letzter Fehler: ${art.lastError}` : '',
          `Stufe ${stateRef.current.quality} | GPU ${gpu} | Einheiten ${gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)} | Kontext ${gl.isContextLost() ? 'verloren' : 'ok'} | GL ${gl.getError()}`,
          `Position ${camera.position.toArray().map((v) => v.toFixed(1)).join(' ')} | Texturen ${renderer.info.memory.textures}`,
          navigator.userAgent,
        ].filter(Boolean).join('\n');
      }, 1000);
    }
    // Reuse the live movement and collision logic in fixed-step browser tests.
    const advancePlayer = (dt: number) => {
      const st = stateRef.current;
      if (st.tour && st.entered && !st.inspecting && !st.catalogOpen && !st.minimap && !st.search &&
        (Math.hypot(st.stickMove.x, st.stickMove.y) > 0.25 || Math.hypot(st.stickLook.x, st.stickLook.y) > 0.25)) {
        st.tour = false;
        st.manualCam = false;
        setTourActive(false);
      }
      if (st.tour && st.entered && !st.inspecting) {
        st.tourT = (st.tourT + dt * 0.022) % 1;
        const p = tourPosCurve.getPointAt(st.tourT);
        const l = tourLookCurve.getPointAt(st.tourT);
        camera.position.copy(p);
        camera.lookAt(l);
        st.yaw = camera.rotation.y;
        st.pitch = camera.rotation.x;
        st.playerX = p.x;
        st.playerY = Math.max(0, p.y - DIMENSIONS.PLAYER_EYE_HEIGHT);
        st.playerZ = p.z;
      } else if (!st.manualCam) {
        let strafeDir = 0;
        if (st.entered && !st.inspecting && !st.catalogOpen && !st.minimap && !st.search) {
          if (Math.abs(st.stickLook.x) > 0.05 || Math.abs(st.stickLook.y) > 0.05) {
            st.yaw -= st.stickLook.x * dt * 1.9;
            st.pitch = Math.max(-1.05, Math.min(1.05, st.pitch - st.stickLook.y * dt * 1.5));
          }
          let fwd = 0;
          let strafe = 0;
          if (st.keys.has('w') || st.keys.has('arrowup')) fwd += 1;
          if (st.keys.has('s') || st.keys.has('arrowdown')) fwd -= 1;
          if (st.keys.has('d') || st.keys.has('arrowright')) strafe += 1;
          if (st.keys.has('a') || st.keys.has('arrowleft')) strafe -= 1;
          fwd -= st.stickMove.y; // screen y grows downwards
          strafe += st.stickMove.x;
          strafeDir = strafe;
          if (st.sitting && Math.hypot(st.stickMove.x, st.stickMove.y) > 0.25) {
            st.sitting = null;
            setSittingActive(false);
            st.manualCam = false;
          }

          if (st.inBoat && env) {
            env.updateBoatControl(dt, fwd, strafe, true);
          }

          if (st.flying) {
            const vert = (st.keys.has(' ') ? 1 : 0) - ((st.keys.has('c') || st.keys.has('control')) ? 1 : 0);
            const cosP = Math.cos(st.pitch);
            const sinP = Math.sin(st.pitch);
            const sinY = Math.sin(st.yaw);
            const cosY = Math.cos(st.yaw);
            let wx = -sinY * cosP * fwd + cosY * strafe;
            let wy = sinP * fwd + vert;
            let wz = -cosY * cosP * fwd - sinY * strafe;
            const len = Math.hypot(wx, wy, wz);
            if (len > 1) { wx /= len; wy /= len; wz /= len; }
            const maxSpeed = st.keys.has('shift') ? 26.0 : 11.5;
            const ease = 1 - Math.exp(-dt * 9.5);
            st.flyVelX += (wx * maxSpeed - st.flyVelX) * ease;
            st.flyVelY += (wy * maxSpeed - st.flyVelY) * ease;
            st.flyVelZ += (wz * maxSpeed - st.flyVelZ) * ease;
            st.playerX = Math.max(-380, Math.min(380, st.playerX + st.flyVelX * dt));
            st.playerZ = Math.max(-460, Math.min(260, st.playerZ + st.flyVelZ * dt));
            const inUGBox = st.playerX >= DEPOT.x - 1 && st.playerX <= DEPOT.x + DEPOT.w + 1 && st.playerZ >= CABINET.z - 1 && st.playerZ <= DEPOT.z + DEPOT.d + 1;
            const minY = inUGBox && depot ? -8.95 : Math.max(-2.90, Math.max(-1.75, getTerrainHeight(st.playerX, st.playerZ)) + 0.12);
            st.playerY = Math.max(minY, Math.min(120.0, st.playerY + st.flyVelY * dt));
            st.jumpOffset = 0;
            st.jumpVel = 0;
          } else {
            // Jump physics (Spacebar — vaults cleanly over waist-high pool & balcony railings!)
            const wasAirborne = st.jumpOffset > 0 || st.jumpVel > 0;
            if (wasAirborne) {
              st.jumpVel -= 14.5 * dt;
              st.jumpOffset += st.jumpVel * dt;
              if (st.jumpOffset <= 0) {
                st.jumpOffset = 0;
                st.jumpVel = 0;
                const sancStateL = arch?.sanctuary.getState();
                const dStatesL = arch?.getDoorStates();
                const settled = settleJumpLanding(st.playerX, st.playerY, st.playerZ, DIMENSIONS.PLAYER_RADIUS, {
                  wcOpen: sancStateL?.wcOpen ?? true,
                  vaultOpen: sancStateL?.vaultOpen ?? false,
                  pedestalY: sancStateL?.pedestalY ?? 0,
                  courtyardOpen: dStatesL?.courtyardOpen ?? true,
                  northOpen: dStatesL?.northOpen ?? true,
                  southOpen: dStatesL?.southOpen ?? true,
                  rack: depot?.pulled() ?? -1,
                });
                st.playerX = settled.x;
                st.playerY = settled.y;
                st.playerZ = settled.z;
                const landSurf = getSurfaceType(st.playerX, st.playerY, st.playerZ);
                audio.triggerJumpLanding(landSurf);
                if (isSwimming(st.playerY)) env?.lake.addRipple?.(st.playerX, st.playerZ, 1.45);
                else if (landSurf === 'water') arch?.splashPool?.(st.playerX, st.playerZ, 1.0);
              }
            }

            // Smooth eye height interpolation (standing / crouching / sitting; head stays above water when swimming)
            const swimming = isSwimming(st.playerY);
            const targetEye = swimming ? DIMENSIONS.PLAYER_EYE_HEIGHT : st.sitting ? 1.22 : st.crouching ? 1.05 : DIMENSIONS.PLAYER_EYE_HEIGHT;
            st.eyeHeight = THREE.MathUtils.lerp(st.eyeHeight, targetEye, Math.min(1, dt * 10));

            const moving = !st.sitting && !st.inBoat && !st.telescope && Math.hypot(fwd, strafe) > 0.05;
            if (moving) {
              const len = Math.max(1, Math.hypot(fwd, strafe));
              fwd /= len;
              strafe /= len;
              const speed = swimming ? (st.keys.has('shift') ? 4.8 : 3.2) : st.crouching ? 2.6 : st.keys.has('shift') ? 8.2 : 5.1;
              const sinY = Math.sin(st.yaw);
              const cosY = Math.cos(st.yaw);
              const dx = (-sinY * fwd + cosY * strafe) * speed * dt;
              const dz = (-cosY * fwd - sinY * strafe) * speed * dt;
              const sancState = arch?.sanctuary.getState();
              const dStates = arch?.getDoorStates();
              const resolved = resolveMovement(
                st.playerX, st.playerY, st.playerZ, st.playerX + dx, st.playerZ + dz,
                DIMENSIONS.PLAYER_RADIUS,
                {
                  wcOpen: sancState?.wcOpen ?? true,
                  vaultOpen: sancState?.vaultOpen ?? false,
                  pedestalY: sancState?.pedestalY ?? 0,
                  courtyardOpen: dStates?.courtyardOpen ?? true,
                  northOpen: dStates?.northOpen ?? true,
                  southOpen: dStates?.southOpen ?? true,
                  rack: depot?.pulled() ?? -1,
                  jumpOffset: st.jumpOffset,
                },
              );
              st.playerX = resolved.x;
              if (swimming && resolved.y > st.playerY + 0.8) {
                st.playerY = resolved.y;
                st.jumpOffset = 0.28;
                st.jumpVel = 1.2;
              } else if (resolved.y < st.playerY - 0.15 && (st.jumpOffset > 0.01 || st.jumpVel > 0)) {
                st.jumpOffset += st.playerY - resolved.y;
                st.playerY = resolved.y;
              } else {
                st.playerY = THREE.MathUtils.lerp(st.playerY, resolved.y, Math.min(1, dt * 14));
              }
              st.playerZ = resolved.z;
              if (st.jumpOffset <= 0.02) {
                st.headBobPhase += dt * (swimming ? (st.keys.has('shift') ? 6.2 : 4.2) : st.keys.has('shift') ? 10.5 : st.crouching ? 5.2 : 7.8);
                const halfCycle = Math.floor(st.headBobPhase / Math.PI);
                if (halfCycle !== st.lastStepHalf) {
                  st.lastStepHalf = halfCycle;
                  const stepSurf = getSurfaceType(st.playerX, st.playerY, st.playerZ);
                  audio.triggerFootstep(stepSurf);
                  if (swimming) env?.lake.addRipple?.(st.playerX, st.playerZ, 0.55);
                  else if (stepSurf === 'water' && st.playerZ < -28) env?.lake.addRipple?.(st.playerX, st.playerZ, 0.42);
                  else if (stepSurf === 'water') arch?.splashPool?.(st.playerX, st.playerZ, 0.38);
                }
              }
            }
          }
        } else if (!st.entered) {
          camera.position.set(
            Math.sin(st.simTime * 0.22) * 0.65,
            DIMENSIONS.PLAYER_EYE_HEIGHT + 0.16 + Math.cos(st.simTime * 0.18) * 0.08,
            22.4,
          );
          camera.lookAt(0, 3.3, -12);
        }

        if (st.entered) {
          // Smooth Alpine Panorama Telescope & Rowing Cockpit FOV zoom
          const targetFov = st.telescope ? 20 : st.photoMode ? photoParams.fov : st.inBoat ? (camera.aspect < 0.8 ? 80 : 66) : 58;
          if (!st.photoMode && Math.abs(camera.fov - targetFov) > 0.08) {
            camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 7.5));
            camera.updateProjectionMatrix();
          }
          if (st.inBoat && env) {
            const bt = env.getBoatTransform();
            st.playerX = bt.x;
            st.playerY = -1.1;
            st.playerZ = bt.z;
            // Seated on aft thwart looking cleanly over varnished curved bow, middle thwart, twin honey-ash oars & reflected Alps!
            const camX = bt.x + Math.sin(bt.yaw) * 0.92;
            const camZ = bt.z + Math.cos(bt.yaw) * 0.92;
            camera.position.set(camX, bt.y + 1.00 + bt.heave, camZ);
            camera.rotation.set(st.pitch + bt.pitch, bt.yaw + st.yaw, bt.roll * 0.55);
          } else if (st.telescope) {
            camera.position.set(1.92, 0.72, -62.2);
            camera.rotation.set(st.pitch, st.yaw, 0);
          } else if (st.flying) {
            st.strafeTilt = THREE.MathUtils.lerp(st.strafeTilt, -strafeDir * 0.024, Math.min(1, dt * 8));
            camera.position.set(st.playerX, st.playerY + DIMENSIONS.PLAYER_EYE_HEIGHT, st.playerZ);
            camera.rotation.set(st.pitch, st.yaw, st.strafeTilt);
          } else {
            const swimmingCam = isSwimming(st.playerY);
            const swimRoll = swimmingCam && st.keys.size > 0 ? Math.sin(st.headBobPhase) * 0.022 : 0;
            st.strafeTilt = THREE.MathUtils.lerp(st.strafeTilt, -strafeDir * 0.014 + swimRoll, Math.min(1, dt * 8));
            const bob = swimmingCam ? Math.sin(st.simTime * 2.2) * 0.055 : st.sitting || st.jumpOffset > 0.02 ? 0 : Math.sin(st.headBobPhase) * 0.022 * (st.keys.size > 0 ? 1 : 0);
            const camX = st.sitting ? THREE.MathUtils.lerp(camera.position.x, st.sitting.x, Math.min(1, dt * 8)) : st.playerX;
            const camZ = st.sitting ? THREE.MathUtils.lerp(camera.position.z, st.sitting.z, Math.min(1, dt * 8)) : st.playerZ;
            const baseY = st.sitting ? st.sitting.y : st.playerY;
            camera.position.set(camX, baseY + st.eyeHeight + st.jumpOffset + bob, camZ);
            camera.rotation.set(st.pitch, st.yaw, st.strafeTilt);
          }
        }
      }
    };

    const tick = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      if (recoveryTimer !== undefined) return;
      const st = stateRef.current;
      const covered = st.inspecting || st.minimap || st.search || st.catalogOpen;
      // Drain pending uploads even while a dialog covers the canvas. Do not count
      // deliberately skipped frames as GPU stalls or advance movement behind a dialog.
      textures.pump(st.entered && st.quality === 'mobile' ? 1.5 : 3);
      if (document.hidden || covered) {
        budget.reset();
        lastNow = now;
        return;
      }
      if (shadersReady && !st.entered && !st.manualCam && now - lastSceneFrame < 100) return;
      lastSceneFrame = now;
      const rawDt = Math.max(0.0001, (now - lastNow) / 1000);
      const dt = Math.min(rawDt, 0.05);
      lastNow = now;
      st.simTime += dt;
      advancePlayer(dt);

      lighting?.setCarriedDepth(st.inBoat ? 2.7 : 0);
      env?.update(st.simTime);
      playerFootPos.set(st.playerX, st.playerY, st.playerZ);
      arch?.update(dt, st.simTime, currentSunDir, currentSunCol, playerFootPos);
      depot?.update(dt);
      if (depot && isBelow(st.playerY) && !st.manualCam && !st.flying) {
        const [nx, nz] = depot.nudgeVisitor(st.playerX, st.playerZ, DIMENSIONS.PLAYER_RADIUS, dt);
        if (nx !== st.playerX || nz !== st.playerZ) {
          st.playerX = nx;
          st.playerZ = nz;
          if (!st.sitting) {
            camera.position.x = nx;
            camera.position.z = nz;
          }
        }
      }
      cabinetRoom?.update(dt);
      showSurroundings();

      if (st.entered && !st.manualCam && !st.userSelectedQuality && !st.photoMode && !liftBusy) {
        const previous = budget.scale;
        const lower = budget.sample(st.quality, rawDt);
        if (lower) {
          applyQuality(lower, false);
          showToast(`Grafik automatisch angepasst: ${TIER_PROFILES[lower].label}`);
        } else if (budget.scale !== previous) lighting?.setResolutionScale(budget.scale);
      }
      artworksSys?.updateAnimations(st.simTime);
      const visiting = st.entered || st.manualCam;
      if (exteriorPending && env && now - entranceReadyAt > 150) {
        exteriorPending = false;
        void lighting?.loadReflections(details);
        void env.refineTerrain(details).then(() => {
          if (disposed) return;
          env?.forceLakeReflectorRefresh();
          lighting?.resetTemporalHistory();
        });
      }
      if (shadersReady && lighting && !isBelow(camera.position.y) && (visiting || now - entranceReadyAt > 500)) {
        updateModels(camera, lighting.prepareModel);
      }
      if (!visiting && now - entranceReadyAt > 900) textures.warmInterior();
      if (shadersReady && visiting) {
        textures.enter();
        artworksSys?.updateProgressiveTextures(camera.position, st.yaw);
      }
      audio.update(camera.position.x, camera.position.y, camera.position.z, dt);

      // Unified crosshair interaction detection (WC/Vault/Doors, Catalogs, Benches, Artworks)
      if (st.entered && !st.inspecting && !st.catalogOpen && !st.minimap && !st.search && !st.photoMode && artworksSys && frameIndex++ % (st.quality === 'mobile' ? 6 : 4) === 0) {
        raycaster.setFromCamera(centerNDC, camera);
        let foundPrompt: { title: string; subtitle: string; cta: string; kind: 'art' | 'obj' | 'bench' } | null = null;
        let nextArtId: string | null = null;
        let nextInteractId: string | null = null;
        let nextBenchIdx: number | null = null;

        if (!st.inBoat && !st.telescope) {
          collectInteractables();
          if (visibleInteractMeshes.length > 0) {
            const ih = raycaster.intersectObjects(visibleInteractMeshes, false)[0];
            if (ih) {
              const it = visibleInteractables.find((x) => x.mesh === ih.object);
              if (it && ih.distance <= (it.maxDist ?? 4.8)) {
                nextInteractId = it.id;
                foundPrompt = { title: it.title, subtitle: 'Interaktion', cta: `${it.getLabel()} · E oder Klick`, kind: 'obj' };
              }
            }
          }
        }

        if (!foundPrompt) {
          collectPickables(artworksSys.pickables, raycaster, visiblePickables);
          const hit = raycaster.intersectObjects(visiblePickables, false)[0];
          if (hit && hit.distance <= 6.8 && hit.object.userData.art) {
            const art = hit.object.userData.art as ArtItem;
            nextArtId = art.id;
            setNearbyArt(art);
            foundPrompt = {
              title: art.title,
              subtitle: CATEGORIES.find((c) => c.id === art.category)?.name ?? '',
              cta: 'Ansehen · Klick oder E',
              kind: 'art',
            };
          } else {
            setNearbyArt(null);
          }
        }

        if (!foundPrompt && !st.sitting) {
          const fwdX = -Math.sin(st.yaw);
          const fwdZ = -Math.cos(st.yaw);
          for (let bi = 0; bi < SEATS.length; bi++) {
            const b = SEATS[bi];
            const dx = b.x - st.playerX;
            const dz = b.z - st.playerZ;
            const dist = Math.hypot(dx, dz);
            const dot = (fwdX * dx + fwdZ * dz) / Math.max(0.001, dist);
            if (Math.abs(st.playerY - b.y) < 1.1 && dist < 2.15 && (dot > 0.35 || dist < 1.15)) {
              nextBenchIdx = bi;
              foundPrompt = { title: 'Aussichtsbank', subtitle: 'Ruhepause', cta: 'Hinsetzen · E', kind: 'bench' };
              break;
            }
          }
        }

        st.nearbyArtId = nextArtId;
        st.nearbyInteractId = nextInteractId;
        st.nearbyBenchIdx = nextBenchIdx;
        const pKey = foundPrompt ? `${foundPrompt.kind}:${foundPrompt.title}:${foundPrompt.cta}` : '';
        if (pKey !== st.promptKey) {
          st.promptKey = pKey;
          setActivePrompt(foundPrompt);
        }
      }

      // Always keep live corner minimap position/orientation + zone badge smoothly synced!
      if (now - lastHudUpdate > (st.quality === 'mobile' ? 200 : 120)) {
        lastHudUpdate = now;
        const zx = st.manualCam ? camera.position.x : st.playerX;
        const zy = !st.manualCam ? st.playerY : isBelow(camera.position.y) ? camera.position.y - DIMENSIONS.PLAYER_EYE_HEIGHT : Math.max(0, camera.position.y - DIMENSIONS.PLAYER_EYE_HEIGHT);
        const zz = st.manualCam ? camera.position.z : st.playerZ;
        const zInfo = getCurrentZone(zx, zy, zz);
        if (zInfo.id !== st.currentZoneId) {
          st.currentZoneId = zInfo.id;
          setZone(zInfo);
        }
        if (!st.manualCam) {
          const hudYaw = st.inBoat && env ? env.getBoatTransform().yaw + st.yaw : st.yaw;
          if (
            Math.abs(st.playerX - lastHudX) > 0.04 ||
            Math.abs(st.playerY - lastHudY) > 0.04 ||
            Math.abs(st.playerZ - lastHudZ) > 0.04 ||
            Math.abs(hudYaw - lastHudYaw) > 0.015
          ) {
            lastHudX = st.playerX;
            lastHudY = st.playerY;
            lastHudZ = st.playerZ;
            lastHudYaw = hudYaw;
            hudPosition.update({ x: st.playerX, y: st.playerY, z: st.playerZ, yaw: hudYaw });
          }
        }
      }

      renderer.info.reset();
      if (shadersReady && lighting) {
        lighting.render();
        sceneFrames++;
        // Reserve input and rendering first. Even at low fps let one small
        // block advance, otherwise the scene might never finish streaming.
        const constrained = st.quality === 'mobile' || st.quality === 'standard';
        const busy = rawDt > 0.025 || performance.now() - now > 12;
        const slice = visiting && busy ? 0.5 : constrained ? 1.5 : 3;
        if (!details.pump(slice) && now >= nextShaderBatch && now - entranceReadyAt > 100) {
          lighting.warmHiddenShaders(visiting ? (busy ? 4 : 8) : 32);
          nextShaderBatch = now + (visiting ? 100 : 40);
        }
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      details.dispose();
      window.clearTimeout(recoveryTimer);
      window.clearTimeout(copiesTimer);
      cancelAnimationFrame(rafId);
      window.clearInterval(diagnosisTimer);
      diagnosis?.remove();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('pointermove', onPointerMoveTouch);
      window.removeEventListener('pointerup', onPointerEndTouch);
      window.removeEventListener('pointercancel', onPointerEndTouch);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDownCanvas);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('click', onClickCanvas);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      delete window.__MUSEUM_DEBUG__;
      audio.dispose();
      lighting?.dispose();
      artworksSys?.dispose();
      arch?.dispose();
      env?.dispose();
      depot?.dispose();
      cabinetRoom?.dispose();
      mats?.dispose();
      resetModels(false);
      textures.reset();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [applyMood, applyQuality, applyWeather, closeArtwork, cycleMood, cycleWeather, enterMuseum, hudPosition, openArtwork, setError, showToast, togglePhotoMode, updatePhotoParams]);

  useEffect(() => {
    if (searchOpen || minimapOpen) stateRef.current.keys.clear();
  }, [searchOpen, minimapOpen]);

  const visitLandmark = (landmark: TourLandmark) => {
    actionsRef.current.teleportToLandmark?.(landmark);
    stateRef.current.minimap = false;
    setMinimapOpen(false);
  };

  const selectedIdx = selectedArt ? sequence.findIndex((a) => a.id === selectedArt.id) : -1;
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  const selectedCat = selectedArt ? CATEGORIES.find((c) => c.id === selectedArt.category) : null;

  return (
    <main className="kh-shell">
      <div className="kh-viewport" ref={mountRef} />

      {/* Welcome Overlay */}
      {!entered && (
        <div className="kh-welcome">
          <div className="kh-welcome-card" lang={collection.language}>
            <p className="kh-kicker">{en ? 'Switzerland' : 'Schweiz'} · Edition XI</p>
            <h1 className="kh-title">Kunsthalle Trapanotto</h1>
            <p className="kh-lead">
              {en ? 'Explore 200 paintings in two wings, follow a themed trail or take a rowing boat out on the alpine lake.'
                : 'Entdecke 200 Gemälde in zwei Flügeln, folge einem Themenrundgang oder rudere über den Alpensee.'}
            </p>
            <div className="kh-gate">
              {ready ? (
                <button className="kh-enter-btn" onClick={enterMuseum}>
                  <span>{en ? 'Enter gallery' : 'Kunsthalle betreten'}</span>
                  <ArrowUpRight size={18} />
                </button>
              ) : (<>
              <div className="kh-load-track" role="progressbar" aria-label={en ? 'Loading progress' : 'Ladefortschritt'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={loadProgress}>
                <i style={{ transform: `scaleX(${loadProgress / 100})` }} />
              </div>
              <div className="kh-load-row"><span>{en ? 'Preparing gallery' : loadStage}</span><b>{loadProgress} %</b></div>
              </>)}
            </div>
            <a className="kh-collection-link" href={galleryHref('2d')}>{en ? 'Open the 2D collection' : 'Sammlung in 2D öffnen'}</a>
            <button className="kh-collection-link" onClick={collection.switchLanguage}>{en ? 'Deutsch' : 'English'}</button>
            <div className="kh-hints kh-hints-touch">
              <span><b>{en ? 'Left stick' : 'Linker Stick'}</b> {en ? 'Walk' : 'Gehen'}</span>
              <span><b>{en ? 'Right stick' : 'Rechter Stick'}</b> {en ? 'Look around' : 'Umsehen'}</span>
              <span><b>{en ? 'Tap' : 'Antippen'}</b> {en ? 'View artwork' : 'Bild öffnen'}</span>
            </div>
            <div className="kh-hints kh-hints-keys">
              <span><b>WASD</b> {en ? 'Walk' : 'Gehen'}</span>
              <span><b>F</b> {en ? 'Fly' : 'Fliegen'}</span>
              <span><b>Space</b> {en ? 'Jump' : 'Hüpfen'}</span>
              <span><b>C</b> {en ? 'Crouch' : 'Ducken'}</span>
              <span><b>E</b> {en ? 'Interact' : 'Interagieren'}</span>
              <span><b>K</b> {en ? 'Search' : 'Suche'}</span>
              <span><b>G</b> {en ? 'Weather' : 'Wetter'}</span>
              <span><b>M</b> {en ? 'Map' : 'Grundriss'}</span>
              <span><b>L</b> {en ? 'Light' : 'Licht'}</span>
              <span><b>P</b> {en ? 'Photo' : 'Foto'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Minimal Luxury In-World HUD */}
      {entered && !selectedArt && !photoMode && (
        <>
          <div className="kh-zone-badge">
            <span className="kh-zone-kicker">{zone.subtitle}</span>
            <strong className="kh-zone-title">{zone.title}</strong>
          </div>

          <div className="kh-toolbar" lang={collection.language}>
            <button className="kh-tool-btn" onClick={cycleMood} title={en ? 'Change lighting (L)' : 'Lichtstimmung wechseln (L)'}>
              {mood === 'morning' ? <Sun size={14} /> : mood === 'golden' ? <Sunset size={14} /> : <Moon size={14} />}
              <span>{mood === 'morning' ? (en ? 'Morning' : 'Morgen') : mood === 'golden' ? (en ? 'Sunset' : 'Abendlicht') : 'Vernissage'}</span>
            </button>
            <button className="kh-tool-btn" onClick={cycleWeather} title={en ? 'Change weather (G)' : 'Wetter wechseln (G)'}>
              {weather === 'clear' ? <CloudSun size={14} /> : weather === 'mist' ? <CloudFog size={14} /> : mood === 'evening' ? <Sparkles size={13} /> : <Snowflake size={13} />}
              <span>{weather === 'clear' ? (en ? 'Clear' : 'Klar') : weather === 'mist' ? (en ? 'Mist' : 'Nebel') : mood === 'evening' ? (en ? 'Fireflies' : 'Glühwürmchen') : (en ? 'Snow' : 'Schnee')}</span>
            </button>
            <button className="kh-tool-btn" onClick={cycleQuality} title={en ? 'Change graphics quality' : 'Grafikqualität wechseln (Ultra / High-End / Mittel / Mobil)'}>
              <SlidersHorizontal size={14} />
              <span>{en ? quality : TIER_PROFILES[quality].label}</span>
            </button>
            <button
              className={`kh-tool-btn${flyingActive ? ' is-active' : ''}`}
              onClick={() => actionsRef.current.toggleFlight?.()}
              title={en ? 'Toggle flight (F)' : 'Flugmodus an/aus (F)'}
            >
              <Feather size={14} />
              <span className="kh-hide-xs">{flyingActive ? (en ? 'Land' : 'Landen') : (en ? 'Fly' : 'Fliegen')}</span>
            </button>
            <button
              className={`kh-tool-btn${searchOpen ? ' is-active' : ''}`}
              onClick={() => {
                const next = !searchOpen;
                stateRef.current.search = next;
                setSearchOpen(next);
                if (next) {
                  actionsRef.current.clearPrompt?.();
                  if (document.pointerLockElement) document.exitPointerLock?.();
                }
              }}
              title={en ? 'Search and visit works (K)' : 'Werke suchen & hinspringen (K)'}
            >
              <Search size={14} />
            </button>
            <button
              className={`kh-tool-btn${audioOn ? ' is-active' : ''}`}
              onClick={() => actionsRef.current.toggleAudio?.()}
              aria-pressed={audioOn}
              title={en ? 'Toggle sound (V)' : 'Raumakustik an/aus (V)'}
            >
              {audioOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
            <button className={`kh-tool-btn${cabinetOpen ? ' is-active' : ''}`} onClick={() => actionsRef.current.openCabinet?.()} title={en ? 'Arrange my cabinet' : 'Mein Kabinett einrichten'} aria-label={en ? 'Arrange my cabinet' : 'Mein Kabinett einrichten'}>
              <Frame size={14} />
            </button>
            <button className="kh-tool-btn" onClick={() => togglePhotoMode(true)} title={en ? 'Photo mode (P)' : 'Foto-Modus mit DoF (P)'}>
              <Camera size={14} />
            </button>
            <button
              className={`kh-tool-btn${tourActive ? ' is-active' : ''}`}
              onClick={() => {
                if (!tourActive) { actionsRef.current.openTrails?.(); return; }
                stateRef.current.tour = false;
                setTourActive(false);
              }}
              title={tourActive ? (en ? 'End camera tour (T)' : 'Kamerafahrt beenden (T)') : (en ? 'Tours (T)' : 'Rundgänge und Kamerafahrt (T)')}
            >
              {tourActive ? <Square size={12} /> : <Play size={12} />}
              <span className="kh-hide-xs">{tourActive ? (en ? 'Stop' : 'Stopp') : (en ? 'Tours' : 'Rundgänge')}</span>
            </button>
            <button
              className={`kh-tool-btn${minimapOpen ? ' is-active' : ''}`}
              onClick={() => {
                const next = !minimapOpen;
                stateRef.current.minimap = next;
                setMinimapOpen(next);
                if (next) actionsRef.current.clearPrompt?.();
                setMinimapFloor(activeFloor);
              }}
              title={en ? 'Map and destinations (M)' : 'Grundriss & Teleport (M)'}
            >
              <MapIcon size={14} />
            </button>
          </div>

          {telescopeActive && (
            <div className="kh-telescope-overlay" aria-hidden="true">
              <div className="kh-telescope-ring" />
              <div className="kh-telescope-crosshair" />
              <div className="kh-telescope-labels">
                <span>EIGER 3967 M</span>
                <span>MÖNCH 4107 M</span>
                <span>JUNGFRAU 4158 M</span>
              </div>
              <div className="kh-telescope-hint">Maus schwenken · E / ESC beendet Fernrohr</div>
            </div>
          )}

          {inBoatActive && (
            <div className="kh-boat-hint">Holz-Ruderboot · WASD Rudern · Maus Umsehen · E / Space aussteigen, am Steg, an der Insel oder zum Schwimmen</div>
          )}

          {flyingActive && !inBoatActive && !telescopeActive && (
            <div className="kh-boat-hint">Flugmodus · WASD + Blickrichtung · Space Steigen · C Sinken · Shift Turbo · F Landen</div>
          )}

          {(inBoatActive || telescopeActive || sittingActive) && (
            <button className="kh-leave-btn" onClick={() => actionsRef.current.exitPosture?.()}>
              {inBoatActive ? 'Aussteigen' : telescopeActive ? 'Fernrohr beenden' : 'Aufstehen'}
            </button>
          )}

          {pointerLocked && <div className={`kh-reticle${nearbyArt || activePrompt ? ' is-active' : ''}`} aria-hidden="true" />}

          {toast && <div className="kh-toast" role="status">{toast}</div>}

          {showLockHint && !pointerLocked && !minimapOpen && !searchOpen && !tourActive && !photoMode && !activePrompt && !inBoatActive && !telescopeActive && !sittingActive && !flyingActive && !cabinetOpen && !trailOpen && !guestOpen && catalogSpread === null && !lift && (
            <div className="kh-lock-hint">Klick ins Bild für Maus-Steuerung · ESC löst Maus · F Fliegen · Space Hüpfen · C Ducken</div>
          )}

          {activePrompt && (
            <button
              className="kh-art-prompt"
              onClick={() => {
                if (activePrompt.kind === 'obj' && stateRef.current.nearbyInteractId) {
                  actionsRef.current.interactById?.(stateRef.current.nearbyInteractId);
                } else if (activePrompt.kind === 'bench' && stateRef.current.nearbyBenchIdx !== null) {
                  const b = SEATS[stateRef.current.nearbyBenchIdx];
                  stateRef.current.sitting = { x: b.x, y: b.y, z: b.z, yaw: stateRef.current.yaw };
                  setSittingActive(true);
                } else if (nearbyArt) {
                  openArtwork(nearbyArt);
                }
              }}
            >
              <span className="kh-art-prompt-cat">{activePrompt.subtitle}</span>
              <strong>{activePrompt.title}</strong>
              <span className="kh-art-prompt-cta">{touch ? activePrompt.cta.replace(/ · (E|Klick).*$/, '') : activePrompt.cta}</span>
            </button>
          )}

          {trail.active && !tourActive && !photoMode && !telescopeActive && !inBoatActive && !selectedArt && !lift && (
            <TrailHud state={trail} position={hudPosition} onOpen={() => actionsRef.current.openTrails?.()} />
          )}

          {/* Always-Visible Live Corner Minimap (requested explicitly!) */}
          <div className={`kh-corner-map${cornerMapVisible ? '' : ' is-collapsed'}`}>
            <div className="kh-corner-map-head">
              <button
                className="kh-corner-map-title"
                onClick={() => {
                  stateRef.current.minimap = true;
                  setMinimapOpen(true);
                  setMinimapFloor(activeFloor);
                }}
                title="Grossen Grundriss öffnen (M)"
              >
                <span className="kh-corner-floor">{activeFloor === -1 ? 'UG · −9 m' : activeFloor === 0 ? 'EG · 0 m' : 'OG · +5.6 m'}</span>
                <span className="kh-corner-expand">Grundriss ↗</span>
              </button>
              <button
                className="kh-corner-toggle"
                onClick={() => setCornerMapVisible((v) => !v)}
                title={cornerMapVisible ? 'Minimap einklappen' : 'Minimap einblenden'}
              >
                {cornerMapVisible ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            </div>
            {cornerMapVisible && (
              <svg
                viewBox={activeFloor === -1 ? '142 188 152 120' : '0 -122 448 484'}
                className="kh-corner-svg"
                onClick={() => {
                  stateRef.current.minimap = true;
                  setMinimapOpen(true);
                  if (document.pointerLockElement) document.exitPointerLock?.();
                  setMinimapFloor(activeFloor);
                }}
              >
                {activeFloor === 0 && (
                  <>
                    <rect x="0" y="-122" width="448" height="114" fill="#3a546d" opacity="0.52" />
                    <text x="115" y="-96" textAnchor="middle" className="kh-corner-label" style={{ fill: '#dbe8f5' }}>ALPENSEE</text>
                  </>
                )}
                <g transform="translate(0, 12)">
                  {activeFloor === 0 && (
                    <g transform={`translate(${mapX(34)}, ${ISLAND_MAP_Y})`}>
                      <ellipse cx="0" cy="0" rx="22" ry="11" fill="#4f6d4a" opacity="0.88" />
                      <rect x="-5" y="-4" width="10" height="8" fill="#8f7354" stroke="#e8decb" strokeWidth="0.8" />
                      <text x="0" y="20" textAnchor="middle" className="kh-corner-label" style={{ fill: '#dbe8f5', fontSize: '7px' }}>INSEL</text>
                    </g>
                  )}
                  {activeFloor === -1 ? (
                    <>
                      {/* Sammlerkabinett */}
                      <rect x={mapX(CABINET.x)} y={mapY(CABINET.z)} width={CABINET.w * 4} height={CABINET.d * 4} fill="#766047" stroke="#d4af68" strokeWidth="1.2" />
                      <rect x={mapX(CABINET.x + 2.3)} y={mapY(CABINET.z + 2.2)} width={3.4 * 4} height={2.6 * 4} fill="#dbe8f5" opacity="0.45" />
                      {/* Connecting passage */}
                      <rect x={mapX(CABINET.x + CABINET_DOOR_SPEC.x0)} y={mapY(CABINET.z + CABINET.d)} width={(CABINET_DOOR_SPEC.x1 - CABINET_DOOR_SPEC.x0) * 4} height={0.8 * 4 + 2} fill="#5e574d" />
                      {/* Schaulager & Restaurierungsatelier */}
                      <rect x={mapX(DEPOT.x)} y={mapY(DEPOT.z)} width={DEPOT.w * 4} height={DEPOT.d * 4} fill="#394047" stroke="#b9c0c7" strokeWidth="1.2" />
                      <rect x={mapX(DEPOT.x)} y={mapY(DEPOT.z)} width={PARTITION * 4} height={DEPOT.d * 4} fill="#4d555e" />
                      <line x1={mapX(DEPOT.x + PARTITION)} y1={mapY(DEPOT.z)} x2={mapX(DEPOT.x + PARTITION)} y2={mapY(DEPOT.z + 3.95)} stroke="#d4af68" strokeWidth="1.2" />
                      <line x1={mapX(DEPOT.x + PARTITION)} y1={mapY(DEPOT.z + 6.45)} x2={mapX(DEPOT.x + PARTITION)} y2={mapY(DEPOT.z + DEPOT.d)} stroke="#d4af68" strokeWidth="1.2" />
                      {Array.from({ length: RACK.count }, (_, ri) => (
                        <line key={ri} x1={mapX(DEPOT.x + RACK.x(ri))} y1={mapY(DEPOT.z + RACK.z0)} x2={mapX(DEPOT.x + RACK.x(ri))} y2={mapY(DEPOT.z + RACK.z1)} stroke="#cfd6dc" strokeWidth="0.9" />
                      ))}
                      {/* South shelves & Lift shaft */}
                      <rect x={mapX(DEPOT.x + 8.2)} y={mapY(DEPOT.z + 10.0)} width={11.0 * 4} height={0.9 * 4} fill="#8c6a43" />
                      <rect x={mapX(DEPOT.x + DEPOT.w - 0.5)} y={mapY(DEPOT.z + LIFT.z - LIFT.w / 2)} width={0.9 * 4} height={LIFT.w * 4} fill="#d4af68" />
                    </>
                  ) : (
                    <>
                      {/* Helvetia */}
                      <rect x={mapX(-54)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#e8e2d6" stroke="#8a7e6e" strokeWidth="2" />
                      <rect x={mapX(-42)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#a8c298" stroke="#4d6045" strokeWidth="1.5" />
                      {/* Oneiric */}
                      <rect x={mapX(18)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#1f242e" stroke="#b49257" strokeWidth="2" />
                      <rect x={mapX(30)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#0c1220" stroke="#c3a46e" strokeWidth="1.5" />
                      {activeFloor === 0 ? (
                        <>
                          {/* North Terrace, Seecafé & Wooden Pier */}
                          <rect x={mapX(-17.4)} y={mapY(-48.3)} width={34.8 * 4} height={11.3 * 4} fill="#b9b2a4" opacity="0.85" />
                          <rect x={mapX(12.1)} y={mapY(-40.2)} width={3.6 * 4} height={2.1 * 4} fill="#5b4634" stroke="#d4af68" strokeWidth="0.9" />
                          <rect x={mapX(-2.5)} y={mapY(-63.5)} width={5.0 * 4} height={15.2 * 4} fill="#8a6d4e" />
                          {/* South Forecourt Plaza, Park Gravel Walks & Fountain */}
                          <rect x={mapX(-26.6)} y={mapY(14.5)} width={3.2 * 4} height={34.5 * 4} fill="#8c9296" opacity="0.52" />
                          <rect x={mapX(23.4)} y={mapY(14.5)} width={3.2 * 4} height={34.5 * 4} fill="#8c9296" opacity="0.52" />
                          <rect x={mapX(-1.8)} y={mapY(45.0)} width={3.6 * 4} height={4.5 * 4} fill="#8c9296" opacity="0.58" />
                          <rect x={mapX(-21.0)} y={mapY(25.0)} width={42.0 * 4} height={20.0 * 4} fill="#a8a296" opacity="0.72" />
                          <circle cx={mapX(0)} cy={mapY(38.5)} r={3.2 * 4} fill="#4d7a8c" />
                          {/* WC Temple & Discovered Secret Vault */}
                          <rect x={mapX(8.5)} y={mapY(17.0)} width={9.0 * 4} height={7.8 * 4} fill="#4a5866" stroke="#c9a667" strokeWidth="1.5" />
                          {vaultFound && (
                            <rect x={mapX(-17.5)} y={mapY(17.0)} width={9.0 * 4} height={7.8 * 4} fill="#3d3018" stroke="#f0c869" strokeWidth="2" />
                          )}
                          <rect x={mapX(-10)} y={mapY(-37)} width={20 * 4} height={27 * 4} fill="#e2dbd0" stroke="#8a7e6e" />
                          <rect x={mapX(-13.7)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#c8bdaa" />
                          <rect x={mapX(10.3)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#c8bdaa" />
                          <rect x={mapX(-8.5)} y={mapY(16)} width={17 * 4} height={9 * 4} fill="#dad2c4" stroke="#8a7e6e" />
                          <circle cx={mapX(0)} cy={mapY(0)} r={16.8 * 4} fill="#e2dbd0" stroke="#8a7e6e" strokeWidth="2" />
                          <rect x={mapX(-19.5)} y={mapY(-4.4)} width={4 * 4} height={8.8 * 4} fill="#e2dbd0" />
                          <rect x={mapX(15.5)} y={mapY(-4.4)} width={4 * 4} height={8.8 * 4} fill="#7e7971" />
                          <rect x={mapX(-4.4)} y={mapY(14.5)} width={8.8 * 4} height={3.5 * 4} fill="#e2dbd0" />
                          <rect x={mapX(-9.5)} y={mapY(-14)} width={19 * 4} height={4 * 4} fill="#e2dbd0" />
                          <circle cx={mapX(0)} cy={mapY(0)} r={4.8 * 4} fill="#6b93a3" stroke="#5b5042" />
                        </>
                      ) : (
                        <>
                          <rect x={mapX(-18.2)} y={mapY(-26.2)} width={36.4 * 4} height={4.2 * 4} fill="#d7cebe" stroke="#7d7261" />
                          <rect x={mapX(-13.7)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#c8bdaa" />
                          <rect x={mapX(10.3)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#c8bdaa" />
                          <rect x={mapX(-19.5)} y={mapY(-4.4)} width={4 * 4} height={8.8 * 4} fill="#e2dbd0" />
                          <rect x={mapX(15.5)} y={mapY(-4.4)} width={4 * 4} height={8.8 * 4} fill="#7e7971" />
                          <path
                            d={`M ${mapX(-16.8)} ${mapY(-5)} A ${16.8 * 4} ${16.8 * 4} 0 0 0 ${mapX(16.8)} ${mapY(-5)} L ${mapX(12.3)} ${mapY(-5)} A ${12.3 * 4} ${12.3 * 4} 0 0 1 ${mapX(-12.3)} ${mapY(-5)} Z`}
                            fill="#d7cebe" stroke="#7d7261"
                          />
                        </>
                      )}
                    </>
                  )}
                  {/* Subtle FOV vision cone + player directional arrow */}
                  <PlayerMarker position={hudPosition} below={activeFloor === -1} compact />
                </g>
              </svg>
            )}
          </div>

          {!inBoatActive && !telescopeActive && !sittingActive && !minimapOpen && !searchOpen && catalogSpread === null && !cabinetOpen && !trailOpen && !guestOpen && (
            <div className="kh-touch-actions" role="group" aria-label="Bewegung">
              <button
                type="button"
                className={`kh-touch-pill${flyingActive ? ' is-active' : ''}`}
                aria-pressed={flyingActive}
                onClick={() => actionsRef.current.toggleFlight?.()}
              >
                {flyingActive ? (en ? 'Land' : 'Landen') : (en ? 'Fly' : 'Fliegen')}
              </button>
              <button
                type="button"
                className="kh-touch-pill"
                onPointerDown={() => {
                  if (stateRef.current.flying) stateRef.current.keys.add(' ');
                }}
                onPointerUp={() => { stateRef.current.keys.delete(' '); }}
                onPointerCancel={() => { stateRef.current.keys.delete(' '); }}
                onPointerLeave={() => { stateRef.current.keys.delete(' '); }}
                onClick={() => {
                  const st = stateRef.current;
                  if (!st.flying && st.jumpOffset < 0.03) st.jumpVel = isSwimming(st.playerY) ? 5.0 : 6.0;
                }}
              >
                {flyingActive ? 'Steigen' : 'Hüpfen'}
              </button>
              <button
                type="button"
                className={`kh-touch-pill${crouchingActive ? ' is-active' : ''}`}
                aria-pressed={flyingActive ? undefined : crouchingActive}
                onPointerDown={() => {
                  if (stateRef.current.flying) stateRef.current.keys.add('c');
                }}
                onPointerUp={() => {
                  if (stateRef.current.flying) stateRef.current.keys.delete('c');
                }}
                onPointerCancel={() => {
                  if (stateRef.current.flying) stateRef.current.keys.delete('c');
                }}
                onPointerLeave={() => {
                  if (stateRef.current.flying) stateRef.current.keys.delete('c');
                }}
                onClick={() => {
                  if (stateRef.current.flying) return;
                  const next = !stateRef.current.crouching;
                  stateRef.current.crouching = next;
                  setCrouchingActive(next);
                }}
              >
                {flyingActive ? 'Sinken' : 'Ducken'}
              </button>
            </div>
          )}

          <div className="kh-mobile-sticks">
            <AnalogStick label="Gehen" onChange={(x, y) => {
              const stick = stateRef.current.stickMove;
              stick.x = x;
              stick.y = y;
            }} />
            <AnalogStick label="Blick" onChange={(x, y) => {
              const stick = stateRef.current.stickLook;
              stick.x = x;
              stick.y = y;
            }} />
          </div>
        </>
      )}

      {/* Interactive Photo Mode Overlay (Rule-of-Thirds + DoF / Exposure / FOV + Save PNG!) */}
      {entered && photoMode && !selectedArt && (
        <div className="kh-photo-overlay">
          <div className="kh-thirds-grid" aria-hidden="true">
            <span className="v1" /><span className="v2" />
            <span className="h1" /><span className="h2" />
          </div>
          <div className="kh-photo-dock">
            <label>
              <span>Tiefenschärfe</span>
              <input
                type="checkbox"
                checked={photoParams.dofEnabled}
                onChange={(e) => updatePhotoParams({ dofEnabled: e.target.checked })}
              />
            </label>
            <label>
              <span>Fokus {photoParams.focus.toFixed(1)}m</span>
              <input
                type="range" min={2} max={40} step={0.5}
                value={photoParams.focus}
                onChange={(e) => updatePhotoParams({ focus: Number(e.target.value) })}
              />
            </label>
            <label>
              <span>Blende f/{Math.max(1.4, (0.0042 / Math.max(0.00015, photoParams.aperture))).toFixed(1)}</span>
              <input
                type="range" min={0.0001} max={0.002} step={0.00005}
                value={photoParams.aperture}
                onChange={(e) => updatePhotoParams({ aperture: Number(e.target.value) })}
              />
            </label>
            <label>
              <span>Belichtung {photoParams.exposure.toFixed(2)}×</span>
              <input
                type="range" min={0.6} max={1.4} step={0.05}
                value={photoParams.exposure}
                onChange={(e) => updatePhotoParams({ exposure: Number(e.target.value) })}
              />
            </label>
            <label>
              <span>FOV {photoParams.fov}°</span>
              <input
                type="range" min={35} max={74} step={1}
                value={photoParams.fov}
                onChange={(e) => updatePhotoParams({ fov: Number(e.target.value) })}
              />
            </label>
            <button className="kh-tool-btn is-active" onClick={() => actionsRef.current.capturePhoto?.()}>
              <Download size={14} /><span>PNG</span>
            </button>
            <button className="kh-tool-btn" onClick={() => togglePhotoMode(false)}>
              <X size={14} /><span>Beenden</span>
            </button>
          </div>
        </div>
      )}

      {lift && (
        <div className={`kh-lift${lift.shut ? ' is-shut' : ''}`} role="status">
          <div className="kh-lift-sign">{lift.down ? '↓ Untergeschoss' : '↑ Eingangshalle'}</div>
        </div>
      )}
      {entered && cabinetOpen && (
        <CabinetPanel
          own={cabinet} guest={guestCabinet} collection={orderedArt}
          onChange={(own) => applyCabinet(own, guestCabinet)}
          onKeep={() => { if (guestCabinet) applyCabinet(guestCabinet); }}
          onDropGuest={() => applyCabinet(cabinet)}
          onVisit={() => actionsRef.current.visitCabinet?.()}
          onClose={() => actionsRef.current.closeCatalog?.()}
          onNote={showToast}
        />
      )}
      {entered && trailOpen && (
        <TrailPanel
          state={trail} collection={orderedArt} cabinetFull={cabinet.works.some(Boolean)}
          onTake={(id) => { applyTrail({ ...trail, active: id }); if (id) actionsRef.current.closeCatalog?.(); }}
          onClear={(t) => applyTrail(clearTrail(trail, t))}
          onHang={(t) => {
            applyCabinet({ ...cabinet, title: t.name, works: cabinet.works.map((_, i) => t.stops[i]?.art ?? null) }, null);
            actionsRef.current.closeCatalog?.();
            actionsRef.current.openCabinet?.();
          }}
          onRide={() => { actionsRef.current.closeCatalog?.(); stateRef.current.tour = true; stateRef.current.manualCam = false; setTourActive(true); }}
          onClose={() => actionsRef.current.closeCatalog?.()}
        />
      )}
      {entered && guestCabinet && !cabinetOpen && !selectedArt && !photoMode && zone.id !== 'cabinet' && !lift && !shareSeen && (
        <div className="kh-share-card" role="status">
          <p>Jemand hat für Sie gehängt: <strong>{guestCabinet.title || 'Ein geteiltes Kabinett'}</strong></p>
          <button onClick={() => { setShareSeen(true); actionsRef.current.visitCabinet?.(); }}>Anschauen</button>
          <button className="is-quiet" onClick={() => setShareSeen(true)}>Später</button>
        </div>
      )}
      {entered && guestOpen && <GuestBook onClose={() => actionsRef.current.closeCatalog?.()} onSigned={(all) => guestBookRef.current(all)} />}

      {/* 2-Page Museum Exhibition Catalog Reader Modal */}
      {entered && catalogSpread !== null && !selectedArt && (() => {
        const sp = CATALOG_SPREADS[catalogSpread] ?? CATALOG_SPREADS[0];
        const wingItems = orderedArt.filter((a) => {
          const cat = CATEGORIES.find((c) => c.id === a.category);
          return cat?.wing === sp.plateWing;
        });
        const plateArt = wingItems[sp.plateOffset % Math.max(1, wingItems.length)] ?? orderedArt[0];
        return (
          <MuseumDialog label="Ausstellungskatalog"
            className="kh-catalog-backdrop"
            onDismiss={() => actionsRef.current.closeCatalog?.()}
          >
            <div className="kh-catalog-shell" onClick={(e) => e.stopPropagation()}>
              <button
                className="kh-catalog-close"
                onClick={() => actionsRef.current.closeCatalog?.()}
                aria-label="Katalog schließen"
              >
                <X size={18} />
              </button>
              <div className="kh-catalog-book">
                <div className="kh-catalog-page is-left">
                  <div className="kh-catalog-head">
                    <span>Kunsthalle Trapanotto · Edition XI</span>
                    <span>Kapitel {sp.chapter}</span>
                  </div>
                  <p className="kh-catalog-kicker">{sp.kicker}</p>
                  <h2 className="kh-catalog-title">{sp.title}</h2>
                  <p className="kh-catalog-subtitle">{sp.subtitle}</p>
                  <div className="kh-catalog-rule" />
                  <p className="kh-catalog-body">{sp.body}</p>
                  <blockquote className="kh-catalog-quote">{sp.quote}</blockquote>
                  <dl className="kh-catalog-specs">
                    {sp.specs.map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="kh-catalog-folio">{sp.pages.split(' — ')[0]}</div>
                </div>
                <div className="kh-catalog-spine" aria-hidden="true" />
                <div className="kh-catalog-page is-right">
                  <div className="kh-catalog-head">
                    <span>Monografie · Sammlung</span>
                    <span>2026</span>
                  </div>
                  <div className="kh-catalog-plate-wrap">
                    {plateArt && (
                      <img
                        className="kh-catalog-plate"
                        src={assetUrl(plateArt.src)}
                        alt={plateArt.title}
                      />
                    )}
                    <div className="kh-catalog-plate-meta">
                      <strong>{plateArt ? plateArt.title : sp.title}</strong>
                      <span>{sp.plateCaption}</span>
                    </div>
                  </div>
                  <div className="kh-catalog-folio is-right">{sp.pages.split(' — ')[1]}</div>
                </div>
              </div>
              <div className="kh-catalog-nav">
                <button
                  className="kh-catalog-nav-btn"
                  onClick={() => actionsRef.current.turnCatalog?.(-1)}
                  aria-label="Vorherige Doppelseite"
                >
                  <ArrowLeft size={16} />
                  <span>Zurück</span>
                </button>
                <div className="kh-catalog-dots" role="tablist" aria-label="Katalog-Kapitel">
                  {CATALOG_SPREADS.map((item, idx) => (
                    <button
                      key={item.id}
                      role="tab"
                      aria-selected={idx === catalogSpread}
                      className={`kh-catalog-dot${idx === catalogSpread ? ' is-active' : ''}`}
                      onClick={() => {
                        setCatalogSpread(idx);
                        actionsRef.current.turnCatalog?.(0);
                      }}
                      title={item.title}
                    />
                  ))}
                </div>
                <button
                  className="kh-catalog-nav-btn"
                  onClick={() => actionsRef.current.turnCatalog?.(1)}
                  aria-label="Nächste Doppelseite"
                >
                  <span>Weiter</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            </div>
          </MuseumDialog>
        );
      })()}

      {/* 200-Artwork Search & Quick-Jump Modal (K) */}
      {entered && searchOpen && !selectedArt && (
        <MuseumDialog label={en ? 'Search works' : 'Werkesuche'}
          className="kh-search-backdrop"
          onDismiss={() => {
            stateRef.current.search = false;
            setSearchOpen(false);
          }}
        >
          <div className="kh-search-card" lang={collection.language} onClick={(e) => e.stopPropagation()}>
            <div className="kh-minimap-header" style={{ marginBottom: 4 }}>
              <div>
                <p className="kh-kicker">{en ? 'Collection · 200 works' : 'Sammlung · 200 Werke'}</p>
                <h2>{en ? 'Search works' : 'Werke suchen'}</h2>
              </div>
              <button
                className="kh-icon-close"
                onClick={() => {
                  stateRef.current.search = false;
                  setSearchOpen(false);
                }}
                aria-label={en ? 'Close search' : 'Suche schließen'}
              >
                <X size={18} />
              </button>
            </div>
            <CollectionFilters model={collection} />
            <div className="kh-search-grid-wrap">
              <div className="kh-search-grid" ref={searchGrid}>
                {results.map((art) => {
                  const cat = CATEGORIES.find((c) => c.id === art.category);
                  const slot = PAINTING_SLOTS.find((s) => s.id === art.id);
                  return (
                    <button
                      key={art.id}
                      className="kh-search-item"
                      onClick={() => {
                        if (slot) actionsRef.current.teleport?.(slot.standPos, slot.inspectionPoint);
                        stateRef.current.search = false;
                        setSearchOpen(false);
                      }}
                    >
                      <img src={assetUrl(art.thumb ?? art.src)} alt="" loading="lazy" />
                      <strong>{art.title}</strong>
                      <span>{cat?.name} · {slot?.floor === 1 ? (en ? 'Upper floor' : 'OG') : (en ? 'Ground floor' : 'EG')}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </MuseumDialog>
      )}

      {/* Full Interactive Three-Level Architectural Floorplan Modal */}
      {entered && minimapOpen && !selectedArt && (
        <MuseumDialog label="Grundriss"
          className="kh-minimap-backdrop"
          onDismiss={() => {
            stateRef.current.minimap = false;
            setMinimapOpen(false);
          }}
        >
          <div className="kh-minimap-card" onClick={(e) => e.stopPropagation()}>
            <div className="kh-minimap-header">
              <div>
                <p className="kh-kicker">Orientierung</p>
                <h2>Architektur-Grundriss</h2>
              </div>
              <div className="kh-floor-tabs">
                <button aria-pressed={minimapFloor === -1} className={minimapFloor === -1 ? 'is-active' : ''} onClick={() => setMinimapFloor(-1)}>
                  Untergeschoss (−9 m)
                </button>
                <button aria-pressed={minimapFloor === 0} className={minimapFloor === 0 ? 'is-active' : ''} onClick={() => setMinimapFloor(0)}>
                  Erdgeschoss (0 m)
                </button>
                <button aria-pressed={minimapFloor === 1} className={minimapFloor === 1 ? 'is-active' : ''} onClick={() => setMinimapFloor(1)}>
                  Mezzanin (+5.6 m)
                </button>
                <button
                  className="kh-icon-close"
                  onClick={() => {
                    stateRef.current.minimap = false;
                    setMinimapOpen(false);
                  }}
                  aria-label="Grundriss schliessen"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <svg viewBox={minimapFloor === -1 ? '142 188 152 120' : '0 -116 448 478'} className="kh-map-svg">
              {minimapFloor === -1 ? (
                <text x="218" y="198" textAnchor="middle" style={{ fontSize: '4.2px', letterSpacing: '0.9px', fill: '#c8bfb0', fontWeight: 600 }}>
                  UNTERGESCHOSS · −9 M
                </text>
              ) : minimapFloor === 0 ? (
                <>
                  <rect x="0" y="-116" width="448" height="138" fill="#46627a" opacity="0.55" />
                  <text x="118" y="-92" textAnchor="middle" className="kh-map-label-sm" style={{ fill: '#e8f1f8' }}>
                    ALPENPANORAMA &amp; SEE
                  </text>
                </>
              ) : null}
              <g transform={minimapFloor === -1 ? 'translate(0, 12)' : 'translate(0, 18)'}>
                {minimapFloor === 0 && (
                  <g transform={`translate(${mapX(34)}, ${ISLAND_MAP_Y})`}>
                    <ellipse cx="0" cy="0" rx="22" ry="9" fill="#53724d" opacity="0.9" />
                    <rect x="-4" y="-3" width="8" height="6" fill="#8f7354" stroke="#efe6d5" strokeWidth="0.7" />
                    <text x="0" y="17" textAnchor="middle" className="kh-map-label-xs" style={{ fill: '#e8f1f8' }}>SEEPAVILLON</text>
                  </g>
                )}
                {minimapFloor === -1 ? (
                  <>
                    {/* Sammlerkabinett */}
                    <rect x={mapX(CABINET.x)} y={mapY(CABINET.z)} width={CABINET.w * 4} height={CABINET.d * 4} fill="#766047" stroke="#d4af68" strokeWidth="1.1" />
                    <rect x={mapX(CABINET.x + 2.3)} y={mapY(CABINET.z + 2.2)} width={3.4 * 4} height={2.6 * 4} fill="#dbe8f5" opacity="0.35" stroke="#c9d9e8" strokeWidth="0.5" />
                    <rect x={mapX(CABINET.x + 3.0)} y={mapY(CABINET.z + 3.05)} width={2.0 * 4} height={0.9 * 4} fill="#a89477" />
                    {/* Connecting door passage */}
                    <rect x={mapX(CABINET.x + CABINET_DOOR_SPEC.x0)} y={mapY(CABINET.z + CABINET.d)} width={(CABINET_DOOR_SPEC.x1 - CABINET_DOOR_SPEC.x0) * 4} height={0.9 * 4} fill="#665846" />
                    {/* Schaulager & Restaurierungsatelier */}
                    <rect x={mapX(DEPOT.x)} y={mapY(DEPOT.z)} width={DEPOT.w * 4} height={DEPOT.d * 4} fill="#363c44" stroke="#b9c0c7" strokeWidth="1.1" />
                    <rect x={mapX(DEPOT.x)} y={mapY(DEPOT.z)} width={PARTITION * 4} height={DEPOT.d * 4} fill="#4a535d" />
                    {/* Glass partition wall with central doorway */}
                    <line x1={mapX(DEPOT.x + PARTITION)} y1={mapY(DEPOT.z)} x2={mapX(DEPOT.x + PARTITION)} y2={mapY(DEPOT.z + 3.95)} stroke="#d4af68" strokeWidth="1.2" />
                    <line x1={mapX(DEPOT.x + PARTITION)} y1={mapY(DEPOT.z + 6.45)} x2={mapX(DEPOT.x + PARTITION)} y2={mapY(DEPOT.z + DEPOT.d)} stroke="#d4af68" strokeWidth="1.2" />
                    {/* 14 sliding painting racks */}
                    {Array.from({ length: RACK.count }, (_, ri) => (
                      <line key={ri} x1={mapX(DEPOT.x + RACK.x(ri))} y1={mapY(DEPOT.z + RACK.z0)} x2={mapX(DEPOT.x + RACK.x(ri))} y2={mapY(DEPOT.z + RACK.z1)} stroke="#d7dee5" strokeWidth="0.9" />
                    ))}
                    <text x={mapX(DEPOT.x + RACK.x(6.5))} y={mapY(DEPOT.z + RACK.z1) + 4.8} textAnchor="middle" style={{ fontSize: '2.8px', letterSpacing: '0.45px', fill: '#aeb8c2', fontWeight: 600 }}>14 GEMÄLDEGITTER</text>
                    {/* Studio table, easel, south heavy shelves, plan chests & lift shaft */}
                    <rect x={mapX(DEPOT.x + 2.5)} y={mapY(DEPOT.z + 6.75)} width={2.5 * 4} height={1.2 * 4} fill="#7d6447" />
                    <rect x={mapX(DEPOT.x + 0.72)} y={mapY(DEPOT.z + 4.5)} width={0.4 * 4} height={1.4 * 4} fill="#d4af68" />
                    <rect x={mapX(DEPOT.x + 8.2)} y={mapY(DEPOT.z + 10.0)} width={11.0 * 4} height={0.9 * 4} fill="#8f6b42" />
                    <rect x={mapX(DEPOT.x + 9.4)} y={mapY(DEPOT.z + 7.95)} width={2.73 * 4} height={0.9 * 4} fill="#50666e" />
                    <rect x={mapX(DEPOT.x + DEPOT.w - 0.5)} y={mapY(DEPOT.z + LIFT.z - LIFT.w / 2)} width={0.9 * 4} height={LIFT.w * 4} fill="#d4af68" />
                    <text x={mapX(DEPOT.x + DEPOT.w + 2.2)} y={mapY(DEPOT.z + LIFT.z + 0.4)} textAnchor="start" className="kh-map-label-xs" style={{ fill: '#d4af68', fontSize: '3.6px', letterSpacing: '0.4px' }}>LIFT</text>
                  </>
                ) : (
                  <>
                    <rect x={mapX(-54)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#ede7dc" stroke="#8a7e6e" strokeWidth="1.5" />
                    <rect x={mapX(-42)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#b7cba9" stroke="#53664b" strokeWidth="1.2" />
                    {minimapFloor === 1 && (
                      <text x={mapX(-36)} y={mapY(-5.5)} textAnchor="middle" className="kh-map-label-xs" style={{ fill: '#273425' }}>LICHTHOF</text>
                    )}
                    <rect x={mapX(18)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#1d222b" stroke="#b49257" strokeWidth="1.5" />
                    <rect x={mapX(30)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#0c1220" stroke="#c3a46e" strokeWidth="1.2" />
                    <text x={mapX(36)} y={mapY(-5.5)} textAnchor="middle" className="kh-map-label-xs" style={{ fill: '#ebd5a7' }}>SPIEGEL</text>

                    {minimapFloor === 0 ? (
                      <>
                        <rect x={mapX(-17.4)} y={mapY(-48.3)} width={34.8 * 4} height={11.3 * 4} fill="#b9b2a4" opacity="0.62" />
                        <rect x={mapX(-2.5)} y={mapY(-63.5)} width={5.0 * 4} height={15.2 * 4} fill="#8a6d4e" />
                        <rect x={mapX(12.1)} y={mapY(-40.2)} width={3.6 * 4} height={2.1 * 4} fill="#5b4634" stroke="#d4af68" strokeWidth="0.9" />
                        {/* South Forecourt Plaza, Park Gravel Walks, Fountain, WC-Tempel & conditional Secret Vault */}
                        <rect x={mapX(-26.6)} y={mapY(14.5)} width={3.2 * 4} height={34.5 * 4} fill="#8c9296" opacity="0.52" />
                        <rect x={mapX(23.4)} y={mapY(14.5)} width={3.2 * 4} height={34.5 * 4} fill="#8c9296" opacity="0.52" />
                        <rect x={mapX(-1.8)} y={mapY(45.0)} width={3.6 * 4} height={4.5 * 4} fill="#8c9296" opacity="0.58" />
                        <rect x={mapX(-21.0)} y={mapY(25.0)} width={42.0 * 4} height={20.0 * 4} fill="#a8a296" opacity="0.72" stroke="#8a7e6e" strokeWidth="1" />
                        <circle cx={mapX(0)} cy={mapY(38.5)} r={3.2 * 4} fill="#4d7a8c" stroke="#645848" strokeWidth="0.9" />
                        <rect x={mapX(8.5)} y={mapY(17.0)} width={9.0 * 4} height={7.8 * 4} fill="#4a5866" stroke="#c9a667" strokeWidth="1.2" />
                        {vaultFound && (
                          <rect x={mapX(-17.5)} y={mapY(17.0)} width={9.0 * 4} height={7.8 * 4} fill="#3d3018" stroke="#f0c869" strokeWidth="1.4" />
                        )}
                        <rect x={mapX(-10)} y={mapY(-37)} width={20 * 4} height={27 * 4} fill="#e5dfd5" stroke="#8a7e6e" />
                        <rect x={mapX(-13.7)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#cfc4b0" stroke="#7d7261" />
                        <rect x={mapX(10.3)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#cfc4b0" stroke="#7d7261" />
                        <rect x={mapX(-8.5)} y={mapY(16)} width={17 * 4} height={9 * 4} fill="#dcd4c6" stroke="#8a7e6e" />
                        <rect x={mapX(LIFT_ABOVE.x - 0.45)} y={mapY(LIFT_ABOVE.z - 0.65)} width={0.9 * 4} height={1.3 * 4} fill="#d4af68" />
                        <text x={mapX(LIFT_ABOVE.x - 0.75)} y={mapY(LIFT_ABOVE.z) + 1.6} textAnchor="end" className="kh-map-label-xs" style={{ fill: '#6b4f20', fontSize: '4.6px' }}>LIFT</text>
                        <circle cx={mapX(0)} cy={mapY(0)} r={16.8 * 4} fill="#e5dfd5" stroke="#8a7e6e" strokeWidth="1.5" />
                        <rect x={mapX(-19.5)} y={mapY(-4.4)} width={4 * 4} height={8.8 * 4} fill="#e5dfd5" />
                        <rect x={mapX(15.5)} y={mapY(-4.4)} width={4 * 4} height={8.8 * 4} fill="#7e7971" />
                        <rect x={mapX(-4.4)} y={mapY(14.5)} width={8.8 * 4} height={3.5 * 4} fill="#e5dfd5" />
                        <rect x={mapX(-9.5)} y={mapY(-14)} width={19 * 4} height={4 * 4} fill="#e5dfd5" />
                        <circle cx={mapX(0)} cy={mapY(0)} r={4.8 * 4} fill="#769aa8" stroke="#645848" />
                      </>
                    ) : (
                      <>
                        <rect x={mapX(-18.2)} y={mapY(-26.2)} width={36.4 * 4} height={4.2 * 4} fill="#d7cebe" stroke="#7d7261" />
                        <rect x={mapX(-13.7)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#cfc4b0" stroke="#7d7261" />
                        <rect x={mapX(10.3)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#cfc4b0" stroke="#7d7261" />
                        <rect x={mapX(-19.5)} y={mapY(-4.4)} width={4 * 4} height={8.8 * 4} fill="#e5dfd5" />
                        <rect x={mapX(15.5)} y={mapY(-4.4)} width={4 * 4} height={8.8 * 4} fill="#7e7971" />
                        <path
                          d={`M ${mapX(-16.8)} ${mapY(-5)} A ${16.8 * 4} ${16.8 * 4} 0 0 0 ${mapX(16.8)} ${mapY(-5)} L ${mapX(12.3)} ${mapY(-5)} A ${12.3 * 4} ${12.3 * 4} 0 0 1 ${mapX(-12.3)} ${mapY(-5)} Z`}
                          fill="#d7cebe" stroke="#7d7261"
                        />
                      </>
                    )}
                  </>
                )}

                {[...LANDMARKS, ...(vaultFound ? [{ id: 'vault', label: 'Schatzkammer', subtitle: 'Geheimer Tresor', pos: [-10.4, 0, 20.9] as [number, number, number], lookAt: [-13.2, 1.8, 20.9] as [number, number, number], floor: 0 as const }] : [])].filter((lm) => lm.floor === minimapFloor).map((lm) => {
                  const isUG = minimapFloor === -1;
                  const ly = isUG
                    ? lm.id === 'cabinet'
                      ? mapY(lm.pos[2]) - 6
                      : lm.id === 'studio'
                        ? mapY(lm.pos[2]) - 6
                        : mapY(lm.pos[2]) + 7.5
                    : lm.id === 'helvetia-gf' || lm.id === 'entry' || lm.id === 'oneiric-gf' || lm.id === 'seecafe' || lm.id === 'oneiric-upper'
                      ? mapY(lm.pos[2]) - 10
                      : lm.id === 'skybridge'
                        ? mapY(lm.pos[2]) - 11.5
                        : lm.id === 'rotunda-balcony'
                          ? mapY(lm.pos[2]) + 15
                          : lm.id === 'courtyard'
                            ? mapY(lm.pos[2]) - 10
                            : lm.id === 'wc-temple'
                              ? mapY(lm.pos[2]) + 11.5
                              : lm.id === 'south-plaza'
                                ? mapY(lm.pos[2]) - 9
                                : mapY(lm.pos[2]) + 14;
                  const lx = isUG
                    ? lm.id === 'cabinet'
                      ? mapX(lm.pos[0]) - 2
                      : lm.id === 'studio'
                        ? mapX(lm.pos[0]) + 1
                        : mapX(lm.pos[0]) - 1
                    : lm.id === 'stairs-w' ? mapX(lm.pos[0]) + 28 :
                      lm.id === 'oneiric-gf' ? mapX(lm.pos[0]) + 24 :
                      lm.id === 'oneiric-upper' ? mapX(lm.pos[0]) + 22 :
                      lm.id === 'helvetia-upper' ? mapX(lm.pos[0]) - 22 :
                      lm.id === 'courtyard' ? mapX(lm.pos[0]) :
                      lm.id === 'wc-temple' ? mapX(13.2) :
                      lm.id === 'vault' ? mapX(-13.2) :
                      lm.id === 'south-plaza' ? mapX(lm.pos[0]) + 10 :
                      lm.id === 'seecafe' ? mapX(lm.pos[0]) + 18 :
                      mapX(lm.pos[0]);
                  const labelText =
                    lm.id === 'oneiric-gf' ? 'Spiegelhalle' :
                    lm.id === 'courtyard' ? 'Lichthof' :
                    lm.id === 'stairs-w' ? 'Treppe' :
                    lm.id === 'studio' ? 'Atelier' :
                    lm.id === 'cabinet' ? 'Kabinett' :
                    lm.label;
                  const isLightLabel = isUG || lm.pos[0] > 18 || lm.id === 'wc-temple' || lm.id === 'vault' || lm.id === 'seecafe' || lm.id === 'lake-pier' || lm.id === 'skybridge' || lm.id === 'rotunda-balcony';
                  return (
                    <g
                      key={lm.id}
                      className="kh-map-pin"
                      role="button"
                      tabIndex={0}
                      aria-label={lm.label}
                      onClick={() => visitLandmark(lm)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          visitLandmark(lm);
                        }
                      }}
                    >
                      <circle cx={mapX(lm.pos[0])} cy={mapY(lm.pos[2])} r={isUG ? 2.6 : 5.5} fill="#a8844c" stroke="#fff" strokeWidth={isUG ? 0.7 : 1.4} />
                      <text
                        x={lx}
                        y={ly}
                        textAnchor="middle"
                        className="kh-map-pin-label"
                        fill={isLightLabel ? '#f1e7d5' : '#222624'}
                        stroke={isLightLabel ? 'rgba(15,18,24,0.82)' : 'rgba(244,239,230,0.85)'}
                        strokeWidth={isUG ? 1.2 : 2.2}
                        style={isUG ? { fontSize: '3.6px' } : undefined}
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}

                {activeFloor === minimapFloor && (
                  <PlayerMarker position={hudPosition} below={minimapFloor === -1} />
                )}
              </g>
            </svg>
            <p className="kh-minimap-tip">Wähle einen goldenen Punkt, um direkt dorthin zu wechseln.</p>
            {/* Fingers need bigger targets than the pins on a phone-sized plan */}
            <div className="kh-minimap-places">
              {[...LANDMARKS, ...(vaultFound ? [{ id: 'vault', label: 'Schatzkammer', subtitle: 'Geheimer Tresor', pos: [-10.4, 0, 20.9] as [number, number, number], lookAt: [-13.2, 1.8, 20.9] as [number, number, number], floor: 0 as const }] : [])].filter((lm) => lm.floor === minimapFloor).map((lm) => (
                <button
                  key={lm.id}
                  onClick={() => visitLandmark(lm)}
                >
                  {lm.label}
                </button>
              ))}
            </div>
          </div>
        </MuseumDialog>
      )}

      {/* Full-Screen Luxury Artwork Lightbox */}
      {selectedArt && (
        <MuseumDialog label={en ? 'Work details' : 'Werkansicht'} className="kh-lightbox" onDismiss={closeArtwork}>
          <button className="kh-lb-close" onClick={closeArtwork} aria-label={en ? 'Close' : 'Schliessen'}>
            <X size={24} />
          </button>
          <button
            className="kh-lb-zoom"
            onClick={(e) => {
              e.stopPropagation();
              setZoomed((z) => !z);
            }}
            aria-label={zoomed ? (en ? 'Zoom out' : 'Verkleinern') : (en ? 'Zoom in' : 'Vergrössern')}
          >
            {zoomed ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
          </button>
          <button
            className="kh-lb-nav prev"
            onClick={(e) => {
              e.stopPropagation();
              changeArtwork(-1);
            }}
            aria-label={en ? 'Previous work' : 'Vorheriges Werk'}
          >
            <ArrowLeft size={26} />
          </button>
          <button
            className="kh-lb-nav next"
            onClick={(e) => {
              e.stopPropagation();
              changeArtwork(1);
            }}
            aria-label={en ? 'Next work' : 'Nächstes Werk'}
          >
            <ArrowRight size={26} />
          </button>

          <div
            className={`kh-lb-stage${zoomed ? ' is-zoomed' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              setZoomed((z) => !z);
            }}
          >
            <img
              key={selectedArt.id}
              src={assetUrl(selectedArt.src)}
              alt={selectedArt.title}
              onError={(e) => {
                // Weak connection: the small version is better than a broken picture
                const img = e.currentTarget;
                if (!selectedArt.thumb || img.dataset.fallback) return;
                img.dataset.fallback = '1';
                img.src = assetUrl(selectedArt.thumb);
              }}
            />
          </div>

          <div className="kh-lb-caption" lang={collection.language} aria-live="polite" onClick={(e) => e.stopPropagation()}>
            <span className="kh-lb-meta">
              {selectedCat?.wing === 'oneiric' ? 'Oneiric' : 'Helvetia'} · {selectedCat?.name} · {en ? 'Work' : 'Werk'}{' '}
              {selectedIdx + 1} / {sequence.length}
            </span>
            <h2>{selectedArt.title}</h2>
            <WorkInfo model={collection} art={selectedArt} />
            {freshStamp === selectedArt.id && trailOf(trail) && (
              <div className="kh-lb-stamp" role="status">
                <Stamp day={trail.stamps[freshStamp]} turn={trailOf(trail)!.stops.findIndex((s) => s.art === freshStamp)} fresh />
                <p>{stampsOn(trail, trailOf(trail)!) === 6 ? <button onClick={() => { closeArtwork(); actionsRef.current.openTrails?.(); }}>Karte voll, ansehen</button> : `Gefunden: ${stampsOn(trail, trailOf(trail)!)} von 6 auf «${trailOf(trail)!.name}»`}</p>
              </div>
            )}
            <button
              className={`kh-lb-keep${cabinet.works.includes(selectedArt.id) ? ' is-on' : ''}`}
              aria-pressed={cabinet.works.includes(selectedArt.id)}
              onClick={() => {
                const { state, done } = toggleWork(cabinet, selectedArt.id);
                if (done !== 'full') applyCabinet(state, guestCabinet);
                const left = state.works.filter((w) => !w).length;
                showToast(done === 'full' ? 'Alle acht Plätze im Kabinett sind belegt.' : done === 'taken' ? 'Aus dem Kabinett genommen.' : left ? `Hängt in Ihrem Kabinett, noch ${left} ${left === 1 ? 'Platz' : 'Plätze'} frei.` : 'Hängt in Ihrem Kabinett, alle Plätze sind belegt.');
              }}
            >
              <Frame size={15} /> {cabinet.works.includes(selectedArt.id) ? (en ? 'In your cabinet' : 'Hängt in Ihrem Kabinett') : (en ? 'Add to cabinet' : 'Ins Kabinett hängen')}
            </button>
          </div>
        </MuseumDialog>
      )}
    </main>
  );
}
