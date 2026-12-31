import { useEffect, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, Camera, ChevronDown, ChevronUp, CloudFog, CloudSun, Download, Feather, Frame, Map as MapIcon, Play, Search, SlidersHorizontal, Snowflake, Sparkles, Square, Sun, Sunset, Moon, Volume2, VolumeX, X, ZoomIn, ZoomOut } from 'lucide-react';
import { CollectionFilters, WorkInfo } from '@/components/collection';
import { MuseumDialog } from '@/components/museum-dialog';
import { StartupFallback } from '@/components/startup-fallback';
import { type HudPosition } from '@/lib/museum/hud-position';
import { AnalogStick } from '@/components/analog-stick';
import { CATEGORIES, LANDMARKS, PAINTING_SLOTS, type TourLandmark } from '@/lib/museum/architecture-spec';
import { isSwimming } from '@/lib/museum/navigation';
import { GuestBook } from '@/components/guest-book';
import { DEPOT, LIFT, LIFT_ABOVE, PARTITION, RACK } from '@/lib/museum/depot-spec';
import { CABINET, DOOR as CABINET_DOOR_SPEC } from '@/lib/museum/cabinet-spec';
import { toggleWork } from '@/lib/museum/cabinet-store';
import { CabinetPanel } from '@/components/cabinet-panel';
import { Stamp, TrailHud, TrailPanel } from '@/components/trail-card';
import { clearTrail, stamp, stampsOn, trailOf } from '@/lib/museum/trails';
import { TIER_PROFILES, QUALITY_ORDER } from '@/lib/museum/device-profile';
import { assetUrl } from '@/lib/assets';

import { CATALOG_SPREADS } from '@/lib/museum/catalog';
import { SEATS, startMuseum } from './runtime';

import { useMuseum } from './use-museum';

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
  const {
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
  } = useMuseum(setError);
  useEffect(() => {
    if (mountRef.current) return startMuseum(mountRef.current, bindings);
  }, [bindings, mountRef]);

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
            {touch ? (
              <label className="kh-tool-btn kh-quality">
                <SlidersHorizontal size={14} />
                <span>{en ? quality : TIER_PROFILES[quality].label}</span>
                <select aria-label={en ? 'Graphics quality' : 'Grafikqualität'} value={automatic ? 'auto' : quality}
                  onChange={event => chooseQuality(event.target.value)}>
                  <option value="auto">Auto · {en ? quality : TIER_PROFILES[quality].label}</option>
                  {QUALITY_ORDER.map(tier => <option key={tier} value={tier}>{en ? tier : TIER_PROFILES[tier].label}</option>)}
                </select>
              </label>
            ) : <button className="kh-tool-btn" onClick={cycleQuality} title={en ? 'Change graphics quality' : 'Grafikqualität wechseln (Ultra / High-End / Mittel / Mobil)'}>
              <SlidersHorizontal size={14} />
              <span>{en ? quality : TIER_PROFILES[quality].label}</span>
            </button>}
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
