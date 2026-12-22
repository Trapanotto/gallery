'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Camera,
  ChevronDown,
  ChevronUp,
  CloudFog,
  Compass,
  Download,
  Map as MapIcon,
  Moon,
  Play,
  Search,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Square,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AnalogStick } from '@/components/analog-stick';
import {
  BENCHES,
  CATEGORIES,
  DIMENSIONS,
  LANDMARKS,
  PAINTING_SLOTS,
  type LightingMood,
  type QualityPreset,
  type WeatherMode,
} from '@/lib/museum/architecture-spec';
import { getCurrentZone, getSurfaceType, resolveMovement, type ZoneInfo } from '@/lib/museum/navigation';
import { createMuseumAudio } from '@/lib/museum/audio';
import { WebGL2EngineRenderer } from '@/lib/engine/renderer';
import { clamp, damp, lerp, m4, rayFromNDC, type Vec3 } from '@/lib/engine/math';
import { buildMuseumScene, type ArtItem, type MuseumScene } from '@/lib/scene/museum-scene';
import { assetUrl } from '@/lib/assets';

interface PhotoParams {
  dofEnabled: boolean;
  focus: number;
  aperture: number;
  exposure: number;
  fov: number;
}

declare global {
  interface Window {
    __MUSEUM_DEBUG__?: {
      enter: () => void;
      setCamera: (pos: [number, number, number], lookAt: [number, number, number]) => void;
      setPlayer: (pos: [number, number, number], lookAt?: [number, number, number]) => void;
      setMood: (mood: LightingMood) => void;
      setWeather: (mode: WeatherMode) => void;
      setQuality: (q: QualityPreset) => void;
      setMinimap: (open: boolean, floor?: 0 | 1) => void;
      setSearchOpen: (open: boolean) => void;
      setCornerMinimap: (visible: boolean) => void;
      setPhotoMode: (open: boolean, params?: Partial<PhotoParams>) => void;
      openArtwork: (id: string) => void;
      closeArtwork: () => void;
      interact: (id: string) => void;
      jump: () => void;
      setCrouch: (on: boolean) => void;
      stepTime: (dt: number) => void;
      renderNow: () => void;
      getStats: () => {
        engine: string;
        pos: [number, number, number];
        yaw: number;
        pitch: number;
        zone: ZoneInfo;
        mood: LightingMood;
        weather: WeatherMode;
        quality: QualityPreset;
        ready: boolean;
        entered: boolean;
        loadMs: number;
        pointerLocked: boolean;
        drawCalls: number;
        triangles: number;
        loadedArt: { thumbs: number; full: number; total: number };
      };
    };
  }
}

const TOUR_WAYPOINTS: Array<{ pos: Vec3; look: Vec3 }> = [
  { pos: [0, 1.74, 22.8], look: [0, 3.2, -12] },
  { pos: [0, 1.9, 10.6], look: [0, 5.2, -8] },
  { pos: [-8.2, 1.9, 6.2], look: [0, 2.2, 0] },
  { pos: [-24.8, 1.74, 1.8], look: [-36, 3.0, -6.2] },
  { pos: [-47.8, 1.74, 6.5], look: [-47.8, 2.2, -16] },
  { pos: [-11.9, 1.74, -10.5], look: [-11.9, 5.0, -24] },
  { pos: [0, 7.34, -24.2], look: [0, 4.4, -75] },
  { pos: [25.0, 1.74, 3.2], look: [36.0, 2.8, -6.0] },
  { pos: [0, 0.9, -56.0], look: [0, 3.0, -140] },
];

export default function Museum() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState(8);
  const [entered, setEntered] = useState(false);
  const [error, setError] = useState('');
  const [mood, setMood] = useState<LightingMood>('morning');
  const [weather, setWeather] = useState<WeatherMode>('clear');
  const [quality, setQuality] = useState<QualityPreset>('high');
  const [audioOn, setAudioOn] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [vaultFound, setVaultFound] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchWing, setSearchWing] = useState<'all' | 'helvetia' | 'oneiric'>('all');
  const [cornerMapVisible, setCornerMapVisible] = useState(true);
  const [photoMode, setPhotoMode] = useState(false);
  const [photoParams, setPhotoParams] = useState<PhotoParams>({
    dofEnabled: false,
    focus: 11.4,
    aperture: 0.0004,
    exposure: 1.0,
    fov: 58,
  });
  const [zone, setZone] = useState<ZoneInfo>({
    id: 'entry', wing: 'entry', title: 'Eingangshalle', subtitle: 'Kunsthalle Trapanotto', floor: 0,
  });
  const [activePrompt, setActivePrompt] = useState<{ title: string; subtitle: string; cta: string; kind: 'art' | 'obj' | 'bench' } | null>(null);
  const [nearbyArt, setNearbyArt] = useState<ArtItem | null>(null);
  const [selectedArt, setSelectedArt] = useState<ArtItem | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [orderedArt, setOrderedArt] = useState<ArtItem[]>([]);
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [minimapFloor, setMinimapFloor] = useState<0 | 1>(0);
  const [tourActive, setTourActive] = useState(false);
  const [player2D, setPlayer2D] = useState<{ x: number; y: number; z: number; yaw: number }>({ x: 0, y: 0, z: 22.8, yaw: 0 });

  const stateRef = useRef({
    entered: false, inspecting: false, minimap: false, search: false, photoMode: false,
    tour: false, tourT: 0, simTime: 0, loadMs: 0, manualCam: false,
    playerX: 0, playerY: 0, playerZ: 22.8, yaw: 0, pitch: 0.04,
    camX: 0, camY: 1.74, camZ: 22.8, lookAt: [0, 3.0, -10] as Vec3,
    fov: 58, jumpOffset: 0, jumpVel: 0, crouching: false,
    eyeHeight: DIMENSIONS.PLAYER_EYE_HEIGHT as number,
    sitting: null as null | { x: number; y: number; z: number },
    strafeTilt: 0, keys: new Set<string>(),
    stickMove: { x: 0, y: 0 }, stickLook: { x: 0, y: 0 },
    dragging: false, dragDist: 0, lastMouseX: 0, lastMouseY: 0,
    headBobPhase: 0, lastStepHalf: 0,
    mood: 'morning' as LightingMood, weather: 'clear' as WeatherMode, quality: 'high' as QualityPreset,
    currentZoneId: 'entry', nearbyArtId: null as string | null,
    nearbyInteractId: null as string | null, nearbyBenchIdx: null as number | null, promptKey: '',
  });

  const actionsRef = useRef<{
    setMood?: (m: LightingMood) => void;
    setWeather?: (w: WeatherMode) => void;
    setQuality?: (q: QualityPreset) => void;
    setPhotoParams?: (p: Partial<PhotoParams>) => void;
    toggleAudio?: () => void;
    requestLock?: () => void;
    interactById?: (id: string) => void;
    teleport?: (pos: Vec3, lookAt?: Vec3) => void;
    openArtById?: (id: string) => void;
    capturePhoto?: () => void;
    renderNow?: () => void;
  }>({});

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4200);
  }, []);

  const applyMood = useCallback((m: LightingMood) => { stateRef.current.mood = m; setMood(m); actionsRef.current.setMood?.(m); }, []);
  const cycleMood = useCallback(() => {
    const o: LightingMood[] = ['morning', 'golden', 'evening'];
    applyMood(o[(o.indexOf(stateRef.current.mood) + 1) % o.length]);
  }, [applyMood]);

  const applyWeather = useCallback((w: WeatherMode) => { stateRef.current.weather = w; setWeather(w); actionsRef.current.setWeather?.(w); }, []);
  const cycleWeather = useCallback(() => {
    const o: WeatherMode[] = ['clear', 'mist', 'snow'];
    applyWeather(o[(o.indexOf(stateRef.current.weather) + 1) % o.length]);
  }, [applyWeather]);

  const applyQuality = useCallback((q: QualityPreset) => { stateRef.current.quality = q; setQuality(q); actionsRef.current.setQuality?.(q); }, []);
  const cycleQuality = useCallback(() => {
    const o: QualityPreset[] = ['ultra', 'high', 'standard'];
    applyQuality(o[(o.indexOf(stateRef.current.quality) + 1) % o.length]);
  }, [applyQuality]);

  const updatePhotoParams = useCallback((patch: Partial<PhotoParams>) => {
    setPhotoParams((prev) => {
      const next = { ...prev, ...patch };
      if (patch.fov !== undefined) stateRef.current.fov = patch.fov;
      actionsRef.current.setPhotoParams?.(patch);
      return next;
    });
  }, []);

  const togglePhotoMode = useCallback((force?: boolean) => {
    const next = force !== undefined ? force : !stateRef.current.photoMode;
    stateRef.current.photoMode = next;
    setPhotoMode(next);
    if (next && document.pointerLockElement) document.exitPointerLock?.();
    if (!next) updatePhotoParams({ dofEnabled: false, fov: 58, exposure: 1.0 });
  }, [updatePhotoParams]);

  const openArtwork = useCallback((art: ArtItem) => {
    stateRef.current.inspecting = true;
    stateRef.current.keys.clear();
    if (document.pointerLockElement) document.exitPointerLock?.();
    setSelectedArt(art);
    setZoomed(false);
    setVisited((prev) => {
      if (prev.has(art.id)) return prev;
      const n = new Set(prev); n.add(art.id); return n;
    });
  }, []);

  const closeArtwork = useCallback(() => { stateRef.current.inspecting = false; setSelectedArt(null); setZoomed(false); }, []);

  const changeArtworkRef = useRef<(dir: number) => void>(() => {});
  const changeArtwork = useCallback((dir: number) => {
    if (!selectedArt || !orderedArt.length) return;
    const idx = orderedArt.findIndex((a) => a.id === selectedArt.id);
    if (idx < 0) return;
    const next = orderedArt[(idx + dir + orderedArt.length) % orderedArt.length];
    setSelectedArt(next); setZoomed(false);
    setVisited((prev) => { const s = new Set(prev); s.add(next.id); return s; });
  }, [selectedArt, orderedArt]);
  useEffect(() => { changeArtworkRef.current = changeArtwork; }, [changeArtwork]);

  const enterMuseum = useCallback(() => {
    stateRef.current.entered = true;
    stateRef.current.manualCam = false;
    setEntered(true);
    setMinimapOpen(false);
    setSearchOpen(false);
    stateRef.current.minimap = false;
    stateRef.current.search = false;
    actionsRef.current.requestLock?.();
  }, []);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;
    let disposed = false;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.appendChild(canvas);

    let engine: WebGL2EngineRenderer;
    try {
      engine = new WebGL2EngineRenderer(canvas);
    } catch (e) {
      setError(`WebGL2 Fehler: ${String(e)}`);
      return;
    }

    const resizeEngine = () => {
      const pr = sceneObj ? sceneObj.getSettings().pixelRatio : Math.min(window.devicePixelRatio || 1, 1.25);
      engine.resize(host.clientWidth, Math.max(1, host.clientHeight), pr);
    };

    const audio = createMuseumAudio();
    let sceneObj: MuseumScene | null = null;
    const viewMat = m4.create();
    const projMat = m4.create();
    const vpMat = m4.create();
    const invVPMat = m4.create();
    const camMat = m4.create();
    const near = 0.35, far = 650;

    const requestLock = () => {
      if (window.matchMedia('(pointer: coarse)').matches) return;
      try {
        const res = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {}
    };
    actionsRef.current.requestLock = requestLock;

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === canvas;
      setPointerLocked(locked);
      if (!locked) { stateRef.current.dragging = false; stateRef.current.keys.clear(); }
    };
    document.addEventListener('pointerlockchange', onPointerLockChange);

    const computeMatrices = () => {
      const st = stateRef.current;
      const aspect = Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight);
      m4.perspective(projMat, (st.fov * Math.PI) / 180, aspect, near, far);
      if (st.manualCam || st.tour || !st.entered) {
        m4.lookAt(viewMat, [st.camX, st.camY, st.camZ], st.lookAt, [0, 1, 0]);
      } else {
        m4.fromEulerYXZ(camMat, st.camX, st.camY, st.camZ, st.pitch, st.yaw, st.strafeTilt);
        m4.invert(viewMat, camMat);
      }
      m4.multiply(vpMat, projMat, viewMat);
      m4.invert(invVPMat, vpMat);
    };

    const renderNow = () => {
      if (!sceneObj) return;
      computeMatrices();
      const st = stateRef.current;
      engine.render(sceneObj.renderItems, [st.camX, st.camY, st.camZ], viewMat, projMat, near, far, sceneObj.getSettings(), sceneObj.getLights(), st.simTime, 0.0);
    };
    actionsRef.current.renderNow = renderNow;

    const init = async () => {
      const t0 = performance.now();
      try {
        setLoadProgress(14);
        sceneObj = await buildMuseumScene(
          engine.ctx,
          (p) => { if (!disposed) setLoadProgress(p); },
          () => { engine.markShadowsDirty(); engine.markPlanarDirty(); },
        );
        if (disposed) { sceneObj.dispose(); return; }
        sceneObj.setCallbacks({
          onSfx: (k) => audio.triggerEffect(k),
          onVaultDiscovered: () => { setVaultFound(true); showToast('Geheimraum entdeckt: Die Schatzkammer'); },
        });
        setOrderedArt(sceneObj.paintings.map((p) => p.art));
        resizeEngine();

        actionsRef.current.setMood = (m) => { sceneObj?.setMood(m); engine.markShadowsDirty(); engine.markPlanarDirty(); };
        actionsRef.current.setWeather = (w) => sceneObj?.setWeather(w);
        actionsRef.current.setQuality = (q) => { sceneObj?.setQuality(q); resizeEngine(); };
        actionsRef.current.setPhotoParams = (p) => sceneObj?.setPhotoParams(p);
        actionsRef.current.interactById = (id) => { sceneObj?.interactables.find((x) => x.id === id)?.onInteract(); };
        actionsRef.current.toggleAudio = () => {
          if (audio.isEnabled()) { audio.disable(); setAudioOn(false); } else { audio.enable(); setAudioOn(true); }
        };
        actionsRef.current.capturePhoto = () => {
          renderNow();
          const a = document.createElement('a');
          a.href = canvas.toDataURL('image/png');
          a.download = `kunsthalle-trapanotto-${Date.now()}.png`;
          a.click();
        };
        actionsRef.current.teleport = (pos, lookAt) => {
          const st = stateRef.current;
          st.manualCam = false; st.tour = false; st.sitting = null; st.jumpOffset = 0; st.jumpVel = 0;
          setTourActive(false);
          st.playerX = st.camX = pos[0]; st.playerY = pos[1]; st.playerZ = st.camZ = pos[2];
          st.camY = pos[1] + st.eyeHeight;
          if (lookAt) {
            const dx = lookAt[0] - pos[0], dy = lookAt[1] - st.camY, dz = lookAt[2] - pos[2];
            st.yaw = Math.atan2(-dx, -dz);
            st.pitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.95, 0.95);
          }
          engine.markPlanarDirty();
          sceneObj?.updateProgressiveTextures([st.camX, st.camY, st.camZ]);
          setPlayer2D({ x: st.playerX, y: st.playerY, z: st.playerZ, yaw: st.yaw });
        };
        actionsRef.current.openArtById = (id) => {
          const f = sceneObj?.paintings.find((p) => p.art.id === id);
          if (f) openArtwork(f.art);
        };

        window.__MUSEUM_DEBUG__ = {
          enter: () => enterMuseum(),
          setCamera: (pos, lookAt) => {
            const st = stateRef.current;
            st.manualCam = true; st.tour = false; setTourActive(false);
            st.camX = pos[0]; st.camY = pos[1]; st.camZ = pos[2];
            st.lookAt = lookAt;
            const zInfo = getCurrentZone(pos[0], Math.max(0, pos[1] - 1.74), pos[2]);
            st.currentZoneId = zInfo.id; setZone(zInfo);
            setPlayer2D({ x: pos[0], y: Math.max(0, pos[1] - 1.74), z: pos[2], yaw: Math.atan2(-(lookAt[0] - pos[0]), -(lookAt[2] - pos[2])) });
            engine.markPlanarDirty();
            sceneObj?.updateProgressiveTextures(pos);
            renderNow();
          },
          setPlayer: (p, l) => { actionsRef.current.teleport?.(p, l); renderNow(); },
          setMood: (m) => { applyMood(m); renderNow(); },
          setWeather: (w) => { applyWeather(w); renderNow(); },
          setQuality: (q) => { applyQuality(q); renderNow(); },
          setMinimap: (o, f) => { stateRef.current.minimap = o; setMinimapOpen(o); if (f !== undefined) setMinimapFloor(f); },
          setSearchOpen: (o) => { stateRef.current.search = o; setSearchOpen(o); },
          setCornerMinimap: (v) => setCornerMapVisible(v),
          setPhotoMode: (o, p) => { togglePhotoMode(o); if (p) updatePhotoParams(p); renderNow(); },
          openArtwork: (id) => actionsRef.current.openArtById?.(id),
          closeArtwork: () => closeArtwork(),
          interact: (id) => actionsRef.current.interactById?.(id),
          jump: () => { if (stateRef.current.jumpOffset < 0.03) stateRef.current.jumpVel = 5.4; },
          setCrouch: (on) => { stateRef.current.crouching = on; },
          stepTime: (dt) => { stateRef.current.simTime += dt; sceneObj?.update(dt, stateRef.current.simTime, [stateRef.current.camX, stateRef.current.camY, stateRef.current.camZ]); renderNow(); },
          renderNow,
          getStats: () => ({
            engine: 'Custom WebGL2 (Zero Three.js) + Rust Path-Traced GI + Poly Haven PBR + AgX',
            pos: [Number(stateRef.current.playerX.toFixed(2)), Number((stateRef.current.playerY + stateRef.current.jumpOffset).toFixed(2)), Number(stateRef.current.playerZ.toFixed(2))],
            yaw: Number(stateRef.current.yaw.toFixed(3)),
            pitch: Number(stateRef.current.pitch.toFixed(3)),
            zone: getCurrentZone(stateRef.current.playerX, stateRef.current.playerY, stateRef.current.playerZ),
            mood: stateRef.current.mood,
            weather: stateRef.current.weather,
            quality: stateRef.current.quality,
            ready: true,
            entered: stateRef.current.entered,
            loadMs: Math.round(stateRef.current.loadMs),
            pointerLocked: document.pointerLockElement === canvas,
            drawCalls: engine.drawCalls,
            triangles: Math.round(engine.triangles),
            loadedArt: sceneObj?.getLoadedStats() ?? { thumbs: 0, full: 0, total: 200 },
          }),
        };

        stateRef.current.loadMs = performance.now() - t0;
        setLoadProgress(100);
        setReady(true);
      } catch (e) {
        console.error(e);
        if (!disposed) setError(`Fehler beim Laden: ${String(e)}`);
      }
    };
    void init();

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') { stateRef.current.search = false; setSearchOpen(false); }
        return;
      }
      const k = e.key.toLowerCase();
      if (stateRef.current.inspecting) {
        if (k === 'escape') closeArtwork();
        if (k === 'arrowleft') changeArtworkRef.current(-1);
        if (k === 'arrowright') changeArtworkRef.current(1);
        return;
      }
      if (k === 'escape' && stateRef.current.search) { stateRef.current.search = false; setSearchOpen(false); return; }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      stateRef.current.keys.add(k);
      if (stateRef.current.entered && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown'].includes(k)) {
        if (stateRef.current.tour) { stateRef.current.tour = false; setTourActive(false); }
        stateRef.current.sitting = null; stateRef.current.manualCam = false;
      }
      if (k === ' ' && stateRef.current.entered && !stateRef.current.minimap && !stateRef.current.search) {
        if (stateRef.current.sitting) stateRef.current.sitting = null;
        else if (stateRef.current.jumpOffset < 0.03) stateRef.current.jumpVel = 5.4;
      }
      if ((k === 'c' || k === 'control') && stateRef.current.entered) stateRef.current.crouching = true;
      if (k === 'm' && stateRef.current.entered) {
        const next = !stateRef.current.minimap; stateRef.current.minimap = next; setMinimapOpen(next);
        if (next && document.pointerLockElement) document.exitPointerLock?.();
        setMinimapFloor(stateRef.current.playerY >= DIMENSIONS.MEZZ_Y * 0.55 ? 1 : 0);
      }
      if (k === 'f' && stateRef.current.entered) {
        const next = !stateRef.current.search; stateRef.current.search = next; setSearchOpen(next);
        if (next && document.pointerLockElement) document.exitPointerLock?.();
      }
      if (k === 'l' && stateRef.current.entered) cycleMood();
      if (k === 'g' && stateRef.current.entered) cycleWeather();
      if (k === 'p' && stateRef.current.entered) togglePhotoMode();
      if (k === 'v' && stateRef.current.entered) actionsRef.current.toggleAudio?.();
      if (k === 't' && stateRef.current.entered) { const n = !stateRef.current.tour; stateRef.current.tour = n; stateRef.current.manualCam = false; setTourActive(n); }
      if (k === 'e' && stateRef.current.entered) {
        if (stateRef.current.sitting) stateRef.current.sitting = null;
        else if (stateRef.current.nearbyInteractId) actionsRef.current.interactById?.(stateRef.current.nearbyInteractId);
        else if (stateRef.current.nearbyBenchIdx !== null) {
          const b = BENCHES[stateRef.current.nearbyBenchIdx];
          stateRef.current.sitting = { x: b.x, y: b.y, z: b.z };
        } else if (stateRef.current.nearbyArtId) actionsRef.current.openArtById?.(stateRef.current.nearbyArtId);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      stateRef.current.keys.delete(k);
      if (k === 'c' || k === 'control') stateRef.current.crouching = false;
    };
    const onMouseDown = (e: MouseEvent) => {
      if (!stateRef.current.entered || stateRef.current.inspecting || stateRef.current.minimap || stateRef.current.search) return;
      stateRef.current.dragging = true; stateRef.current.dragDist = 0;
      stateRef.current.lastMouseX = e.clientX; stateRef.current.lastMouseY = e.clientY;
    };
    const onMouseUp = () => { stateRef.current.dragging = false; };
    const onMouseMove = (e: MouseEvent) => {
      const st = stateRef.current;
      if (!st.entered || st.inspecting || st.minimap || st.search) return;
      if (document.pointerLockElement === canvas) {
        const mx = clamp(e.movementX, -140, 140);
        const my = clamp(e.movementY, -140, 140);
        if (Math.abs(mx) > 0.5 || Math.abs(my) > 0.5) {
          st.yaw -= mx * 0.0022;
          st.pitch = clamp(st.pitch - my * 0.0022, -1.15, 1.15);
          st.manualCam = false;
          if (st.tour) { st.tour = false; setTourActive(false); }
        }
      } else if (st.dragging) {
        const dx = e.clientX - st.lastMouseX, dy = e.clientY - st.lastMouseY;
        st.dragDist += Math.hypot(dx, dy);
        st.lastMouseX = e.clientX; st.lastMouseY = e.clientY;
        st.yaw += dx * 0.0042;
        st.pitch = clamp(st.pitch + dy * 0.0036, -1.15, 1.15);
        st.manualCam = false;
      }
    };
    const onClickCanvas = () => {
      const st = stateRef.current;
      if (!st.entered || st.inspecting || st.minimap || st.search || st.photoMode || !sceneObj) return;
      if (document.pointerLockElement === canvas) {
        if (st.nearbyInteractId) { actionsRef.current.interactById?.(st.nearbyInteractId); return; }
        if (st.nearbyBenchIdx !== null) {
          const b = BENCHES[st.nearbyBenchIdx]; st.sitting = { x: b.x, y: b.y, z: b.z }; return;
        }
        computeMatrices();
        const hit = sceneObj.pickPainting(rayFromNDC(0, 0, invVPMat), 8.5);
        if (hit) openArtwork(hit.art);
      } else if (st.dragDist < 6) {
        requestLock();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('resize', resizeEngine);
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('click', onClickCanvas);

    let rafId = 0;
    let lastNow = performance.now();
    let lastHud = 0;

    const tick = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;
      const st = stateRef.current;
      st.simTime += dt;

      if (st.tour && st.entered && !st.inspecting) {
        st.tourT = (st.tourT + dt * 0.032) % 1;
        const idxF = st.tourT * TOUR_WAYPOINTS.length;
        const i0 = Math.floor(idxF) % TOUR_WAYPOINTS.length;
        const i1 = (i0 + 1) % TOUR_WAYPOINTS.length;
        const f = idxF - Math.floor(idxF);
        const s = f * f * (3 - 2 * f);
        st.camX = lerp(TOUR_WAYPOINTS[i0].pos[0], TOUR_WAYPOINTS[i1].pos[0], s);
        st.camY = lerp(TOUR_WAYPOINTS[i0].pos[1], TOUR_WAYPOINTS[i1].pos[1], s);
        st.camZ = lerp(TOUR_WAYPOINTS[i0].pos[2], TOUR_WAYPOINTS[i1].pos[2], s);
        st.lookAt = [
          lerp(TOUR_WAYPOINTS[i0].look[0], TOUR_WAYPOINTS[i1].look[0], s),
          lerp(TOUR_WAYPOINTS[i0].look[1], TOUR_WAYPOINTS[i1].look[1], s),
          lerp(TOUR_WAYPOINTS[i0].look[2], TOUR_WAYPOINTS[i1].look[2], s),
        ];
        st.playerX = st.camX; st.playerY = Math.max(0, st.camY - 1.74); st.playerZ = st.camZ;
      } else if (!st.manualCam) {
        if (!st.entered) {
          st.camX = Math.sin(st.simTime * 0.22) * 0.65;
          st.camY = DIMENSIONS.PLAYER_EYE_HEIGHT + 0.16 + Math.cos(st.simTime * 0.18) * 0.08;
          st.camZ = 22.4;
          st.lookAt = [0, 3.3, -12];
        } else {
          let strafeDir = 0;
          if (!st.inspecting && !st.minimap && !st.search) {
            if (Math.abs(st.stickLook.x) > 0.05 || Math.abs(st.stickLook.y) > 0.05) {
              st.yaw -= st.stickLook.x * dt * 1.9;
              st.pitch = clamp(st.pitch - st.stickLook.y * dt * 1.5, -1.05, 1.05);
            }
            let fwd = st.stickMove.y, strafe = st.stickMove.x;
            if (st.keys.has('w') || st.keys.has('arrowup')) fwd += 1;
            if (st.keys.has('s') || st.keys.has('arrowdown')) fwd -= 1;
            if (st.keys.has('d') || st.keys.has('arrowright')) strafe += 1;
            if (st.keys.has('a') || st.keys.has('arrowleft')) strafe -= 1;
            strafeDir = strafe;

            if (st.jumpOffset > 0.01 || st.jumpVel > 0) {
              st.jumpVel -= 14.5 * dt;
              st.jumpOffset += st.jumpVel * dt;
              if (st.jumpOffset <= 0) {
                st.jumpOffset = 0; st.jumpVel = 0;
                audio.triggerJumpLanding(getSurfaceType(st.playerX, st.playerY, st.playerZ));
              }
            }
            const tEye = st.sitting ? 1.22 : st.crouching ? 1.05 : DIMENSIONS.PLAYER_EYE_HEIGHT;
            st.eyeHeight = damp(st.eyeHeight, tEye, 10, dt);

            if (!st.sitting && Math.hypot(fwd, strafe) > 0.05) {
              const len = Math.max(1, Math.hypot(fwd, strafe));
              fwd /= len; strafe /= len;
              const speed = st.crouching ? 2.6 : st.keys.has('shift') ? 8.2 : 5.1;
              const sinY = Math.sin(st.yaw), cosY = Math.cos(st.yaw);
              const dx = (-sinY * fwd + cosY * strafe) * speed * dt;
              const dz = (-cosY * fwd - sinY * strafe) * speed * dt;
              const dS = sceneObj?.getDoorStates();
              const resolved = resolveMovement(st.playerX, st.playerY, st.playerZ, st.playerX + dx, st.playerZ + dz, DIMENSIONS.PLAYER_RADIUS, dS);
              st.playerX = resolved.x;
              st.playerY = damp(st.playerY, resolved.y, 14, dt);
              st.playerZ = resolved.z;
              if (st.jumpOffset <= 0.02) {
                st.headBobPhase += dt * (st.keys.has('shift') ? 10.5 : st.crouching ? 5.2 : 7.8);
                const hc = Math.floor(st.headBobPhase / Math.PI);
                if (hc !== st.lastStepHalf) { st.lastStepHalf = hc; audio.triggerFootstep(getSurfaceType(st.playerX, st.playerY, st.playerZ)); }
              }
            }
          }
          st.strafeTilt = damp(st.strafeTilt, -strafeDir * 0.014, 8, dt);
          const bob = st.sitting || st.jumpOffset > 0.02 ? 0 : Math.sin(st.headBobPhase) * 0.022 * (st.keys.size > 0 ? 1 : 0);
          st.camX = st.sitting ? damp(st.camX, st.sitting.x, 8, dt) : st.playerX;
          st.camZ = st.sitting ? damp(st.camZ, st.sitting.z, 8, dt) : st.playerZ;
          st.camY = (st.sitting ? st.sitting.y : st.playerY) + st.eyeHeight + st.jumpOffset + bob;
        }
      }

      if (sceneObj) {
        sceneObj.update(dt, st.simTime, [st.camX, st.camY, st.camZ]);
        sceneObj.updateProgressiveTextures([st.camX, st.camY, st.camZ]);
        audio.update(st.camX, st.camY, st.camZ, dt);
        computeMatrices();
        engine.render(sceneObj.renderItems, [st.camX, st.camY, st.camZ], viewMat, projMat, near, far, sceneObj.getSettings(), sceneObj.getLights(), st.simTime, 0.0);

        if (st.entered && !st.inspecting && !st.minimap && !st.search && !st.photoMode) {
          const ray = rayFromNDC(0, 0, invVPMat);
          let found: { title: string; subtitle: string; cta: string; kind: 'art' | 'obj' | 'bench' } | null = null;
          let nextArt: string | null = null, nextInt: string | null = null, nextBench: number | null = null;

          const ih = sceneObj.pickInteractable(ray);
          if (ih) {
            nextInt = ih.id;
            found = { title: ih.title, subtitle: 'Interaktion', cta: `${ih.getLabel()} · E oder Klick`, kind: 'obj' };
          } else {
            const ph = sceneObj.pickPainting(ray, 6.8);
            if (ph) {
              nextArt = ph.art.id; setNearbyArt(ph.art);
              found = { title: ph.art.title, subtitle: CATEGORIES.find((c) => c.id === ph.art.category)?.name ?? '', cta: 'Ansehen · Klick oder E', kind: 'art' };
            } else {
              setNearbyArt(null);
            }
          }
          if (!found && !st.sitting) {
            for (let bi = 0; bi < BENCHES.length; bi++) {
              const b = BENCHES[bi];
              if (Math.abs(st.playerY - b.y) < 1.1 && Math.hypot(st.playerX - b.x, st.playerZ - b.z) < 2.15) {
                nextBench = bi;
                found = { title: 'Aussichtsbank', subtitle: 'Ruhepause', cta: 'Hinsetzen · E', kind: 'bench' };
                break;
              }
            }
          }
          st.nearbyArtId = nextArt; st.nearbyInteractId = nextInt; st.nearbyBenchIdx = nextBench;
          const pKey = found ? `${found.kind}:${found.title}:${found.cta}` : '';
          if (pKey !== st.promptKey) { st.promptKey = pKey; setActivePrompt(found); }
        }
      }

      if (now - lastHud > 120) {
        lastHud = now;
        const zx = st.manualCam ? st.camX : st.playerX;
        const zy = st.manualCam ? Math.max(0, st.camY - 1.74) : st.playerY;
        const zz = st.manualCam ? st.camZ : st.playerZ;
        const zInfo = getCurrentZone(zx, zy, zz);
        if (zInfo.id !== st.currentZoneId) { st.currentZoneId = zInfo.id; setZone(zInfo); }
        if (!st.manualCam) setPlayer2D({ x: st.playerX, y: st.playerY, z: st.playerZ, yaw: st.yaw });
      }
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', resizeEngine);
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('click', onClickCanvas);
      delete window.__MUSEUM_DEBUG__;
      audio.dispose();
      sceneObj?.dispose();
      engine.dispose();
      canvas.remove();
    };
  }, [applyMood, applyQuality, applyWeather, closeArtwork, cycleMood, cycleWeather, enterMuseum, openArtwork, showToast, togglePhotoMode, updatePhotoParams]);

  const selectedIdx = selectedArt ? orderedArt.findIndex((a) => a.id === selectedArt.id) : -1;
  const selectedCat = selectedArt ? CATEGORIES.find((c) => c.id === selectedArt.category) : null;
  const mapX = (wx: number) => (wx + 56) * 4;
  const mapY = (wz: number) => (wz + 40) * 4;
  const activeFloor: 0 | 1 = player2D.y >= DIMENSIONS.MEZZ_Y * 0.55 ? 1 : 0;

  return (
    <main className="kh-shell">
      <div className="kh-viewport" ref={mountRef} />

      {!entered && (
        <div className="kh-welcome">
          <div className="kh-welcome-card">
            <p className="kh-kicker">Schweiz · Edition IV · Eigene WebGL2-Engine &amp; Path-Traced GI</p>
            <h1 className="kh-title">Kunsthalle Trapanotto</h1>
            <p className="kh-lead">
              Eigene WebGL2-Engine (Zero Three.js) mit echten CC0-Fotogrammetrie-PBR-Texturen,
              Rust-Path-Tracing-GI-Lightmaps, AgX-Filmic, WC-Thronsaal, Schatzkammer,
              Außenanlagen, Wetter &amp; 200 Gemälden.
            </p>
            {error && <p className="kh-error">{error}</p>}
            <button className="kh-enter-btn" disabled={!ready} onClick={enterMuseum}>
              <span>{ready ? 'Kunsthalle betreten' : `Engine & GI laden… ${loadProgress}%`}</span>
              <ArrowUpRight size={18} />
            </button>
            <div className="kh-hints">
              <span><b>WASD</b> Gehen</span>
              <span><b>Space</b> Hüpfen</span>
              <span><b>C</b> Ducken</span>
              <span><b>E</b> Interagieren</span>
              <span><b>F</b> Suche</span>
              <span><b>G</b> Wetter</span>
              <span><b>M</b> Grundriss</span>
              <span><b>L</b> Licht</span>
              <span><b>P</b> Foto</span>
            </div>
          </div>
        </div>
      )}

      {entered && !selectedArt && !photoMode && (
        <>
          <div className="kh-zone-badge">
            <span className="kh-zone-kicker">{zone.subtitle}</span>
            <strong className="kh-zone-title">{zone.title}</strong>
          </div>

          <div className="kh-toolbar">
            <button className="kh-tool-btn" onClick={cycleMood} title="Lichtstimmung wechseln (L)">
              {mood === 'morning' ? <Sun size={14} /> : mood === 'golden' ? <Sunset size={14} /> : <Moon size={14} />}
              <span>{mood === 'morning' ? 'Morgen' : mood === 'golden' ? 'Abendlicht' : 'Vernissage'}</span>
            </button>
            <button className="kh-tool-btn" onClick={cycleWeather} title="Wetter wechseln (G)">
              {weather === 'clear' ? <Sun size={13} /> : weather === 'mist' ? <CloudFog size={14} /> : mood === 'evening' ? <Sparkles size={13} /> : <Snowflake size={13} />}
              <span>{weather === 'clear' ? 'Klar' : weather === 'mist' ? 'Nebel' : mood === 'evening' ? 'Glühwürmchen' : 'Schnee'}</span>
            </button>
            <button className="kh-tool-btn" onClick={cycleQuality} title="Grafikqualität wechseln">
              <SlidersHorizontal size={14} />
              <span>{quality === 'ultra' ? 'Ultra' : quality === 'high' ? 'Hoch' : 'Standard'}</span>
            </button>
            <button className={`kh-tool-btn${searchOpen ? ' is-active' : ''}`} onClick={() => { const n = !searchOpen; stateRef.current.search = n; setSearchOpen(n); if (n) document.exitPointerLock?.(); }} title="Werke suchen (F)">
              <Search size={14} />
            </button>
            <button className={`kh-tool-btn${audioOn ? ' is-active' : ''}`} onClick={() => actionsRef.current.toggleAudio?.()} title="Raumakustik (V)">
              {audioOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
            <button className="kh-tool-btn" onClick={() => togglePhotoMode(true)} title="Foto-Modus (P)">
              <Camera size={14} />
            </button>
            <button className={`kh-tool-btn${tourActive ? ' is-active' : ''}`} onClick={() => { const n = !tourActive; stateRef.current.tour = n; stateRef.current.manualCam = false; setTourActive(n); }} title="Rundgang (T)">
              {tourActive ? <Square size={12} /> : <Play size={12} />}
              <span>{tourActive ? 'Stopp' : 'Rundgang'}</span>
            </button>
            <button className={`kh-tool-btn${minimapOpen ? ' is-active' : ''}`} onClick={() => { const n = !minimapOpen; stateRef.current.minimap = n; setMinimapOpen(n); if (n) document.exitPointerLock?.(); setMinimapFloor(activeFloor); }} title="Grundriss (M)">
              <MapIcon size={14} />
            </button>
            <div className="kh-progress-pill"><Compass size={13} /><span>{visited.size} / 200</span></div>
          </div>

          <div className={`kh-reticle${nearbyArt || activePrompt ? ' is-active' : ''}`} aria-hidden="true" />
          {toast && <div className="kh-toast">{toast}</div>}
          {!pointerLocked && !minimapOpen && !searchOpen && (
            <div className="kh-lock-hint">Klick ins Bild für Maus-Steuerung · ESC löst Maus · Space Hüpfen · C Ducken</div>
          )}

          {activePrompt && (
            <button
              className="kh-art-prompt"
              onClick={() => {
                if (activePrompt.kind === 'obj' && stateRef.current.nearbyInteractId) actionsRef.current.interactById?.(stateRef.current.nearbyInteractId);
                else if (activePrompt.kind === 'bench' && stateRef.current.nearbyBenchIdx !== null) {
                  const b = BENCHES[stateRef.current.nearbyBenchIdx]; stateRef.current.sitting = { x: b.x, y: b.y, z: b.z };
                } else if (nearbyArt) openArtwork(nearbyArt);
              }}
            >
              <span className="kh-art-prompt-cat">{activePrompt.subtitle}</span>
              <strong>{activePrompt.title}</strong>
              <span className="kh-art-prompt-cta">{activePrompt.cta}</span>
            </button>
          )}

          <div className={`kh-corner-map${cornerMapVisible ? '' : ' is-collapsed'}`}>
            <div className="kh-corner-map-head">
              <button className="kh-corner-map-title" onClick={() => { stateRef.current.minimap = true; setMinimapOpen(true); document.exitPointerLock?.(); setMinimapFloor(activeFloor); }}>
                <span className="kh-corner-floor">{activeFloor === 0 ? 'EG · 0 m' : 'OG · +5.6 m'}</span>
                <span className="kh-corner-expand">Grundriss ↗</span>
              </button>
              <button className="kh-corner-toggle" onClick={() => setCornerMapVisible((v) => !v)}>
                {cornerMapVisible ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            </div>
            {cornerMapVisible && (
              <svg viewBox="0 -80 448 440" className="kh-corner-svg" onClick={() => { stateRef.current.minimap = true; setMinimapOpen(true); document.exitPointerLock?.(); setMinimapFloor(activeFloor); }}>
                <rect x="0" y="-80" width="448" height="72" fill="#3a546d" opacity="0.5" />
                <text x="115" y="-58" textAnchor="middle" className="kh-corner-label" style={{ fill: '#dbe8f5' }}>ALPENSEE</text>
                <rect x={mapX(-17.4)} y={mapY(-48.3)} width={34.8 * 4} height={11.3 * 4} fill="#b9b2a4" opacity="0.85" />
                <rect x={mapX(-2.5)} y={mapY(-63.5)} width={5.0 * 4} height={15.2 * 4} fill="#8a6d4e" />
                <rect x={mapX(-21.0)} y={mapY(25.0)} width={42.0 * 4} height={20.0 * 4} fill="#a8a296" opacity="0.72" />
                <circle cx={mapX(0)} cy={mapY(38.5)} r={3.2 * 4} fill="#4d7a8c" />
                <rect x={mapX(8.5)} y={mapY(17.0)} width={9.0 * 4} height={7.8 * 4} fill="#4a5866" stroke="#c9a667" strokeWidth="1.5" />
                {vaultFound && <rect x={mapX(-17.5)} y={mapY(17.0)} width={9.0 * 4} height={7.8 * 4} fill="#3d3018" stroke="#f0c869" strokeWidth="2" />}
                <g transform="translate(0, 12)">
                  <rect x={mapX(-54)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#e8e2d6" stroke="#8a7e6e" strokeWidth="2" />
                  <rect x={mapX(-42)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#a8c298" stroke="#4d6045" strokeWidth="1.5" />
                  <rect x={mapX(18)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#1f242e" stroke="#b49257" strokeWidth="2" />
                  <rect x={mapX(30)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#0c1220" stroke="#c3a46e" strokeWidth="1.5" />
                  {activeFloor === 0 ? (
                    <>
                      <rect x={mapX(-10)} y={mapY(-37)} width={20 * 4} height={27 * 4} fill="#e2dbd0" stroke="#8a7e6e" />
                      <circle cx={mapX(0)} cy={mapY(0)} r={16.8 * 4} fill="#e2dbd0" stroke="#8a7e6e" strokeWidth="2" />
                      <circle cx={mapX(0)} cy={mapY(0)} r={4.8 * 4} fill="#6b93a3" stroke="#5b5042" />
                    </>
                  ) : (
                    <>
                      <rect x={mapX(-18.2)} y={mapY(-26.2)} width={36.4 * 4} height={4.2 * 4} fill="#d7cebe" stroke="#7d7261" />
                      <path d={`M ${mapX(-16.8)} ${mapY(-5)} A ${16.8 * 4} ${16.8 * 4} 0 0 0 ${mapX(16.8)} ${mapY(-5)} L ${mapX(12.3)} ${mapY(-5)} A ${12.3 * 4} ${12.3 * 4} 0 0 1 ${mapX(-12.3)} ${mapY(-5)} Z`} fill="#d7cebe" stroke="#7d7261" />
                    </>
                  )}
                  <g transform={`translate(${mapX(player2D.x)}, ${mapY(player2D.z)}) rotate(${(-player2D.yaw * 180) / Math.PI})`}>
                    <path d="M 0 0 L -24 -42 A 48 48 0 0 1 24 -42 Z" fill="rgba(201,75,56,0.28)" />
                    <polygon points="0,-13 7,8 0,4 -7,8" fill="#d44a35" stroke="#fff" strokeWidth="1.8" />
                  </g>
                </g>
              </svg>
            )}
          </div>

          <div className="kh-mobile-sticks">
            <AnalogStick label="Gehen" onChange={(x, y) => (stateRef.current.stickMove = { x, y })} />
            <AnalogStick label="Blick" onChange={(x, y) => (stateRef.current.stickLook = { x, y })} />
          </div>
        </>
      )}

      {entered && photoMode && !selectedArt && (
        <div className="kh-photo-overlay">
          <div className="kh-thirds-grid" aria-hidden="true"><span className="v1" /><span className="v2" /><span className="h1" /><span className="h2" /></div>
          <div className="kh-photo-dock">
            <label><span>Tiefenschärfe</span><input type="checkbox" checked={photoParams.dofEnabled} onChange={(e) => updatePhotoParams({ dofEnabled: e.target.checked })} /></label>
            <label><span>Fokus {photoParams.focus.toFixed(1)}m</span><input type="range" min={2} max={40} step={0.5} value={photoParams.focus} onChange={(e) => updatePhotoParams({ focus: Number(e.target.value) })} /></label>
            <label><span>Blende f/{Math.max(1.4, 0.0042 / Math.max(0.00015, photoParams.aperture)).toFixed(1)}</span><input type="range" min={0.0001} max={0.002} step={0.00005} value={photoParams.aperture} onChange={(e) => updatePhotoParams({ aperture: Number(e.target.value) })} /></label>
            <label><span>Belichtung {photoParams.exposure.toFixed(2)}×</span><input type="range" min={0.6} max={1.4} step={0.05} value={photoParams.exposure} onChange={(e) => updatePhotoParams({ exposure: Number(e.target.value) })} /></label>
            <label><span>FOV {photoParams.fov}°</span><input type="range" min={35} max={74} step={1} value={photoParams.fov} onChange={(e) => updatePhotoParams({ fov: Number(e.target.value) })} /></label>
            <button className="kh-tool-btn is-active" onClick={() => actionsRef.current.capturePhoto?.()}><Download size={14} /><span>PNG</span></button>
            <button className="kh-tool-btn" onClick={() => togglePhotoMode(false)}><X size={14} /><span>Beenden</span></button>
          </div>
        </div>
      )}

      {entered && searchOpen && !selectedArt && (
        <div className="kh-search-backdrop" onClick={() => { stateRef.current.search = false; setSearchOpen(false); }}>
          <div className="kh-search-card" onClick={(e) => e.stopPropagation()}>
            <div className="kh-minimap-header" style={{ marginBottom: 4 }}>
              <div><p className="kh-kicker">Sammlung · 200 Werke</p><h2>Werke-Suche &amp; Schnell-Sprung</h2></div>
              <button className="kh-icon-close" onClick={() => { stateRef.current.search = false; setSearchOpen(false); }}><X size={18} /></button>
            </div>
            <input autoFocus className="kh-search-input" placeholder="Titel oder Saal suchen…" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            <div className="kh-search-chips">
              {(['all', 'helvetia', 'oneiric'] as const).map((w) => (
                <button key={w} className={searchWing === w ? 'is-active' : ''} onClick={() => setSearchWing(w)}>
                  {w === 'all' ? 'Alle (200)' : w === 'helvetia' ? 'Helvetia (100)' : 'Oneiric (100)'}
                </button>
              ))}
            </div>
            <div className="kh-search-grid">
              {orderedArt
                .filter((a) => {
                  const c = CATEGORIES.find((x) => x.id === a.category);
                  if (searchWing !== 'all' && c?.wing !== searchWing) return false;
                  const q = searchQuery.trim().toLowerCase();
                  return !q || a.title.toLowerCase().includes(q) || (c?.name.toLowerCase().includes(q) ?? false);
                })
                .slice(0, 60)
                .map((art) => {
                  const cat = CATEGORIES.find((c) => c.id === art.category);
                  const slot = PAINTING_SLOTS.find((s) => s.id === art.id);
                  return (
                    <button key={art.id} className="kh-search-item" onClick={() => { if (slot) actionsRef.current.teleport?.(slot.standPos, slot.inspectionPoint); stateRef.current.search = false; setSearchOpen(false); }}>
                      <img src={assetUrl(art.thumb ?? art.src)} alt={art.title} loading="lazy" />
                      <strong>{art.title}</strong>
                      <span>{cat?.name} · {slot?.floor === 1 ? 'OG' : 'EG'}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {entered && minimapOpen && !selectedArt && (
        <div className="kh-minimap-backdrop" onClick={() => { stateRef.current.minimap = false; setMinimapOpen(false); }}>
          <div className="kh-minimap-card" onClick={(e) => e.stopPropagation()}>
            <div className="kh-minimap-header">
              <div><p className="kh-kicker">Orientierung</p><h2>Architektur-Grundriss</h2></div>
              <div className="kh-floor-tabs">
                <button className={minimapFloor === 0 ? 'is-active' : ''} onClick={() => setMinimapFloor(0)}>Erdgeschoss (0 m)</button>
                <button className={minimapFloor === 1 ? 'is-active' : ''} onClick={() => setMinimapFloor(1)}>Mezzanin (+5.6 m)</button>
                <button className="kh-icon-close" onClick={() => { stateRef.current.minimap = false; setMinimapOpen(false); }}><X size={18} /></button>
              </div>
            </div>
            <svg viewBox="0 -80 448 440" className="kh-map-svg">
              <rect x="0" y="-80" width="448" height="72" fill="#46627a" opacity="0.55" />
              <text x="224" y="-52" textAnchor="middle" className="kh-map-label-sm" style={{ fill: '#e8f1f8' }}>ALPENPANORAMA &amp; SEE</text>
              <g transform="translate(0, 12)">
                <rect x={mapX(-54)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#ede7dc" stroke="#8a7e6e" strokeWidth="1.5" />
                <rect x={mapX(-42)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#b7cba9" stroke="#53664b" strokeWidth="1.2" />
                <rect x={mapX(18)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#1d222b" stroke="#b49257" strokeWidth="1.5" />
                <rect x={mapX(30)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#0c1220" stroke="#c3a46e" strokeWidth="1.2" />
                {minimapFloor === 0 ? (
                  <>
                    <rect x={mapX(-10)} y={mapY(-37)} width={20 * 4} height={27 * 4} fill="#e5dfd5" stroke="#8a7e6e" />
                    <circle cx={mapX(0)} cy={mapY(0)} r={16.8 * 4} fill="#e5dfd5" stroke="#8a7e6e" strokeWidth="1.5" />
                    <circle cx={mapX(0)} cy={mapY(0)} r={4.8 * 4} fill="#769aa8" stroke="#645848" />
                  </>
                ) : (
                  <>
                    <rect x={mapX(-18.2)} y={mapY(-26.2)} width={36.4 * 4} height={4.2 * 4} fill="#d7cebe" stroke="#7d7261" />
                    <path d={`M ${mapX(-16.8)} ${mapY(-5)} A ${16.8 * 4} ${16.8 * 4} 0 0 0 ${mapX(16.8)} ${mapY(-5)} L ${mapX(12.3)} ${mapY(-5)} A ${12.3 * 4} ${12.3 * 4} 0 0 1 ${mapX(-12.3)} ${mapY(-5)} Z`} fill="#d7cebe" stroke="#7d7261" />
                  </>
                )}
                {LANDMARKS.filter((lm) => lm.floor === minimapFloor).map((lm) => (
                  <g key={lm.id} className="kh-map-pin" onClick={() => { actionsRef.current.teleport?.(lm.pos, lm.lookAt); stateRef.current.minimap = false; setMinimapOpen(false); }}>
                    <circle cx={mapX(lm.pos[0])} cy={mapY(lm.pos[2])} r="5.5" fill="#a8844c" stroke="#fff" strokeWidth="1.4" />
                    <text x={mapX(lm.pos[0])} y={mapY(lm.pos[2]) + 14} textAnchor="middle" className="kh-map-pin-label" fill={lm.pos[0] > 18 ? '#f1e7d5' : '#222624'}>{lm.label}</text>
                  </g>
                ))}
              </g>
            </svg>
            <p className="kh-minimap-tip">Klicke auf einen goldenen Punkt, um direkt dorthin zu wechseln.</p>
          </div>
        </div>
      )}

      {selectedArt && (
        <div className="kh-lightbox" onClick={closeArtwork}>
          <button className="kh-lb-close" onClick={closeArtwork}><X size={24} /></button>
          <button className="kh-lb-zoom" onClick={(e) => { e.stopPropagation(); setZoomed((z) => !z); }}>{zoomed ? <ZoomOut size={20} /> : <ZoomIn size={20} />}</button>
          <button className="kh-lb-nav prev" onClick={(e) => { e.stopPropagation(); changeArtwork(-1); }}><ArrowLeft size={26} /></button>
          <button className="kh-lb-nav next" onClick={(e) => { e.stopPropagation(); changeArtwork(1); }}><ArrowRight size={26} /></button>
          <div className={`kh-lb-stage${zoomed ? ' is-zoomed' : ''}`} onClick={(e) => { e.stopPropagation(); setZoomed((z) => !z); }}>
            <img src={assetUrl(selectedArt.src)} alt={selectedArt.title} />
          </div>
          <div className="kh-lb-caption" onClick={(e) => e.stopPropagation()}>
            <span className="kh-lb-meta">{selectedCat?.wing === 'oneiric' ? 'Sammlung Oneiric' : 'Sammlung Helvetia'} · {selectedCat?.name} · Werk {selectedIdx + 1} / {orderedArt.length}</span>
            <h2>{selectedArt.title}</h2>
            {selectedCat && <p>{selectedCat.description}</p>}
          </div>
        </div>
      )}
    </main>
  );
}
