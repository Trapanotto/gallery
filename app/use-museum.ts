import { useEffect, useLayoutEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react';
import { useCollection } from '@/components/collection';
import { createHudPosition, mapFloor } from '@/lib/museum/hud-position';
import { DIMENSIONS, PAINTING_SLOTS, type LightingMood, type QualityPreset, type TourLandmark, type WeatherMode } from '@/lib/museum/architecture-spec';
import { type ZoneInfo } from '@/lib/museum/navigation';
import { readGuestBook } from '@/lib/museum/guest-book';
import { isBelow } from '@/lib/museum/depot-spec';
import { cabinetFromLink, emptyCabinet, readCabinet, saveCabinet, type CabinetState } from '@/lib/museum/cabinet-store';
import { readTrail, saveTrail, stamp, type TrailState } from '@/lib/museum/trails';
import { type ArtItem } from '@/lib/museum/artworks';
import { type PhotoParams } from '@/lib/museum/lighting';
import { QUALITY_ORDER } from '@/lib/museum/device-profile';

import { createVisitor } from '@/lib/museum/visitor';
import { resumeWalk } from '@/lib/museum/recovery';
import { useEntrance } from './entrance';

export type MuseumBindings = ReturnType<typeof useMuseum>['bindings'];

export function useMuseum(setError: (message: string) => void) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState(10);
  const [entered, setEntered] = useState(false);
  const [mood, setMood] = useState<LightingMood>('morning');
  const [weather, setWeather] = useState<WeatherMode>('clear');
  const [quality, setQuality] = useState<QualityPreset>('high');
  const [automatic, setAutomatic] = useState(true);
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

  const [visitor] = useState(createVisitor);
  const stateRef = useRef(visitor);
  const actionsRef = useRef<{
    setMood?: (m: LightingMood) => void;
    setWeather?: (w: WeatherMode) => void;
    setQuality?: (q: QualityPreset) => void;
    resetQuality?: () => void;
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
    stateRef.current.userSelectedQuality = manual;
    setAutomatic(!manual);
    setQuality(nextQ);
    actionsRef.current.setQuality?.(nextQ);
  }, []);

  const chooseQuality = useCallback((value: string) => {
    if (value === 'auto') actionsRef.current.resetQuality?.();
    else if (QUALITY_ORDER.includes(value as QualityPreset)) applyQuality(value as QualityPreset);
  }, [applyQuality]);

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

  useEntrance(ready, entered, loadProgress, enterMuseum, collection);
  const [bindings] = useState(() => ({
    setError, setReady, setLoadProgress, setQuality, setAudioOn, setPointerLocked,
    setShowLockHint, setVaultFound, setSearchOpen, setLift, setGuestOpen, setCabinetOpen, setTrailOpen,
    cabinetRef, guestBookRef, setCatalogSpread, setCornerMapVisible, setInBoatActive, setTelescopeActive,
    setSittingActive, setCrouchingActive, setFlyingActive, setActivePrompt, setZone, setNearbyArt,
    setOrderedArt, hudPosition, setMinimapOpen, setMinimapFloor, setTourActive, stateRef, actionsRef, showToast,
    applyCabinet, applyWeather, cycleWeather, applyMood, cycleMood, applyQuality, updatePhotoParams,
    togglePhotoMode, openArtwork, closeArtwork, changeArtworkRef, enterMuseum,
  }));
  return {
    bindings,
    mountRef, entered, mood, weather, quality, automatic, chooseQuality, audioOn, pointerLocked, showLockHint, vaultFound, toast,
    searchOpen, setSearchOpen, lift, guestOpen, cabinetOpen, trailOpen, trail, freshStamp, applyTrail,
    shareSeen, setShareSeen, cabinet, guestCabinet, guestBookRef, catalogSpread, setCatalogSpread,
    cornerMapVisible, setCornerMapVisible, inBoatActive, telescopeActive, sittingActive, setSittingActive,
    crouchingActive, setCrouchingActive, flyingActive, activePrompt, photoMode, photoParams, zone, nearbyArt,
    selectedArt, zoomed, setZoomed, orderedArt, collection, searchGrid, minimapOpen, setMinimapOpen,
    minimapFloor, setMinimapFloor, tourActive, setTourActive, hudPosition, activeFloor, stateRef, actionsRef,
    showToast, applyCabinet, cycleWeather, cycleMood, cycleQuality, updatePhotoParams, togglePhotoMode,
    openArtwork, closeArtwork, sequence, changeArtwork, en, filters, results,
  };
}
