import * as THREE from 'three';
import { BENCHES, CATEGORIES, DIMENSIONS, LANDMARKS, type LightingMood, type QualityPreset, type WeatherMode } from '@/lib/museum/architecture-spec';
import { SWIM_FLOOR_Y, getCurrentZone, getFloorHeight, getTerrainHeight, inOpenLake, isSwimming, setNavigationHeightField, type ZoneInfo } from '@/lib/museum/navigation';
import { createMaterialLibrary } from '@/lib/museum/materials';
import { DetailWork } from '@/lib/museum/detail-work';
import { createAlpineEnvironment } from '@/lib/museum/environment';
import { loadHeightField } from '@/lib/museum/landscape';
import { readGuestBook } from '@/lib/museum/guest-book';
import type { Depot } from '@/lib/museum/depot';
import { LIFT, LIFT_ABOVE, depotAt, isBelow } from '@/lib/museum/depot-spec';
import type { Cabinet } from '@/lib/museum/cabinet';
import { cabinetAt } from '@/lib/museum/cabinet-spec';
import { WALL_COLOURS } from '@/lib/museum/cabinet-store';
import { ISLAND, PAVILION_BENCHES } from '@/lib/museum/pavilion-spec';
import { buildMuseumArchitecture } from '@/lib/museum/builder';
import { collectPickables } from '@/lib/museum/art-picking';
import { buildArtworksAndSculptures, loadArtManifest, type ArtItem } from '@/lib/museum/artworks';
import { createLightingSystem, type PhotoParams, type AAAPipelineStats } from '@/lib/museum/lighting';
import { createMuseumAudio } from '@/lib/museum/audio';
import { FrameClock, viewActive } from '@/lib/museum/frame-clock';
import { FrameBudget, renderRatio } from '@/lib/museum/frame-budget';
import { TIER_PROFILES, detectBrowserQualityPreset } from '@/lib/museum/device-profile';
import { installFastLights } from '@/lib/museum/fast-lights';
import { installSceneWatch } from '@/lib/museum/still-matrices';
import { textures } from '@/lib/museum/texture-stream';
import { updateModels, resetModels } from '@/lib/museum/ph-models';

import { advanceVisitor } from '@/lib/museum/movement';
import { recoveryKey } from '@/lib/museum/recovery';
import { CATALOG_ID_MAP, CATALOG_SPREADS } from '@/lib/museum/catalog';
import type { MuseumBindings } from './use-museum';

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
        scale: number;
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

export const SEATS = [...BENCHES, ...PAVILION_BENCHES];

export function startMuseum(host: HTMLDivElement, bindings: MuseumBindings) {
  const {
    setError, setReady, setLoadProgress, setQuality, setAudioOn, setPointerLocked,
    setShowLockHint, setVaultFound, setSearchOpen, setLift, setGuestOpen, setCabinetOpen, setTrailOpen,
    cabinetRef, guestBookRef, setCatalogSpread, setCornerMapVisible, setInBoatActive, setTelescopeActive,
    setSittingActive, setCrouchingActive, setFlyingActive, setActivePrompt, setZone, setNearbyArt,
    setOrderedArt, hudPosition, setMinimapOpen, setMinimapFloor, setTourActive, stateRef, actionsRef, showToast,
    applyCabinet, applyWeather, cycleWeather, applyMood, cycleMood, applyQuality, updatePhotoParams,
    togglePhotoMode, openArtwork, closeArtwork, changeArtworkRef, enterMuseum,
  } = bindings;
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
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const budget = new FrameBudget(detectedQuality, saveData);
  renderer.setPixelRatio(renderRatio(detectedQuality, host.clientWidth, host.clientHeight, window.devicePixelRatio));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('aria-label', '3D-Rundgang, mit WASD oder Pfeiltasten bewegen');
  host.appendChild(renderer.domElement);

  let firstLockedMotion = false;
  const requestLock = () => {
    if (window.matchMedia('(pointer: coarse)').matches) return;
    firstLockedMotion = true;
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
  const report = (pct: number) => {
    if (disposed) return;

    const next = Math.min(100, Math.floor(pct));
    if (next > shownProgress) {
      shownProgress = next;
      setLoadProgress(next);
    }
  };
  const compact = detectedQuality === 'mobile' || detectedQuality === 'standard';

  textures.reset();
  void loadArtManifest().catch(() => {}); // awaited again when building the exhibition
  // Keep the first attempt so a late network failure gets the same single retry as an early one.
  const initialHeight = loadHeightField().catch(() => null);

  const init = async () => {
    const tStart = performance.now();
    try {
      const mobile = detectedQuality === 'mobile';
      resetModels(mobile, pumpModels);
      stateRef.current.quality = detectedQuality;
      setQuality(detectedQuality);
      textures.configure(renderer, detectedQuality, TIER_PROFILES[detectedQuality].maxAnisotropy);
      report(12);
      await yieldUI();
      if (disposed) return;
      mats = createMaterialLibrary(renderer);
      textures.start();
      report(16);
      await yieldUI();
      if (disposed) return;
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
      report(28);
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
      report(38);
      await yieldUI();
      if (disposed) return;
      artworksSys = await buildArtworksAndSculptures(
        renderer,
        mats,
        undefined,
        () => { lighting?.refreshShadows(); arch?.forceReflectorsRefresh(); },
        detectedQuality,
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

      report(46);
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
      const showShare = () => report(50 + shaderShare * 24 + textures.progress() * 24);
      const compileStart = performance.now();
      const compiled = lighting.precompile((f) => { shaderShare = f; showShare(); }).then(() => {
        performance.measure('gallery:shader-precompile', { start: compileStart });
      });
      await compiled;
      if (disposed) return;
      report(98);
      await yieldUI();
      if (disposed) return;
      lighting.render(); // warms the post-processing chain behind the curtain
      shadersReady = true;
      entranceReadyAt = performance.now();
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

      actionsRef.current.resetQuality = () => applyQuality(detectedQuality, false);
      actionsRef.current.setQuality = (q: QualityPreset) => {
        budget.reset(1);
        textures.setQuality(q, TIER_PROFILES[q].maxAnisotropy);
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
          scale: budget.scale,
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
      report(100);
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
      // Chromium can report cursor recentering as a large relative move
      // when acquiring pointer lock. Preserve the entry or restored view.
      if (firstLockedMotion && (e.movementX || e.movementY)) {
        firstLockedMotion = false;
        if (Math.max(Math.abs(e.movementX), Math.abs(e.movementY)) >= 140) return;
      }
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

  let rafId = 0;
  const clock = new FrameClock();
  let lastHudUpdate = 0;
  let lastHudX = 1e5;
  let lastHudY = 1e5;
  let lastHudZ = 1e5;
  let lastHudYaw = 1e5;
  const playerFootPos = new THREE.Vector3();

  let sceneFrames = 0;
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
  const advancePlayer = (dt: number) =>
    advanceVisitor(dt, stateRef.current, camera, env, arch, depot, audio, setTourActive, setSittingActive);

  function pumpModels() {
    if (disposed || document.hidden || recoveryTimer !== undefined || !lighting || isBelow(camera.position.y)) return;
    const view = stateRef.current;
    if (!viewActive(view) && (view.entered || saveData || performance.now() - entranceReadyAt <= 500)) return;
    updateModels(camera, lighting.prepareModel);
  }

  const tick = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    if (recoveryTimer !== undefined || document.hidden) return;
    const st = stateRef.current;
    textures.pump(st.quality === 'mobile' ? 1.5 : 3);
    if (!shadersReady || !lighting) return;

    const rawDt = clock.advance(now, st);
    const age = now - entranceReadyAt;
    if (!rawDt) {
      budget.reset();
      // Keep the cover still. Only use idle time for small batches of work.
      if (st.entered || saveData) return;
    }
    if (exteriorPending && env && age > 150) {
      exteriorPending = false;
      textures.warmExterior();
      void lighting.loadReflections(details);
      void env.refineTerrain(details).then(() => {
        if (disposed) return;
        env?.forceLakeReflectorRefresh();
        lighting?.resetTemporalHistory();
      });
    }
    pumpModels();
    if (!rawDt) {
      if (age > 900) textures.warmInterior();
      streamDetails(now, false, false);
      return;
    }

    const dt = Math.min(rawDt, 0.05);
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
      const nextTier = budget.sample(st.quality, rawDt);
      if (nextTier) {
        applyQuality(nextTier, false);
        showToast(`Grafik automatisch angepasst: ${TIER_PROFILES[nextTier].label}`);
      } else if (budget.scale !== previous) lighting?.setResolutionScale(budget.scale);
    }
    artworksSys?.updateAnimations(st.simTime);
    textures.enter();
    artworksSys?.updateProgressiveTextures(camera.position, st.yaw);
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
    lighting.render();
    sceneFrames++;
    streamDetails(now, true, rawDt > 0.025 || performance.now() - now > 12);
  };

  function streamDetails(now: number, walking: boolean, busy: boolean) {
    const slice = busy ? 0.5 : compact ? 1.5 : 3;
    if (details.pump(slice) || now < nextShaderBatch || now - entranceReadyAt < 100) return;
    lighting?.warmHiddenShaders(walking ? (busy ? 4 : 8) : 24);
    nextShaderBatch = now + (walking ? 100 : 50);
  }

  const pause = () => {
    clock.pause();
    budget.reset();
    stateRef.current.keys.clear();
  };
  document.addEventListener('visibilitychange', pause);
  rafId = requestAnimationFrame(tick);

  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', pause);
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
}
