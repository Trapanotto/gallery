'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  Map as MapIcon,
  Play,
  SlidersHorizontal,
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
import { AnalogStick } from '@/components/analog-stick';
import {
  CATEGORIES,
  DIMENSIONS,
  LANDMARKS,
  type LightingMood,
  type QualityPreset,
} from '@/lib/museum/architecture-spec';
import { getCurrentZone, resolveMovement, type ZoneInfo } from '@/lib/museum/navigation';
import { createMaterialLibrary } from '@/lib/museum/materials';
import { createAlpineEnvironment } from '@/lib/museum/environment';
import { buildMuseumArchitecture } from '@/lib/museum/builder';
import { buildArtworksAndSculptures, type ArtItem } from '@/lib/museum/artworks';
import { createLightingSystem, type PhotoParams } from '@/lib/museum/lighting';
import { createMuseumAudio } from '@/lib/museum/audio';
import { assetUrl } from '@/lib/assets';

declare global {
  interface Window {
    __MUSEUM_DEBUG__?: {
      enter: () => void;
      setCamera: (pos: [number, number, number], lookAt: [number, number, number]) => void;
      setPlayer: (pos: [number, number, number], lookAt?: [number, number, number]) => void;
      setMood: (mood: LightingMood) => void;
      setQuality: (q: QualityPreset) => void;
      setMinimap: (open: boolean, floor?: 0 | 1) => void;
      setCornerMinimap: (visible: boolean) => void;
      setPhotoMode: (open: boolean, params?: Partial<PhotoParams>) => void;
      openArtwork: (id: string) => void;
      closeArtwork: () => void;
      stepTime: (dt: number) => void;
      renderNow: () => void;
      getStats: () => {
        pos: [number, number, number];
        yaw: number;
        pitch: number;
        zone: ZoneInfo;
        mood: LightingMood;
        quality: QualityPreset;
        ready: boolean;
        entered: boolean;
        drawCalls: number;
        triangles: number;
        loadedArt: { thumbs: number; full: number; total: number };
      };
    };
  }
}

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

export default function Museum() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState(8);
  const [entered, setEntered] = useState(false);
  const [error, setError] = useState('');
  const [mood, setMood] = useState<LightingMood>('morning');
  const [quality, setQuality] = useState<QualityPreset>('ultra');
  const [audioOn, setAudioOn] = useState(false);
  const [cornerMapVisible, setCornerMapVisible] = useState(true);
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
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [minimapFloor, setMinimapFloor] = useState<0 | 1>(0);
  const [tourActive, setTourActive] = useState(false);
  const [player2D, setPlayer2D] = useState<{ x: number; y: number; z: number; yaw: number }>({
    x: 0,
    y: 0,
    z: 22.8,
    yaw: 0,
  });

  const stateRef = useRef({
    entered: false,
    inspecting: false,
    minimap: false,
    photoMode: false,
    tour: false,
    tourT: 0,
    simTime: 0,
    manualCam: false,
    playerX: 0,
    playerY: 0,
    playerZ: 22.8,
    yaw: 0,
    pitch: 0.04,
    keys: new Set<string>(),
    stickMove: { x: 0, y: 0 },
    stickLook: { x: 0, y: 0 },
    dragging: false,
    lastMouseX: 0,
    lastMouseY: 0,
    headBobPhase: 0,
    lastStepHalf: 0,
    mood: 'morning' as LightingMood,
    quality: 'ultra' as QualityPreset,
    currentZoneId: 'entry',
    nearbyArtId: null as string | null,
  });

  const actionsRef = useRef<{
    setMood?: (m: LightingMood) => void;
    setQuality?: (q: QualityPreset) => void;
    setPhotoParams?: (p: Partial<PhotoParams>) => void;
    toggleAudio?: () => void;
    teleport?: (pos: [number, number, number], lookAt?: [number, number, number]) => void;
    openArtById?: (id: string) => void;
    capturePhoto?: () => void;
    renderNow?: () => void;
  }>({});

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

  const applyQuality = useCallback((nextQ: QualityPreset) => {
    stateRef.current.quality = nextQ;
    setQuality(nextQ);
    actionsRef.current.setQuality?.(nextQ);
  }, []);

  const cycleQuality = useCallback(() => {
    const order: QualityPreset[] = ['ultra', 'high', 'standard'];
    const idx = order.indexOf(stateRef.current.quality);
    applyQuality(order[(idx + 1) % order.length]);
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
    if (!next) {
      updatePhotoParams({ dofEnabled: false, fov: 58, exposure: 1.0 });
    }
  }, [updatePhotoParams]);

  const openArtwork = useCallback((art: ArtItem) => {
    stateRef.current.inspecting = true;
    stateRef.current.keys.clear();
    if (document.pointerLockElement) document.exitPointerLock?.();
    setSelectedArt(art);
    setZoomed(false);
    setVisited((prev) => {
      if (prev.has(art.id)) return prev;
      const next = new Set(prev);
      next.add(art.id);
      return next;
    });
  }, []);

  const closeArtwork = useCallback(() => {
    stateRef.current.inspecting = false;
    setSelectedArt(null);
    setZoomed(false);
  }, []);

  const changeArtworkRef = useRef<(dir: number) => void>(() => {});
  const changeArtwork = useCallback(
    (dir: number) => {
      if (!selectedArt || !orderedArt.length) return;
      const idx = orderedArt.findIndex((a) => a.id === selectedArt.id);
      if (idx < 0) return;
      const next = orderedArt[(idx + dir + orderedArt.length) % orderedArt.length];
      setSelectedArt(next);
      setZoomed(false);
      setVisited((prev) => {
        const s = new Set(prev);
        s.add(next.id);
        return s;
      });
    },
    [selectedArt, orderedArt],
  );
  useEffect(() => {
    changeArtworkRef.current = changeArtwork;
  }, [changeArtwork]);

  const enterMuseum = useCallback(() => {
    stateRef.current.entered = true;
    stateRef.current.manualCam = false;
    setEntered(true);
    setMinimapOpen(false);
    stateRef.current.minimap = false;
  }, []);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;
    let disposed = false;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#cfdce8');
    scene.fog = new THREE.Fog('#cfdfec', 115, 420);

    const camera = new THREE.PerspectiveCamera(
      58,
      host.clientWidth / Math.max(host.clientHeight, 1),
      0.15,
      900,
    );
    camera.rotation.order = 'YXZ';
    camera.position.set(0, DIMENSIONS.PLAYER_EYE_HEIGHT, 22.8);
    camera.lookAt(0, 3.0, -10);

    const audio = createMuseumAudio();
    let mats: ReturnType<typeof createMaterialLibrary> | null = null;
    let env: ReturnType<typeof createAlpineEnvironment> | null = null;
    let arch: ReturnType<typeof buildMuseumArchitecture> | null = null;
    let artworksSys: Awaited<ReturnType<typeof buildArtworksAndSculptures>> | null = null;
    let lighting: ReturnType<typeof createLightingSystem> | null = null;

    let currentSunDir = new THREE.Vector3(0.66, 0.42, -0.62).normalize();
    let currentSunCol = new THREE.Color('#fff2d8');

    const raycaster = new THREE.Raycaster();
    const centerNDC = new THREE.Vector2(0, 0);

    const init = async () => {
      try {
        setLoadProgress(16);
        mats = createMaterialLibrary(renderer);
        setLoadProgress(28);
        env = createAlpineEnvironment();
        scene.add(env.group);
        arch = buildMuseumArchitecture(mats);
        scene.add(arch.group);
        setLoadProgress(42);
        artworksSys = await buildArtworksAndSculptures(renderer, mats, (pct) => {
          if (!disposed) setLoadProgress(pct);
        });
        if (disposed) return;
        scene.add(artworksSys.group);
        setOrderedArt(artworksSys.paintings.map((p) => p.art));

        lighting = createLightingSystem(renderer, scene, camera, arch, env);
        lighting.setQuality('ultra');
        const s0 = lighting.setMood('morning');
        currentSunDir.copy(s0.sunDir);
        currentSunCol.copy(s0.sunColor);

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
        };

        actionsRef.current.setQuality = (q: QualityPreset) => {
          lighting?.setQuality(q);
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
            setAudioOn(true);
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

        actionsRef.current.teleport = (pos, lookAt) => {
          const st = stateRef.current;
          st.manualCam = false;
          st.tour = false;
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
          artworksSys?.updateProgressiveTextures(camera.position);
          setPlayer2D({ x: st.playerX, y: st.playerY, z: st.playerZ, yaw: st.yaw });
        };

        actionsRef.current.openArtById = (id: string) => {
          const found = artworksSys?.paintings.find((p) => p.art.id === id);
          if (found) openArtwork(found.art);
        };

        const renderFrame = () => {
          if (!lighting) return;
          lighting.render();
        };
        actionsRef.current.renderNow = renderFrame;

        // Clean debug/capture hook for automated GPU visual inspection & playtesting
        window.__MUSEUM_DEBUG__ = {
          enter: () => enterMuseum(),
          setCamera: (pos, lookAt) => {
            stateRef.current.manualCam = true;
            stateRef.current.tour = false;
            setTourActive(false);
            camera.position.set(pos[0], pos[1], pos[2]);
            camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
            const dx = lookAt[0] - pos[0];
            const dz = lookAt[2] - pos[2];
            setPlayer2D({
              x: pos[0],
              y: Math.max(0, pos[1] - DIMENSIONS.PLAYER_EYE_HEIGHT),
              z: pos[2],
              yaw: Math.atan2(-dx, -dz),
            });
            const zInfo = getCurrentZone(pos[0], Math.max(0, pos[1] - DIMENSIONS.PLAYER_EYE_HEIGHT), pos[2]);
            stateRef.current.currentZoneId = zInfo.id;
            setZone(zInfo);
            artworksSys?.updateProgressiveTextures(camera.position);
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
          setQuality: (q) => {
            applyQuality(q);
            renderFrame();
          },
          setMinimap: (open, floor) => {
            stateRef.current.minimap = open;
            setMinimapOpen(open);
            if (floor !== undefined) setMinimapFloor(floor);
          },
          setCornerMinimap: (visible) => setCornerMapVisible(visible),
          setPhotoMode: (open, params) => {
            togglePhotoMode(open);
            if (params) updatePhotoParams(params);
            renderFrame();
          },
          openArtwork: (id) => actionsRef.current.openArtById?.(id),
          closeArtwork: () => closeArtwork(),
          stepTime: (dt) => {
            stateRef.current.simTime += dt;
            env?.update(stateRef.current.simTime);
            arch?.update(stateRef.current.simTime, currentSunDir, currentSunCol);
            artworksSys?.updateAnimations(stateRef.current.simTime);
            renderFrame();
          },
          renderNow: () => renderFrame(),
          getStats: () => ({
            pos: [
              Number(stateRef.current.playerX.toFixed(2)),
              Number(stateRef.current.playerY.toFixed(2)),
              Number(stateRef.current.playerZ.toFixed(2)),
            ],
            yaw: Number(stateRef.current.yaw.toFixed(3)),
            pitch: Number(stateRef.current.pitch.toFixed(3)),
            zone: getCurrentZone(stateRef.current.playerX, stateRef.current.playerY, stateRef.current.playerZ),
            mood: stateRef.current.mood,
            quality: stateRef.current.quality,
            ready: true,
            entered: stateRef.current.entered,
            drawCalls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
            loadedArt: artworksSys?.getLoadedStats() ?? { thumbs: 0, full: 0, total: 200 },
          }),
        };

        setLoadProgress(100);
        setReady(true);
      } catch (e) {
        console.error(e);
        if (!disposed) setError(`Fehler beim Laden der Galerie: ${String(e)}`);
      }
    };

    void init();

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (stateRef.current.inspecting) {
        if (k === 'escape') closeArtwork();
        if (k === 'arrowleft') changeArtworkRef.current(-1);
        if (k === 'arrowright') changeArtworkRef.current(1);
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
        stateRef.current.manualCam = false;
      }
      if (k === 'm' && stateRef.current.entered) {
        const next = !stateRef.current.minimap;
        stateRef.current.minimap = next;
        setMinimapOpen(next);
        setMinimapFloor(stateRef.current.playerY >= DIMENSIONS.MEZZ_Y * 0.55 ? 1 : 0);
      }
      if (k === 'l' && stateRef.current.entered) cycleMood();
      if (k === 'p' && stateRef.current.entered) togglePhotoMode();
      if (k === 'v' && stateRef.current.entered) actionsRef.current.toggleAudio?.();
      if (k === 't' && stateRef.current.entered) {
        const next = !stateRef.current.tour;
        stateRef.current.tour = next;
        stateRef.current.manualCam = false;
        setTourActive(next);
      }
      if (k === 'e' && stateRef.current.entered && stateRef.current.nearbyArtId) {
        actionsRef.current.openArtById?.(stateRef.current.nearbyArtId);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => stateRef.current.keys.delete(e.key.toLowerCase());

    const onMouseDown = (e: MouseEvent) => {
      if (!stateRef.current.entered || stateRef.current.inspecting || stateRef.current.minimap) return;
      stateRef.current.dragging = true;
      stateRef.current.lastMouseX = e.clientX;
      stateRef.current.lastMouseY = e.clientY;
    };
    const onMouseUp = () => {
      stateRef.current.dragging = false;
    };
    const onMouseMove = (e: MouseEvent) => {
      const st = stateRef.current;
      if (!st.entered || st.inspecting || st.minimap) return;
      if (document.pointerLockElement === renderer.domElement) {
        st.yaw -= e.movementX * 0.0022;
        st.pitch = Math.max(-1.1, Math.min(1.1, st.pitch - e.movementY * 0.0022));
        st.manualCam = false;
      } else if (st.dragging) {
        const dx = e.clientX - st.lastMouseX;
        const dy = e.clientY - st.lastMouseY;
        st.lastMouseX = e.clientX;
        st.lastMouseY = e.clientY;
        st.yaw += dx * 0.0042;
        st.pitch = Math.max(-1.1, Math.min(1.1, st.pitch + dy * 0.0036));
        st.manualCam = false;
      }
    };

    const onClickCanvas = (e: MouseEvent) => {
      if (!stateRef.current.entered || stateRef.current.inspecting || stateRef.current.minimap || stateRef.current.photoMode || !artworksSys) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc =
        document.pointerLockElement === renderer.domElement
          ? centerNDC
          : new THREE.Vector2(
              ((e.clientX - rect.left) / rect.width) * 2 - 1,
              1 - ((e.clientY - rect.top) / rect.height) * 2,
            );
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObjects(artworksSys.pickables, false)[0];
      if (hit && hit.distance <= 8.5 && hit.object.userData.art) {
        openArtwork(hit.object.userData.art as ArtItem);
      }
    };

    const onDoubleClick = () => {
      if (stateRef.current.entered && !stateRef.current.inspecting && !window.matchMedia('(pointer: coarse)').matches) {
        renderer.domElement.requestPointerLock?.();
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
    window.addEventListener('resize', onResize);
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

    const tick = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;
      const st = stateRef.current;
      st.simTime += dt;

      if (st.tour && st.entered && !st.inspecting) {
        st.tourT = (st.tourT + dt * 0.022) % 1;
        const p = tourPosCurve.getPointAt(st.tourT);
        const l = tourLookCurve.getPointAt(st.tourT);
        camera.position.copy(p);
        camera.lookAt(l);
        st.playerX = p.x;
        st.playerY = Math.max(0, p.y - DIMENSIONS.PLAYER_EYE_HEIGHT);
        st.playerZ = p.z;
      } else if (!st.manualCam) {
        if (st.entered && !st.inspecting && !st.minimap) {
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
          fwd += st.stickMove.y;
          strafe += st.stickMove.x;

          const moving = Math.hypot(fwd, strafe) > 0.05;
          if (moving) {
            const len = Math.max(1, Math.hypot(fwd, strafe));
            fwd /= len;
            strafe /= len;
            const speed = st.keys.has('shift') ? 8.2 : 5.1;
            const sinY = Math.sin(st.yaw);
            const cosY = Math.cos(st.yaw);
            const dx = (-sinY * fwd + cosY * strafe) * speed * dt;
            const dz = (-cosY * fwd - sinY * strafe) * speed * dt;
            const resolved = resolveMovement(st.playerX, st.playerY, st.playerZ, st.playerX + dx, st.playerZ + dz);
            st.playerX = resolved.x;
            st.playerY = THREE.MathUtils.lerp(st.playerY, resolved.y, Math.min(1, dt * 14));
            st.playerZ = resolved.z;
            st.headBobPhase += dt * (st.keys.has('shift') ? 10.5 : 7.8);
            const halfCycle = Math.floor(st.headBobPhase / Math.PI);
            if (halfCycle !== st.lastStepHalf) {
              st.lastStepHalf = halfCycle;
              audio.triggerFootstep(st.playerX < -18 ? 'wood' : 'stone');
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
          const bob = Math.sin(st.headBobPhase) * 0.022 * (st.keys.size > 0 ? 1 : 0);
          camera.position.set(st.playerX, st.playerY + DIMENSIONS.PLAYER_EYE_HEIGHT + bob, st.playerZ);
          camera.rotation.set(st.pitch, st.yaw, 0);
        }
      }

      env?.update(st.simTime);
      arch?.update(st.simTime, currentSunDir, currentSunCol);
      artworksSys?.updateAnimations(st.simTime);
      artworksSys?.updateProgressiveTextures(camera.position);
      audio.update(camera.position.x, camera.position.y, camera.position.z, dt);

      if (st.entered && !st.inspecting && !st.minimap && !st.photoMode && artworksSys) {
        raycaster.setFromCamera(centerNDC, camera);
        const hit = raycaster.intersectObjects(artworksSys.pickables, false)[0];
        const hitArt = hit && hit.distance <= 6.8 ? (hit.object.userData.art as ArtItem) : null;
        const nextId = hitArt?.id ?? null;
        if (nextId !== st.nearbyArtId) {
          st.nearbyArtId = nextId;
          setNearbyArt(hitArt);
        }
      }

      // Always keep live corner minimap position/orientation + zone badge smoothly synced!
      if (now - lastHudUpdate > 120) {
        lastHudUpdate = now;
        const zx = st.manualCam ? camera.position.x : st.playerX;
        const zy = st.manualCam ? Math.max(0, camera.position.y - DIMENSIONS.PLAYER_EYE_HEIGHT) : st.playerY;
        const zz = st.manualCam ? camera.position.z : st.playerZ;
        const zInfo = getCurrentZone(zx, zy, zz);
        if (zInfo.id !== st.currentZoneId) {
          st.currentZoneId = zInfo.id;
          setZone(zInfo);
        }
        if (!st.manualCam) {
          setPlayer2D({ x: st.playerX, y: st.playerY, z: st.playerZ, yaw: st.yaw });
        }
      }

      lighting?.render();
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('click', onClickCanvas);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      delete window.__MUSEUM_DEBUG__;
      audio.dispose();
      lighting?.dispose();
      artworksSys?.dispose();
      arch?.dispose();
      env?.dispose();
      mats?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [applyMood, applyQuality, closeArtwork, cycleMood, enterMuseum, openArtwork, togglePhotoMode, updatePhotoParams]);

  const selectedIdx = selectedArt ? orderedArt.findIndex((a) => a.id === selectedArt.id) : -1;
  const selectedCat = selectedArt ? CATEGORIES.find((c) => c.id === selectedArt.category) : null;

  const mapX = (wx: number) => (wx + 56) * 4;
  const mapY = (wz: number) => (wz + 40) * 4;
  const activeFloor: 0 | 1 = player2D.y >= DIMENSIONS.MEZZ_Y * 0.55 ? 1 : 0;

  return (
    <main className="kh-shell">
      <div className="kh-viewport" ref={mountRef} />

      {/* Welcome Overlay */}
      {!entered && (
        <div className="kh-welcome">
          <div className="kh-welcome-card">
            <p className="kh-kicker">Schweiz · Edition II · Helvetia &amp; Oneiric</p>
            <h1 className="kh-title">Kunsthalle Trapanotto</h1>
            <p className="kh-lead">
              Ein zweigeschossiges Museum aus Jura-Kalkstein und Valser Quarzit mit
              GTAO, Echtzeit-Reflexionen, Lichthof, Nachtgewölbe, 200 Gemälden und Alpenblick.
            </p>
            {error && <p className="kh-error">{error}</p>}
            <button className="kh-enter-btn" disabled={!ready} onClick={enterMuseum}>
              <span>{ready ? 'Kunsthalle betreten' : `Architektur wird geladen… ${loadProgress}%`}</span>
              <ArrowUpRight size={18} />
            </button>
            <div className="kh-hints">
              <span><b>WASD</b> Gehen</span>
              <span><b>Maus</b> Umsehen</span>
              <span><b>M</b> Grundriss</span>
              <span><b>L</b> Licht</span>
              <span><b>P</b> Foto-Modus</span>
              <span><b>V</b> Ton</span>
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

          <div className="kh-toolbar">
            <button className="kh-tool-btn" onClick={cycleMood} title="Lichtstimmung wechseln (L)">
              {mood === 'morning' ? <Sun size={14} /> : mood === 'golden' ? <Sunset size={14} /> : <Moon size={14} />}
              <span>{mood === 'morning' ? 'Morgen' : mood === 'golden' ? 'Abendlicht' : 'Vernissage'}</span>
            </button>
            <button className="kh-tool-btn" onClick={cycleQuality} title="Grafikqualität wechseln">
              <SlidersHorizontal size={14} />
              <span>{quality === 'ultra' ? 'Ultra' : quality === 'high' ? 'Hoch' : 'Standard'}</span>
            </button>
            <button
              className={`kh-tool-btn${audioOn ? ' is-active' : ''}`}
              onClick={() => actionsRef.current.toggleAudio?.()}
              title="Raumakustik an/aus (V)"
            >
              {audioOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
            <button className="kh-tool-btn" onClick={() => togglePhotoMode(true)} title="Foto-Modus mit DoF (P)">
              <Camera size={14} />
            </button>
            <button
              className={`kh-tool-btn${tourActive ? ' is-active' : ''}`}
              onClick={() => {
                const next = !tourActive;
                stateRef.current.tour = next;
                stateRef.current.manualCam = false;
                setTourActive(next);
              }}
              title="Geführter Rundgang (T)"
            >
              {tourActive ? <Square size={12} /> : <Play size={12} />}
              <span>{tourActive ? 'Stopp' : 'Rundgang'}</span>
            </button>
            <button
              className={`kh-tool-btn${minimapOpen ? ' is-active' : ''}`}
              onClick={() => {
                const next = !minimapOpen;
                stateRef.current.minimap = next;
                setMinimapOpen(next);
                setMinimapFloor(activeFloor);
              }}
              title="Grundriss & Teleport (M)"
            >
              <MapIcon size={14} />
            </button>
            <div className="kh-progress-pill">
              <Compass size={13} />
              <span>{visited.size} / 200</span>
            </div>
          </div>

          <div className={`kh-reticle${nearbyArt ? ' is-active' : ''}`} aria-hidden="true" />

          {nearbyArt && (
            <button className="kh-art-prompt" onClick={() => openArtwork(nearbyArt)}>
              <span className="kh-art-prompt-cat">
                {CATEGORIES.find((c) => c.id === nearbyArt.category)?.name}
              </span>
              <strong>{nearbyArt.title}</strong>
              <span className="kh-art-prompt-cta">Ansehen · Klick oder E</span>
            </button>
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
                <span className="kh-corner-floor">{activeFloor === 0 ? 'EG · 0 m' : 'OG · +5.6 m'}</span>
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
                viewBox="0 0 448 280"
                className="kh-corner-svg"
                onClick={() => {
                  stateRef.current.minimap = true;
                  setMinimapOpen(true);
                  setMinimapFloor(activeFloor);
                }}
              >
                <rect x="0" y="0" width="448" height="16" fill="#3a546d" opacity="0.55" />
                <text x="224" y="11" textAnchor="middle" className="kh-corner-label" style={{ fill: '#dbe8f5' }}>ALPEN</text>
                <g transform="translate(0, 12)">
                  {/* Helvetia */}
                  <rect x={mapX(-54)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#e8e2d6" stroke="#8a7e6e" strokeWidth="2" />
                  <rect x={mapX(-42)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#a8c298" stroke="#4d6045" strokeWidth="1.5" />
                  {/* Oneiric */}
                  <rect x={mapX(18)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#1f242e" stroke="#b49257" strokeWidth="2" />
                  <rect x={mapX(30)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#0c1220" stroke="#c3a46e" strokeWidth="1.5" />
                  {activeFloor === 0 ? (
                    <>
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
                      <path
                        d={`M ${mapX(-16.8)} ${mapY(-5)} A ${16.8 * 4} ${16.8 * 4} 0 0 0 ${mapX(16.8)} ${mapY(-5)} L ${mapX(12.3)} ${mapY(-5)} A ${12.3 * 4} ${12.3 * 4} 0 0 1 ${mapX(-12.3)} ${mapY(-5)} Z`}
                        fill="#d7cebe" stroke="#7d7261"
                      />
                    </>
                  )}
                  {/* Subtle FOV vision cone + player directional arrow */}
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

      {/* Full Interactive Two-Level Architectural Floorplan Modal */}
      {entered && minimapOpen && !selectedArt && (
        <div
          className="kh-minimap-backdrop"
          onClick={() => {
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
                <button className={minimapFloor === 0 ? 'is-active' : ''} onClick={() => setMinimapFloor(0)}>
                  Erdgeschoss (0 m)
                </button>
                <button className={minimapFloor === 1 ? 'is-active' : ''} onClick={() => setMinimapFloor(1)}>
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

            <svg viewBox="0 0 448 280" className="kh-map-svg">
              <rect x="0" y="0" width="448" height="20" fill="#46627a" opacity="0.55" />
              <text x="224" y="13.5" textAnchor="middle" className="kh-map-label-sm" style={{ fill: '#e8f1f8' }}>
                ALPENPANORAMA &amp; SEE
              </text>
              <g transform="translate(0, 12)">
                <rect x={mapX(-54)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#ede7dc" stroke="#8a7e6e" strokeWidth="1.5" />
                <rect x={mapX(-42)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#b7cba9" stroke="#53664b" strokeWidth="1.2" />
                <text x={mapX(-36)} y={mapY(-5.5)} textAnchor="middle" className="kh-map-label-xs" style={{ fill: '#273425' }}>LICHTHOF</text>
                <rect x={mapX(18)} y={mapY(-28)} width={36 * 4} height={42 * 4} fill="#1d222b" stroke="#b49257" strokeWidth="1.5" />
                <rect x={mapX(30)} y={mapY(-13)} width={12 * 4} height={14 * 4} fill="#0c1220" stroke="#c3a46e" strokeWidth="1.2" />
                <text x={mapX(36)} y={mapY(-5.5)} textAnchor="middle" className="kh-map-label-xs" style={{ fill: '#ebd5a7' }}>SPIEGEL</text>

                {minimapFloor === 0 ? (
                  <>
                    <rect x={mapX(-10)} y={mapY(-37)} width={20 * 4} height={27 * 4} fill="#e5dfd5" stroke="#8a7e6e" />
                    <rect x={mapX(-13.7)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#cfc4b0" stroke="#7d7261" />
                    <rect x={mapX(10.3)} y={mapY(-22.2)} width={3.4 * 4} height={11.6 * 4} fill="#cfc4b0" stroke="#7d7261" />
                    <rect x={mapX(-8.5)} y={mapY(16)} width={17 * 4} height={9 * 4} fill="#dcd4c6" stroke="#8a7e6e" />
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
                    <path
                      d={`M ${mapX(-16.8)} ${mapY(-5)} A ${16.8 * 4} ${16.8 * 4} 0 0 0 ${mapX(16.8)} ${mapY(-5)} L ${mapX(12.3)} ${mapY(-5)} A ${12.3 * 4} ${12.3 * 4} 0 0 1 ${mapX(-12.3)} ${mapY(-5)} Z`}
                      fill="#d7cebe" stroke="#7d7261"
                    />
                    <text x={mapX(0)} y={mapY(-23.2)} textAnchor="middle" className="kh-map-label-xs" style={{ fill: '#222624' }}>SKYBRIDGE</text>
                  </>
                )}

                {LANDMARKS.filter((lm) => lm.floor === minimapFloor).map((lm) => {
                  const ly = lm.id === 'helvetia-gf' || lm.id === 'entry' || lm.id === 'oneiric-gf'
                    ? mapY(lm.pos[2]) - 10
                    : mapY(lm.pos[2]) + 14;
                  const lx =
                    lm.id === 'stairs-w' ? mapX(lm.pos[0]) + 28 :
                    lm.id === 'oneiric-gf' ? mapX(lm.pos[0]) + 24 :
                    lm.id === 'courtyard' ? mapX(lm.pos[0]) - 18 :
                    mapX(lm.pos[0]);
                  const labelText =
                    lm.id === 'oneiric-gf' ? 'Spiegelhalle' :
                    lm.id === 'courtyard' ? 'Lichthof' :
                    lm.id === 'stairs-w' ? 'Treppe' :
                    lm.label;
                  return (
                    <g
                      key={lm.id}
                      className="kh-map-pin"
                      onClick={() => {
                        actionsRef.current.teleport?.(lm.pos, lm.lookAt);
                        stateRef.current.minimap = false;
                        setMinimapOpen(false);
                      }}
                    >
                      <circle cx={mapX(lm.pos[0])} cy={mapY(lm.pos[2])} r="5.5" fill="#a8844c" stroke="#fff" strokeWidth="1.4" />
                      <text x={lx} y={ly} textAnchor="middle" className="kh-map-pin-label" fill={lm.pos[0] > 18 ? '#f1e7d5' : '#222624'}>
                        {labelText}
                      </text>
                    </g>
                  );
                })}

                {activeFloor === minimapFloor && (
                  <g transform={`translate(${mapX(player2D.x)}, ${mapY(player2D.z)}) rotate(${(-player2D.yaw * 180) / Math.PI})`}>
                    <polygon points="0,-10 5,6 0,3 -5,6" fill="#c94b38" stroke="#fff" strokeWidth="1" />
                  </g>
                )}
              </g>
            </svg>
            <p className="kh-minimap-tip">Klicke auf einen goldenen Punkt, um direkt dorthin zu wechseln.</p>
          </div>
        </div>
      )}

      {/* Full-Screen Luxury Artwork Lightbox */}
      {selectedArt && (
        <div className="kh-lightbox" onClick={closeArtwork}>
          <button className="kh-lb-close" onClick={closeArtwork} aria-label="Schliessen">
            <X size={24} />
          </button>
          <button
            className="kh-lb-zoom"
            onClick={(e) => {
              e.stopPropagation();
              setZoomed((z) => !z);
            }}
            aria-label={zoomed ? 'Verkleinern' : 'Vergrössern'}
          >
            {zoomed ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
          </button>
          <button
            className="kh-lb-nav prev"
            onClick={(e) => {
              e.stopPropagation();
              changeArtwork(-1);
            }}
            aria-label="Vorheriges Werk"
          >
            <ArrowLeft size={26} />
          </button>
          <button
            className="kh-lb-nav next"
            onClick={(e) => {
              e.stopPropagation();
              changeArtwork(1);
            }}
            aria-label="Nächstes Werk"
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
            <img src={assetUrl(selectedArt.src)} alt={selectedArt.title} />
          </div>

          <div className="kh-lb-caption" onClick={(e) => e.stopPropagation()}>
            <span className="kh-lb-meta">
              {selectedCat?.wing === 'oneiric' ? 'Sammlung Oneiric' : 'Sammlung Helvetia'} · {selectedCat?.name} · Werk{' '}
              {selectedIdx + 1} / {orderedArt.length}
            </span>
            <h2>{selectedArt.title}</h2>
            {selectedCat && <p>{selectedCat.description}</p>}
          </div>
        </div>
      )}
    </main>
  );
}
