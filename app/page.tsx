'use client';
import {wcFloorHeight} from '../lib/museum-layout';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import * as THREE from 'three';
import { createMuseumRenderer } from '@/lib/museum-renderer';
import { AnalogStick } from '@/components/analog-stick';
import { swissSculpture } from '@/lib/swiss-sculptures';
import { assetUrl } from '@/lib/assets';
const PLAYER_EYE_HEIGHT = 1.9;
import {
  inspectionPoint,
  pickArtwork,
  adjacentArtwork,
} from '@/lib/art-interaction';
import { museumRoom, walkableFloor, roomCenter } from '@/lib/museum-layout';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog';
import {
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
} from 'lucide-react';
const categoryNames = [
  'Glacial Dreams',
  'Bureaucratic Surrealism',
  'Alpine Night Trains',
  'Cowbell Cosmos',
  'Submerged Cantons',
  'Fondue Futures',
  'Clockwork Botanica',
  'The Swiss Absurd',
  'Velvet Avalanches',
  'Postcard Anomalies',
  'The Bureau of Impossible Weather',
  'Botanical Machines',
  'Ocean in the Attic',
  'Architecture of Sleep',
  'The Parliament of Birds',
  'Soft Time',
  'Celestial Domesticity',
  'Anatomy of Silence',
  'Desert of Forgotten Objects',
  'The Last Carnival',
];
const categoryDescriptions = [
  'Where the ice remembers a different Switzerland.',
  'The uncanny poetry of stamps, forms, and perfect order.',
  'Journeys through the blue hour and beyond.',
  'Small alpine sounds, infinitely large universes.',
  'A country quietly dreaming beneath the surface.',
  'Tomorrow, served at the melting point.',
  'Where precision takes root and time blossoms.',
  'Old mountain spirits find a new architecture.',
  'The mountain unravels in folds of colour.',
  'Familiar places. Beautifully impossible circumstances.',
  'Weather that refuses to follow the rules.',
  'Where roots and mechanisms intertwine.',
  'The sea has moved upstairs.',
  'Rooms built from dreams.',
  'A winged assembly beyond reason.',
  'Clocks surrender to the impossible.',
  'The universe makes itself at home.',
  'Quiet takes an unexpected shape.',
  'Lost things find a desert of their own.',
  'The carnival after the world has gone.',
];
const categoryAccents = [
  '#587d91',
  '#a87357',
  '#526d91',
  '#af9559',
  '#40877f',
  '#ce9856',
  '#6e8861',
  '#a07873',
  '#a2758b',
  '#6893a0',
  '#df794d',
  '#a9b878',
  '#70a6ba',
  '#ab94c3',
  '#d2b674',
  '#d8959b',
  '#8aa8db',
  '#bcb9b1',
  '#d3a471',
  '#c57eab',
];
const galleryOrder = [
  0, 6, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
];
const galleries = galleryOrder.map((category) => categoryNames[category]);
const descriptions = galleryOrder.map(
  (category) => categoryDescriptions[category],
);
const accents = galleryOrder.map((category) => categoryAccents[category]);
type Art = {
  id: string;
  title: string;
  category: number;
  src: string;
  thumb?: string;
  description?: string;
};
export default function Museum() {
  const mount = useRef<HTMLDivElement>(null),
    engine = useRef<any>(null),
    enteredRef = useRef(false),
    inspectingRef = useRef(false);
  const [interactionTitle,setInteractionTitle]=useState("WC");
  const [doorHint,setDoorHint]=useState<string|null>(null);
  const [room, setRoom] = useState(-1),
    [entered, setEntered] = useState(false),
    [nearby, setNearby] = useState<Art | null>(null),
    [walking, setWalking] = useState(false),
    [ready, setReady] = useState(false),
    [loadProgress, setLoadProgress] = useState(0),
    [error, setError] = useState(''),
    [mouseHint, setMouseHint] = useState(''),
    [selected, setSelected] = useState<Art | null>(null),
    [art, setArt] = useState<Art[]>([]),
    [visited, setVisited] = useState<Set<string>>(new Set()),
    [tour, setTour] = useState(false);
  const [promptArt, setPromptArt] = useState<Art | null>(null);
  const [promptFading, setPromptFading] = useState(false);
  useEffect(() => {
    if (selected || !entered) { setPromptArt(null); setPromptFading(false); return; }
    if (nearby) { setPromptArt(nearby); setPromptFading(false); return; }
    const fade = window.setTimeout(() => setPromptFading(true), 500);
    const hide = window.setTimeout(() => setPromptArt(null), 700);
    return () => { window.clearTimeout(fade); window.clearTimeout(hide); };
  }, [nearby, selected, entered]);
  useEffect(() => {
    fetch(assetUrl('/art/manifest.json'))
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (!Array.isArray(data) || !data.length) throw new Error('Empty collection');
        setArt((data as Art[]).map(item => ({
          ...item,
          src: assetUrl(item.src),
          thumb: item.thumb ? assetUrl(item.thumb) : undefined,
        })));
      })
      .catch(() => setError('Die Sammlung konnte nicht geladen werden. Bitte lade die Seite erneut.'));
  }, []);
  useEffect(() => {
    if (!mount.current || art.length === 0) return;
    const host = mount.current,
      scene = new THREE.Scene();
    scene.background = new THREE.Color('#e9ecea');
    scene.fog = new THREE.Fog('#e9ecea', 35, 100);
    const camera = new THREE.PerspectiveCamera(
      53.1,
      host.clientWidth / host.clientHeight,
      0.1,
      180,
    );
    camera.position.set(0, PLAYER_EYE_HEIGHT, 11);
    camera.rotation.order = 'YXZ';
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setError(
        'Die 3D-Galerie konnte nicht gestartet werden. Bitte verwende einen Browser mit aktiviertem WebGL.',
      );
      return;
    }
    renderer.setSize(host.clientWidth, host.clientHeight);
    // Keep the mobile gallery at a predictable 1x render target so high-res
    // painting textures remain crisp without following a phone's often much
    // higher device-pixel ratio.
    const galleryPixelRatio = Math.min(devicePixelRatio, coarsePointer ? 1.0 : 1.4);
    // The wall lettering and artwork sources have their own higher-resolution
    // canvases/textures, so the entrance can use a lighter render target on
    // phones without making those assets soft.
    const foyerPixelRatio = coarsePointer ? Math.min(devicePixelRatio, 1.0) : galleryPixelRatio;
    renderer.setPixelRatio(foyerPixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    // Keep the renderer lightweight on phones, while rendering architectural
    // lettering at a higher internal resolution so it stays readable up close.
    const textScale = coarsePointer ? 1.5 : 1;
    const foyerTextScale = coarsePointer ? 2 : 1;
    const prepareCanvasText = (texture: THREE.CanvasTexture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = true;
      texture.needsUpdate = true;
      return texture;
    };
    host.appendChild(renderer.domElement);
    // Lighting is provided by the Blender architecture renderer.
    const sun = new THREE.DirectionalLight(0xfff5e5, 2.1);
    sun.position.set(-4, 12, 5);

    const walls: THREE.Box3[] = [],
      paintings: THREE.Mesh[] = [],
      blockers: THREE.Mesh[] = [];
    let offsetX = -12,
      offsetZ = -20,
      dark = false;
    const floating: THREE.Mesh[] = [];
    function box(
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      color: string,
      collide = false,
    ) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({
          color: dark
            ? {
                '#b6a18a': '#303238',
                '#99856e': '#41434a',
                '#e1e0d9': '#202328',
                '#e6e5de': '#25282e',
                '#e4e4df': '#191c21',
                '#70503a': '#252727',
              }[color] || color
            : color,
          roughness: dark ? 0.62 : 0.85,
        }),
      );
      m.position.set(x + offsetX, y, z + offsetZ);
      scene.add(m);
      if (collide) {
        walls.push(new THREE.Box3().setFromObject(m));
        blockers.push(m);
      }
      return m;
    }
    // Ten connected gallery bays; doorways remain open along the central axis.
    for (let g = 0; g < 20; g++) {
      dark = g >= 10;
      offsetX = dark ? 12 : -12;
      let z = -(g % 10) * 20;
      box(16, 0.18, 20, 0, -0.12, z, '#b6a18a');
      for (let k = 0; k < 20; k++)
        box(16, 0.005, 0.018, 0, -0.024, z - 10 + k, '#99856e');
      box(0.3, 5, 20, -8, 2.5, z, '#e1e0d9', true);
      box(0.3, 5, 20, 8, 2.5, z, '#e1e0d9', true);
      for (const x of [-5.1, 5.1])
        box(5.8, 5, 0.3, x, 2.5, z - 10, '#e6e5de', true);
      box(4.4, 1.4, 0.3, 0, 4.3, z - 10, '#e6e5de');
      box(16, 0.15, 5, 0, 5, z - 7.5, '#e4e4df');
      box(16, 0.15, 5, 0, 5, z + 7.5, '#e4e4df');
      for (const x of [-5, 5]) {
        box(0.07, 0.06, 17, x, 4.7, z, '#565650');
        for (let j = 0; j < 5; j++)
          box(0.18, 0.09, 0.3, x, 4.6, z - 8 + j * 4, '#2e302b');
      }
      const light = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 9),
        new THREE.MeshBasicMaterial({
          color: dark ? '#14171e' : '#fcffff',
          side: THREE.DoubleSide,
        }),
      );
      light.rotation.x = Math.PI / 2;
      light.position.set(offsetX, 5.05, z + offsetZ);
      scene.add(light);
      // Architectural seating in each bay.
      box(3.8, 0.18, 1.1, 0, 0.6, z - 1, '#70503a', false);
      for (const x of [-1.4, 1.4])
        box(0.12, 0.55, 0.8, x, 0.28, z - 1, '#292d29');
      // Wall heading as a typographic texture.
      const c = document.createElement('canvas');
      c.width = 1024 * textScale;
      c.height = 256 * textScale;
      const ctx = c.getContext('2d')!;
      ctx.setTransform(textScale, 0, 0, textScale, 0, 0);
      ctx.fillStyle = dark ? '#25282e' : '#e6e5de';
      ctx.fillRect(0, 0, 1024, 256);
      ctx.fillStyle = dark ? '#e6dac6' : '#151c19';
      ctx.font = '28px Arial';
      ctx.fillText(
        (dark ? 'Oneiric' : 'Helvetia') +
          '   /   Galerie ' +
          String((g % 10) + 1).padStart(2, '0'),
        35,
        55,
      );
      ctx.font = 'bold 52px Arial';
      ctx.fillText(galleries[g], 35, 140, 950);
      const labelTexture = prepareCanvasText(new THREE.CanvasTexture(c));
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(4.5, 1.125),
        new THREE.MeshBasicMaterial({ map: labelTexture, toneMapped: false }),
      );
      label.position.set(offsetX - 5, 2.4, z + offsetZ - 9.82);
      label.userData.galleryRoom=g;
      scene.add(label);
      if (dark) {
        const glow = new THREE.PointLight(accents[g], 24, 16, 2);
        glow.position.set(offsetX, 4, z + offsetZ);
        scene.add(glow);
        const strip = box(10, 0.05, 0.15, 0, 4.65, z + 4, accents[g]);
        const material = strip.material as THREE.MeshStandardMaterial;
        material.emissive.set(accents[g]);
        material.emissiveIntensity = 2;
        const sculpture = new THREE.Mesh(
          new THREE.TorusKnotGeometry(
            0.55,
            0.13,
            64,
            10,
            2 + (g % 3),
            3 + (g % 2),
          ),
          new THREE.MeshStandardMaterial({
            color: accents[g],
            metalness: 0.8,
            roughness: 0.2,
          }),
        );
        sculpture.position.set(offsetX, 3, z + offsetZ - 1);
        scene.add(sculpture);
        floating.push(sculpture);
      }
    }
    // Final bays retain their split doorway walls; no solid rear collision cap.
    offsetX = 0;
    offsetZ = 0;
    dark = false;
    // A stone entrance hall with two illuminated portals and a brass spine.
    const stone = (mesh: THREE.Mesh, roughness = 0.28, metalness = 0.12) => {
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.roughness = roughness;
      material.metalness = metalness;
      return mesh;
    };
    const glow = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => {
      const mesh = box(w, h, d, x, y, z, color);
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.emissive.set(color);
      mat.emissiveIntensity = 3;
      return mesh;
    };
    stone(box(44, 0.2, 24, 0, -0.13, 2, '#80776b'));
    box(0.3, 6, 24, -22, 3, 2, '#c5b49b', true);
    box(0.3, 6, 10.25, 22, 3, -4.875, '#23252a', true);
    box(0.3, 6, 10.25, 22, 3, 8.875, '#23252a', true);
    box(44, 6, 0.3, 0, 3, 14, '#554b3e', true);
    for (const [x, width] of [[-18, 8], [0, 20], [18, 8]]) {
      stone(box(width, 6, 0.3, x, 3, -10, x < -10 ? '#bbac94' : '#181a1d', true), 0.42);
      glow(width, 0.035, 0.08, x, 5.93, -9.79, '#ffe0a3');
      glow(width, 0.035, 0.08, x, 0.05, -9.79, '#ffdda0');
    }
    box(44, 0.15, 24, 0, 6, 2, '#625748');
    // Fine joints in the central graphite wall.
    for (let x = -10; x <= 10; x += 2.5)
      box(0.015, 5.9, 0.025, x, 3, -9.83, '#0d1012');
    for (let x = -0.8; x <= 0.81; x += 0.2) {
      stone(box(0.075, 5.85, 0.16, x, 3, -9.67, '#b58b48'), 0.2, 0.8);
      glow(0.018, 5.7, 0.04, x + 0.07, 3, -9.73, '#e8b967');
    }
    // Curved stone inlays guide visitors into the light and dark wings.
    for (const side of [-1, 1]) {
      const edge = new THREE.CubicBezierCurve3(
        new THREE.Vector3(side * 7, 0, 13.9),
        new THREE.Vector3(side * 3, 0, 6),
        new THREE.Vector3(side * 5, 0, -3),
        new THREE.Vector3(side * 10, 0, -9.7),
      );
      const points = edge.getPoints(80);
      const shape = new THREE.Shape();
      shape.moveTo(side * 21.8, 13.9);
      points.forEach((point) => shape.lineTo(point.x, point.z));
      shape.lineTo(side * 21.8, -9.7);
      shape.closePath();
      const surface = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({
        color: side < 0 ? '#d5c4a6' : '#171e27', roughness: 0.22, metalness: 0.15, side: THREE.DoubleSide,
      }));
      surface.rotation.x = Math.PI / 2;
      surface.position.y = -0.018;
      scene.add(surface);
      const trim = new THREE.Mesh(new THREE.TubeGeometry(edge, 80, 0.035, 6, false), new THREE.MeshStandardMaterial({color:'#c79f5c',metalness:0.85,roughness:0.22}));
      trim.position.y = 0.005;
      scene.add(trim);
    }
    // Subtle stone slab joints across the neutral central path.
    for (let z = -9; z < 14; z += 3)
      box(43.5, 0.002, 0.012, 0, -0.014, z, '#777064');
    for (const x of [-12, 12]) {
      const warm = x < 0;
      const signX = warm ? -5 : 5;
      const lightColor = warm ? '#ffe0a6' : '#c5ddff';
      const sign = document.createElement('canvas');
      sign.width = 1536 * foyerTextScale;
      sign.height = 480 * foyerTextScale;
      const ctx = sign.getContext('2d')!;
      ctx.setTransform(foyerTextScale, 0, 0, foyerTextScale, 0, 0);
      ctx.fillStyle = warm ? '#e4d3b4' : '#182330';
      ctx.fillRect(0, 0, 1536, 480);
      ctx.textAlign = 'center';
      ctx.fillStyle = warm ? '#463423' : '#f2ede5';
      ctx.font = '150px Georgia';
      ctx.fillText(warm ? 'Helvetia' : 'Oneiric', 768, 240);
      ctx.font = '48px Arial';
      ctx.fillText(warm ? 'Schweizer Kunst · Heller Flügel' : 'Surreale Kunst · Dunkler Flügel', 768, 350);
      const texture = prepareCanvasText(new THREE.CanvasTexture(sign));
      const label = new THREE.Mesh(new THREE.PlaneGeometry(6.7, 2.1), new THREE.MeshBasicMaterial({map:texture, toneMapped:false}));
      label.position.set(signX, 3.45, -9.57);
      scene.add(label);
      stone(box(6.8, 2.2, 0.14, signX, 3.45, -9.67, warm ? '#a27d44' : '#607c9c'), 0.2, 0.65);
      glow(6.7, 0.03, 0.06, signX, 2.36, -9.59, lightColor);
      // Illuminated direction chevrons beside the wall plaques.
      for (const direction of [-1, 1]) {
        const arm = glow(0.065, 0.5, 0.07, warm ? -9 : 9, 3.35 + direction * 0.17, -9.56, lightColor);
        arm.rotation.z = (warm ? -1 : 1) * direction * Math.PI / 4;
      }
      for (const side of [-1, 1]) {
        stone(box(0.25, 5.9, 0.35, x + side * 2, 3, -9.75, warm ? '#ba9c6c' : '#455466'), 0.2, 0.65);
        glow(0.075, 5.85, 0.08, x + side * 1.86, 2.96, -9.52, lightColor);
      }
      box(3.7, 0.7, 0.3, x, 5.55, -9.8, warm ? '#d2c1a2' : '#7b8b9e');
      glow(3.8, 0.045, 0.08, x, 5.94, -9.5, lightColor);
      const lamp = new THREE.PointLight(lightColor, 65, 17, 2);
      lamp.position.set(x, 4.5, -7);
      scene.add(lamp);
      const plaqueLight = new THREE.PointLight(lightColor, 14, 7, 2);
      plaqueLight.position.set(signX, 3, -8.5);
      scene.add(plaqueLight);
      // Floor wayfinding is part of the architecture, not a screen overlay.
      const floorCanvas = document.createElement('canvas');
      floorCanvas.width = 1024 * foyerTextScale; floorCanvas.height = 512 * foyerTextScale;
      const floorCtx = floorCanvas.getContext('2d')!;
      floorCtx.setTransform(foyerTextScale, 0, 0, foyerTextScale, 0, 0);
      floorCtx.textAlign = 'center'; floorCtx.fillStyle = warm ? '#775127' : '#e2c491';
      floorCtx.font = '180px Arial'; floorCtx.fillText('↑', 512, 210);
      floorCtx.font = '64px Georgia'; floorCtx.fillText(warm ? 'H E L V E T I A' : 'O N E I R I C', 512, 360);
      floorCtx.fillRect(220, 397, 584, 3);
      const floorTexture = prepareCanvasText(new THREE.CanvasTexture(floorCanvas));
      const floorLabel = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 2.75), new THREE.MeshBasicMaterial({map:floorTexture,transparent:true,depthWrite:false,toneMapped:false}));
      floorLabel.rotation.x = -Math.PI / 2; floorLabel.position.set(x, 0.025, 3);
      scene.add(floorLabel);
    }
    // Low display plinth and a faceted bronze mineral at the heart of the foyer.
    stone(box(6.2, 1, 1.6, 0, 0.55, -8.55, '#171b20', true), 0.19, 0.3);
    glow(5.9, 0.05, 1.4, 0, 0.08, -8.55, '#ffdaa1');
    const mineral = new THREE.Mesh(new THREE.DodecahedronGeometry(0.8, 0), new THREE.MeshStandardMaterial({color:'#6a512d',metalness:0.78,roughness:0.3,flatShading:true}));
    mineral.position.set(0, 1.66, -8.55); mineral.rotation.set(0.3, 0.5, 0.2); mineral.scale.set(1.2, 0.8, 0.85); scene.add(mineral);
    const centerpieceLight = new THREE.PointLight('#ffd78f', 35, 9, 2); centerpieceLight.position.set(0, 3.5, -7.5); scene.add(centerpieceLight);
    for (const x of [-17, 17]) {
      box(0.06, 0.08, 23, x, 5.84, 2, '#171a1d');
      for (const z of [-6, 0, 6, 12]) {
        glow(0.15, 0.04, 0.35, x, 5.78, z, '#ffe5b7');
      }
    }
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const material = object.material as THREE.MeshBasicMaterial;
        // Preserve the in-room category plaques, positioned in each gallery.
        const keepLabel = material.map instanceof THREE.CanvasTexture && object.position.z < -20;
        if (!keepLabel) object.visible = false;
      } else if (object instanceof THREE.Light) object.visible = false;
    });
    // A physical rear corridor joins both wings through their final doorways.
    const passageMaterial = new THREE.MeshStandardMaterial({color:'#b7afa0',roughness:.36});
    const passageFloor = passageMaterial.clone();
    passageFloor.userData.foyerFloor = true;
    function rearPart(w:number,h:number,d:number,x:number,y:number,z:number,material:THREE.Material,collide=false) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
      mesh.position.set(x,y,z); scene.add(mesh);
      if(collide) { walls.push(new THREE.Box3().setFromObject(mesh)); blockers.push(mesh); }
      return mesh;
    }
    rearPart(40,.18,7,0,-.09,-213.5,passageFloor);
    rearPart(40,.2,7,0,5,-213.5,passageMaterial);
    rearPart(40,5,.3,0,2.5,-217,passageMaterial,true);
    for(const x of [-20,20]) rearPart(.3,5,7,x,2.5,-213.5,passageMaterial,true);
    // Only bridge the 8m gap between wings. Their existing end walls already
    // cover x=-9.8..-4 and x=4..9.8; overlapping those causes z-fighting.
    rearPart(8,5,.3,0,2.5,-210,passageMaterial,true);
    const stripMaterial = new THREE.MeshBasicMaterial({color:'#ffe4b4'});
    rearPart(39.5,.06,.06,0,4.6,-216.8,stripMaterial);
    for (const x of [-12, 12]) {
      const canvas = document.createElement('canvas');
      canvas.width = 1024 * foyerTextScale; canvas.height = 256 * foyerTextScale;
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(foyerTextScale, 0, 0, foyerTextScale, 0, 0);
      ctx.fillStyle = '#25312f'; ctx.fillRect(0,0,1024,256);
      ctx.fillStyle = '#f3e5c9'; ctx.textAlign = 'center';
      ctx.font = '64px Georgia';
      ctx.fillText(x < 0 ? 'Oneiric →' : '← Helvetia',512,112);
      ctx.font = '32px Arial'; ctx.fillText('Übergang',512,183);
      const material = new THREE.MeshBasicMaterial({map:prepareCanvasText(new THREE.CanvasTexture(canvas)),
        polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4,.85),material);
      // Front face of the rear wall is -216.85: keep the sign 8cm in front.
      sign.position.set(x,2.6,-216.77); scene.add(sign);
    }
    for(const x of [-12,0,12]) {
      const lamp=new THREE.PointLight('#ffe4bf',12,12,2);
      lamp.position.set(x,3.8,-213.5);scene.add(lamp);
    }
    let disposed = false;
    floating.length = 0;
    const sculptureLoader = new GLTFLoader();
    sculptureLoader.setMeshoptDecoder(MeshoptDecoder);
    const sculptureLoads = new Map<number, Promise<void>>();
    const sculptureBounds: THREE.Box3[] = [];
    const pedestalCenters: THREE.Vector2[] = [];
    const rotatingSculptures: THREE.Object3D[] = [];
    const registerRotatingSculpture = (model: THREE.Object3D, room: number) => {
      model.userData.galleryRoom = room;
      model.userData.rotationBaseY = model.rotation.y;
      model.userData.rotationSpeed = (0.075 + (room % 3) * 0.006) * 2.5;
      model.userData.rotationPhase = (room % 5) * 0.32;
      rotatingSculptures.push(model);
    };
    const sculptureModelUrl = (room: number) => {
      switch (galleryOrder[room]) {
        case 7: return '/models/alpine-house.glb?v=1';
        case 5: return '/models/fondue-caquelon.glb?v=3';
        case 0: return '/models/glacial-dreams.glb?v=2';
        case 19: return '/models/dream-wheel.glb?v=1';
        case 18: return '/models/ornate-key.glb?v=1';
        case 15: return '/models/soft-time-clock.glb?v=2';
        default: return null;
      }
    };
    for (let room=0;room<20;room++) {
      if(sculptureModelUrl(room)){
        // Detailed GLBs are loaded when their room becomes relevant. Keeping
        // the plinth visible lets the initial gallery become usable sooner.
        continue;
      }
      const sculpture = swissSculpture(galleryOrder[room]);
      registerRotatingSculpture(sculpture,room);
      sculpture.position.set(room<10?-12:12,1.15,-21-(room%10)*20);
      scene.add(sculpture);
      sculpture.updateMatrixWorld(true);
      sculpture.traverse(part => {
        if(part instanceof THREE.Mesh) sculptureBounds.push(new THREE.Box3().setFromObject(part));
      });
    }
    for (let room=0;room<20;room++) {
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(.8,.85,1.15,32),new THREE.MeshStandardMaterial({color:room<10?'#c6bda9':'#25282c',roughness:.35,metalness:.2}));
      plinth.position.set(room<10?-12:12,.575,-21-(room%10)*20);
      pedestalCenters.push(new THREE.Vector2(plinth.position.x,plinth.position.z));
      plinth.userData.galleryRoom=room;
      plinth.castShadow=true;plinth.receiveShadow=true;scene.add(plinth);
    }
    let loadedAssets = 1; // The collection manifest has finished loading.
    const totalAssets = 4; // Manifest plus the three architecture models needed for the foyer.
    const assetLoaded = () => {
      loadedAssets++;
      if (!disposed) setLoadProgress(Math.min(99, Math.floor(loadedAssets / totalAssets * 100)));
    };
    setLoadProgress(Math.floor(loadedAssets / totalAssets * 100));
    const museumRenderer = createMuseumRenderer(renderer, scene, camera, assetLoaded, coarsePointer);
    museumRenderer.resize(host.clientWidth, host.clientHeight);
    const updateFoyerPixelRatio = (currentRoom: number) => {
      const next = coarsePointer && currentRoom < 0 ? foyerPixelRatio : galleryPixelRatio;
      if (Math.abs(renderer.getPixelRatio() - next) < 0.01) return;
      renderer.setPixelRatio(next);
      museumRenderer.resize(host.clientWidth, host.clientHeight);
    };
    const loadSculpture = (room: number) => {
      const url = sculptureModelUrl(room);
      if (!url) return Promise.resolve();
      const existing = sculptureLoads.get(room);
      if (existing) return existing;
      const load = sculptureLoader.loadAsync(assetUrl(url)).then((gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        registerRotatingSculpture(model,room);
        model.position.set(room < 10 ? -12 : 12, 1.15, -21 - (room % 10) * 20);
        scene.add(model);
        model.updateMatrixWorld(true);
        model.traverse((part) => {
          if (part instanceof THREE.Mesh) {
            part.castShadow = true;
            part.receiveShadow = true;
            sculptureBounds.push(new THREE.Box3().setFromObject(part));
          }
        });
        museumRenderer.update(museumRoom(camera.position.x, camera.position.z));
      }).catch((error) => {
        sculptureLoads.delete(room);
        throw error;
      });
      sculptureLoads.set(room, load);
      return load;
    };
    const roomTextureJobs = new Map<number, (() => Promise<void>)[]>();
    const roomTextureLoads = new Map<number, Promise<void>>();
    const queue: {room:number; run:()=>Promise<void>; resolve:()=>void; reject:(e:unknown)=>void}[] = [];
    let running = 0;
    // Do not start the first mobile decode burst in the same frame as the
    // visitor begins walking.  The first idle frame will resume the queue.
    let textureLoadingPaused = coarsePointer;
    const pendingSculptures = new Set<number>();
    const textureConcurrency = coarsePointer ? 2 : 4;
    let priorityRooms = [0];
    let activeTextureRoom: number | null = null;
    let lookaheadTextureRoom: number | null = null;
    let farLookaheadTextureRoom: number | null = null;
    let prefetchTurn = 0;
    const pump = () => {
      if(disposed)return;
      queue.sort((a,b)=>{const rank=(r:number)=>{const i=priorityRooms.indexOf(r);return i<0?100+r:i;};return rank(a.room)-rank(b.room);});
      const movingMobile = coarsePointer && textureLoadingPaused;
      const concurrency = movingMobile ? 1 : textureConcurrency;
      while(running<concurrency && queue.length){
        let taskIndex = 0;
        if (movingMobile) {
          const candidateRooms = [activeTextureRoom, lookaheadTextureRoom, farLookaheadTextureRoom]
            .filter((room): room is number => room !== null)
            .filter((room, index, rooms) => rooms.indexOf(room) === index)
            .filter(room => queue.some(task => task.room === room));
          if (candidateRooms.length) {
            const preferredRoom = candidateRooms[prefetchTurn % candidateRooms.length];
            prefetchTurn = (prefetchTurn + 1) % candidateRooms.length;
            taskIndex = queue.findIndex(task => task.room === preferredRoom);
          } else taskIndex = -1;
        }
        if (taskIndex < 0) break;
        const task=queue.splice(taskIndex,1)[0];running++;
        task.run().then(task.resolve,task.reject).finally(()=>{running--;pump();});
      }
      if (!movingMobile && pendingSculptures.size) {
        const room = pendingSculptures.values().next().value as number;
        pendingSculptures.delete(room);
        void loadSculpture(room).catch(() => {});
      }
    };
    const schedule = (room:number,run:()=>Promise<void>) => new Promise<void>((resolve,reject)=>{queue.push({room,run,resolve,reject});pump();});
    const loader = new THREE.TextureLoader();
    art.forEach((a) => {
      const g = galleryOrder.indexOf(a.category),
        n = Number(a.id.split('-')[1]),
        left = n < 5,
        x = left ? -7.8 : 7.8,
        z = -(g % 10) * 20 - 20 + 7 - (n % 5) * 3.6;
      const wingX = g < 10 ? -12 : 12;
      offsetX = wingX;
      offsetZ = 0;
      dark = g >= 10;

      const mat = new THREE.MeshBasicMaterial({ color: '#eee9dd' });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2.02, 2.02), mat);
      p.position.set(wingX + x + (left ? 0.1 : -0.1), 2.3, z);
      p.rotation.y = left ? Math.PI / 2 : -Math.PI / 2;
      p.userData.art = a;
      p.userData.galleryRoom=g;
      scene.add(p);
      paintings.push(p);
      if (!roomTextureJobs.has(g)) roomTextureJobs.set(g, []);
      roomTextureJobs.get(g)!.push(() => new Promise<void>((resolve, reject) => loader.load(a.thumb || a.src, (t) => {
        if (disposed) { t.dispose(); resolve(); return; }
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        renderer.initTexture(t);
        mat.map = t;
        // Keep the preview texture around so the reflection pass can use the
        // light version even while the main wall uses a high-resolution map.
        p.userData.previewTexture = t;
        mat.color.set('white');
        mat.needsUpdate = true;
        if (g === 0) assetLoaded();
        resolve();
      }, undefined, reject)));
    });
    // Keep the first pass lightweight, then replace the nearest paintings with
    // their large source image on mobile. This keeps room entry responsive
    // while avoiding the soft 512px wall texture when a visitor gets close.
    const detailCache = new Map<THREE.Mesh, THREE.Texture>();
    const detailLoads = new Map<THREE.Mesh, Promise<void>>();
    let lastDetailCheck = 0;
    const detailRetry = new Map<THREE.Mesh,number>();
    // Start the mobile detail request while the visitor is still approaching
    // the wall.  The preview remains visible until the request completes, so
    // this removes the late sharpness without introducing a blank frame.
    const detailDistance = coarsePointer ? 22 : 8;
    const detailInterval = coarsePointer ? 90 : 350;
    const detailConcurrency = coarsePointer ? 2 : 1;
    const detailCacheLimit = coarsePointer ? 6 : 8;
    const updatePaintingDetail = (now:number) => {
      if(now-lastDetailCheck<detailInterval || !enteredRef.current || inspectingRef.current)return;
      lastDetailCheck=now;
      const close=paintings.filter(p=>p.visible && p.position.distanceTo(camera.position)<detailDistance)
        .sort((a,b)=>a.position.distanceToSquared(camera.position)-b.position.distanceToSquared(camera.position));
      // Only the nearest cache-sized set participates in detail loading.  If
      // every close painting is considered, the old LRU policy can evict the
      // next candidate and make nearby artwork alternate between sharp and
      // preview textures while the visitor is standing still.
      const movingMobile = coarsePointer && textureLoadingPaused;
      const focus=close.slice(0,movingMobile ? 2 : detailCacheLimit);
      for(let i=focus.length-1;i>=0;i--){
        const p=focus[i],texture=detailCache.get(p);
        if(texture){detailCache.delete(p);detailCache.set(p,texture);}
      }
      // While walking, allow one nearest painting to decode in parallel with
      // the low-resolution room queue.  Once stationary, use the normal
      // detail concurrency to sharpen the remaining nearby works.
      let slots=movingMobile ? 1 : detailConcurrency;
      for(const painting of focus){
        if(slots<=0)break;
        if(detailCache.has(painting) || detailLoads.has(painting) || !(painting.material as THREE.MeshBasicMaterial).map || now<=(detailRetry.get(painting)||0))continue;
        slots--;
        const art=painting.userData.art as Art;
        const detailUrl=coarsePointer ? art.src : assetUrl('/art/gallery-detail/'+art.id+'.webp');
        const request=new Promise<void>((resolve,reject)=>loader.load(detailUrl, texture=>{
          if(disposed){texture.dispose();resolve();return;}
          texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=renderer.capabilities.getMaxAnisotropy();
          renderer.initTexture(texture);
          const material=painting.material as THREE.MeshBasicMaterial;
          painting.userData.previewTexture=material.map;
          material.map=texture;detailCache.set(painting,texture);
          while(detailCache.size>detailCacheLimit){const oldest=detailCache.keys().next().value!;const oldTexture=detailCache.get(oldest)!;
            (oldest.material as THREE.MeshBasicMaterial).map=oldest.userData.previewTexture;
            detailCache.delete(oldest);oldTexture.dispose();
          }
          resolve();
        },undefined,reject)).catch(()=>{
          if(!disposed)detailRetry.set(painting,performance.now()+30000);
        }).finally(()=>{detailLoads.delete(painting);});
        detailLoads.set(painting,request);
      }
    };
    const loadRoomTextures = (room: number) => {
      if (!roomTextureLoads.has(room)) {
        const load = Promise.all((roomTextureJobs.get(room) || []).map(job => schedule(room, job))).then(() => {});
        roomTextureLoads.set(room, load);
        load.catch(() => { roomTextureLoads.delete(room); });
      }
      return roomTextureLoads.get(room)!;
    };
    const preloadRooms = (rooms: number[]) => {
      priorityRooms = rooms.filter(r=>r>=0);
      activeTextureRoom = priorityRooms[0] ?? null;
      prefetchTurn = 0;
      pump();
      rooms.filter(r => r >= 0).forEach(r => { void loadRoomTextures(r).catch(() => {}); });
      rooms.filter(r => r >= 0).forEach(r => {
        if (coarsePointer && textureLoadingPaused) pendingSculptures.add(r);
        else void loadSculpture(r).catch(() => {});
      });
    };
    const preloadNearby = (room: number) => {
      if (room < 0) {
        activeTextureRoom = null;
        return;
      }
      const rooms = [room, room % 10 > 0 ? room - 1 : -1, room % 10 < 9 ? room + 1 : -1, room % 10 < 8 ? room + 2 : -1];
      preloadRooms(rooms);
    };
    const preloadNextRoom = (room: number, x: number) => {
      const bay = room < 0 ? -1 : room % 10;
      if (bay >= 9) { lookaheadTextureRoom = null; farLookaheadTextureRoom = null; return; }
      const nextRoom = room < 0 ? (x > 0 ? 10 : 0) : room + 1;
      const farRoom = room < 0 ? (x > 0 ? 11 : 1) : bay < 8 ? room + 2 : null;
      if (lookaheadTextureRoom === nextRoom && farLookaheadTextureRoom === farRoom) return;
      lookaheadTextureRoom = nextRoom;
      farLookaheadTextureRoom = farRoom;
      prefetchTurn = 0;
      priorityRooms = [activeTextureRoom, lookaheadTextureRoom, farLookaheadTextureRoom]
        .filter((value): value is number => value !== null);
      [nextRoom, farRoom].filter((value): value is number => value !== null).forEach(prefetchRoom => {
        void loadRoomTextures(prefetchRoom).catch(() => {});
        if (coarsePointer && textureLoadingPaused) pendingSculptures.add(prefetchRoom);
        else void loadSculpture(prefetchRoom).catch(() => {});
      });
      pump();
    };
    museumRenderer.ready.then(() => {
      if (!disposed) {
        setLoadProgress(100); setReady(true);
      }
    }).catch(() => {
      if (!disposed) setError('Die Galerie konnte nicht vollständig geladen werden. Bitte lade die Seite erneut.');
    });
    let startX = 0,
      startY = 0;
    let yaw = 0,
      pitch = -0.09,
      keys = new Set<string>(),
      drag = false,
      lastX = 0,
      lastY = 0,
      active = false,
      auto = false,
      raf = 0,
      last = performance.now(),
      lastRoom = -2,
      frameSamples = 0,
      frameElapsed = 0,
      performanceMode = false;
    const ray = new THREE.Raycaster();
    let pendingArt: Art | null = null;
    let lastNearby: string | null = null;
    let dragged = false;
    const showArt = (a: Art) => {
      inspectingRef.current = true;
      keys.clear();
      drag = false;
      auto = false;
      setTour(false);
      setSelected(a);
      setNearby(null);
      setVisited((v) => new Set(v).add(a.id));
    };
    const choose = (x: number, y: number) => {
      if (!enteredRef.current || inspectingRef.current) return;
      const locked = document.pointerLockElement === renderer.domElement;
      camera.updateMatrixWorld();
      scene.updateMatrixWorld(true);
      ray.setFromCamera(
        inspectionPoint(locked, x, y, host.getBoundingClientRect()),
        camera,
      );
      if(museumRenderer.door.hit(ray,blockers)){museumRenderer.door.toggle();return;}
      const a = pickArtwork(ray, paintings, blockers) as Art | null;
      if (!a) return;
      keys.clear();
      auto = false;
      setTour(false);
      if (locked) {
        pendingArt = a;
        document.exitPointerLock();
      } else showArt(a);
    };
    let captureClick = false;
    let cameraPointer: number | null = null;
    const down = (e: PointerEvent) => {
      if (!enteredRef.current || inspectingRef.current || e.button !== 0)
        return;
      captureClick = false;
      camera.updateMatrixWorld();scene.updateMatrixWorld(true);ray.setFromCamera(inspectionPoint(document.pointerLockElement===renderer.domElement,e.clientX,e.clientY,host.getBoundingClientRect()),camera);
      if(museumRenderer.door.hit(ray,blockers)){captureClick=true;museumRenderer.door.toggle();return;}
      if (e.pointerType === 'mouse' && document.pointerLockElement !== renderer.domElement &&
          !document.querySelector('[data-slot="dialog-content"]')) {
        captureClick = true;
        drag = false; dragged = false;
        engine.current?.walk();
        return;
      }
      if (cameraPointer !== null) return;
      cameraPointer = e.pointerId;
      drag = true;
      dragged = false;
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
    };
    const move = (e: PointerEvent) => {
      if (!enteredRef.current || inspectingRef.current) return;
      if (document.pointerLockElement === renderer.domElement) {
        yaw -= e.movementX * 0.002;
        pitch -= e.movementY * 0.002;
      } else if (drag && cameraPointer === e.pointerId) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > 5)
          dragged = true;
        yaw -= (e.clientX - lastX) * 0.004;
        pitch -= (e.clientY - lastY) * 0.004;
        lastX = e.clientX;
        lastY = e.clientY;
      }
      pitch = Math.max(-1.1, Math.min(1.1, pitch));
    };
    const up = (e: PointerEvent) => {
      if (cameraPointer !== e.pointerId) return;
      cameraPointer = null;
      drag = false;
    };
    // Use the completed click, not pointerup: opening on pointerup can let
    // the following click dismiss the newly mounted artwork dialog.
    const click = (e: MouseEvent) => {
      if (captureClick) {
        captureClick = false;
        e.preventDefault();
        return;
      }
      if (!window.matchMedia('(pointer: coarse)').matches && e.button === 0 && enteredRef.current && !inspectingRef.current &&
          !document.querySelector('[data-slot="dialog-content"]') &&
          document.pointerLockElement !== renderer.domElement && !dragged) {
        engine.current?.walk();
        dragged = false;
        return;
      }
      if (!dragged || document.pointerLockElement === renderer.domElement)
        choose(e.clientX, e.clientY);
      dragged = false;
    };
    const sticks = {moveX:0,moveY:0,lookX:0,lookY:0};
    let jumpHeight = 0, jumpVelocity = 0;
    const kd = (e: KeyboardEvent) => {
      if (
        !enteredRef.current ||
        inspectingRef.current ||
        document.querySelector('[data-slot="dialog-content"]')
      )
        return;
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)
      )
        e.preventDefault();
      if (e.code === 'Space' && !e.repeat && jumpVelocity === 0 && jumpHeight <= wcFloorHeight(camera.position.x,camera.position.z)+.001) jumpVelocity = 5;
      keys.add(e.key.toLowerCase());
      if (e.key.toLowerCase() === 'e' && !e.repeat) {
        const b = host.getBoundingClientRect();
        choose(b.left + b.width / 2, b.top + b.height / 2);
      }
    };
    const ku = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    const lock = () => {
      active = document.pointerLockElement === renderer.domElement;
      setWalking(active);
      if (active) setMouseHint('');
      keys.clear();
      drag = false;
      if (!active && pendingArt) {
        const a = pendingArt;
        pendingArt = null;
        showArt(a);
      }
    };
    const blur = () => { keys.clear(); drag = false; dragged = false; };
    host.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    host.addEventListener('click', click);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    document.addEventListener('pointerlockchange', lock);
    window.addEventListener('blur', blur);
    const resize = () => {
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
      museumRenderer.resize(host.clientWidth, host.clientHeight);
    };
    window.addEventListener('resize', resize);
    function jump(g: number) {
      jumpHeight = 0; jumpVelocity = 0;
      const center = roomCenter(g);
      camera.position.set(center.x, PLAYER_EYE_HEIGHT, center.z);
      yaw = 0;
      pitch = -0.02;
      setRoom(g);
    }
    engine.current = {
      toggleDoor:()=>museumRenderer.door.toggle(),
      stick: (side:string,x:number,y:number) => {
        if(side==='move'){sticks.moveX=x;sticks.moveY=y;}else{sticks.lookX=x;sticks.lookY=y;}
      },
      jump,
      walk: () => {
        if (!enteredRef.current || inspectingRef.current) return;
        // Pointer lock freezes client coordinates in Chromium touch mode.
        // Joysticks require absolute finger positions, so never lock on touch devices.
        if (window.matchMedia('(pointer: coarse)').matches) return;
        try {
          if (!renderer.domElement.requestPointerLock) return;
          const request = renderer.domElement.requestPointerLock();
          if (request)
            void request.catch(() => {
              setWalking(false);
              setMouseHint(
                'Die Maussteuerung wurde blockiert. Ziehe zum Umsehen.',
              );
            });
        } catch {
          setWalking(false);
          setMouseHint(
            'Ziehe zum Umsehen.',
          );
        }
      },
      inspectArt: showArt,
      inspect: () => {
        const bounds = host.getBoundingClientRect();
        choose(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      },
      tour: (v: boolean) => {
        if (v && museumRoom(camera.position.x, camera.position.z) < 0) jump(0);
        auto = v;
      },
      startPreload: () => {
        // The first dark bay is the most common immediate destination from
        // the foyer. Start it ahead of the light wing so its paintings are
        // already visible when visitors reach the black room.
        preloadRooms(coarsePointer ? [10] : [10, 0]);
      },
      key: (k: string, v: boolean) => (v ? keys.add(k) : keys.delete(k)),
      look: (v: number) => {
        yaw += v;
      },
    };
    const tick = (now: number) => {
      const frameMs = now - last;
      const dt = Math.min(frameMs / 1000, 0.04);
      last = now;
      if (enteredRef.current && !performanceMode) {
        frameSamples++;
        frameElapsed += frameMs;
        if (frameSamples >= 45) {
          if (frameElapsed / frameSamples > 24) {
            performanceMode = true;
            museumRenderer.setPerformanceMode(true);
          }
          frameSamples = 0;
          frameElapsed = 0;
        }
      }
      const groundHeight=wcFloorHeight(camera.position.x,camera.position.z);
      if (jumpVelocity !== 0 || jumpHeight > groundHeight) {
        jumpVelocity -= 14 * dt;
        jumpHeight = Math.max(groundHeight, jumpHeight + jumpVelocity * dt);
        if (jumpHeight === groundHeight) jumpVelocity = 0;
      }
      jumpHeight = Math.max(jumpHeight, groundHeight);
      camera.position.y = PLAYER_EYE_HEIGHT + jumpHeight;
      if(enteredRef.current && !inspectingRef.current){yaw-=sticks.lookX*dt*0.9;pitch=THREE.MathUtils.clamp(pitch-sticks.lookY*dt*0.7,-1.1,1.1);}
      camera.rotation.set(pitch, yaw, 0);
      let f =
          Number(keys.has('w') || keys.has('arrowup')) -
          Number(keys.has('s') || keys.has('arrowdown')),
        s = Number(keys.has('d')) - Number(keys.has('a'));
      if (keys.has('arrowleft')) yaw += dt * 1.4;
      if (keys.has('arrowright')) yaw -= dt * 1.4;
      if(enteredRef.current && !inspectingRef.current){f-=sticks.moveY;s+=sticks.moveX;}
      const moveLength=Math.hypot(f,s);if(moveLength>1){f/=moveLength;s/=moveLength;}
      if (auto) {
        f = 1;
        yaw = 0;
        pitch = 0;
        if (camera.position.z < -207) {
          auto = false;
          setTour(false);
        }
      }
      textureLoadingPaused = coarsePointer && enteredRef.current && !inspectingRef.current &&
        (auto || Math.hypot(f, s) > 0.01);
      if (!textureLoadingPaused) pump();
      const speed = (keys.has('shift') ? 11 : 7) * dt,
        dx = (-Math.sin(yaw) * f + Math.cos(yaw) * s) * speed,
        dz = (-Math.cos(yaw) * f - Math.sin(yaw) * s) * speed;
      const valid = (x: number, z: number) => {
        if (!walkableFloor(x, z)||museumRenderer.door.blocked(x,z)) return false;
        const feet=Math.max(camera.position.y-PLAYER_EYE_HEIGHT,wcFloorHeight(x,z));
        if(feet<1.15 && pedestalCenters.some(c=>Math.hypot(x-c.x,z-c.y)<.85+.27))return false;
        if(sculptureBounds.some(b=>b.max.y>feet+.05 && b.min.y<camera.position.y+.15 &&
          Math.hypot(x-THREE.MathUtils.clamp(x,b.min.x,b.max.x),z-THREE.MathUtils.clamp(z,b.min.z,b.max.z))<.27))return false;
        return !walls.some(
          (b) =>
            x > b.min.x - 0.27 &&
            x < b.max.x + 0.27 &&
            z > b.min.z - 0.27 &&
            z < b.max.z + 0.27 &&
            b.max.y > 0.2,
        );
      };
      // Short steps prevent passing through narrow sculpture parts at low frame rates.
      const movementSteps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.1));
      for(let step=0;step<movementSteps;step++){
        if(valid(camera.position.x+dx/movementSteps,camera.position.z))camera.position.x+=dx/movementSteps;
        if(valid(camera.position.x,camera.position.z+dz/movementSteps))camera.position.z+=dz/movementSteps;
        const stepHeight=wcFloorHeight(camera.position.x,camera.position.z);
        if(jumpHeight<stepHeight){jumpHeight=stepHeight;jumpVelocity=Math.max(0,jumpVelocity);}
        camera.position.y=PLAYER_EYE_HEIGHT+jumpHeight;
      }

      if (auto) {
        const currentRoom = museumRoom(camera.position.x, camera.position.z);
        const bay = Math.max(0, currentRoom % 10);
        const wingX = currentRoom >= 10 ? 12 : -12;
        const localZ = camera.position.z + 20 + bay * 20;
        const targetX = wingX + (localZ < 5 && localZ > -6 ? 2.7 : 0);
        const step =
          Math.sign(targetX - camera.position.x) *
          Math.min(Math.abs(targetX - camera.position.x), dt * 2.6);
        if (valid(camera.position.x + step, camera.position.z))
          camera.position.x += step;
      }
      const current = museumRoom(camera.position.x, camera.position.z);
      // The WC and foyer share room -1. While moving around that area there
      // is no visible gallery whose texture queue should compete for time.
      if (coarsePointer && textureLoadingPaused && current < 0) {
        activeTextureRoom = null;
        pump();
      }
      const darkness =
        THREE.MathUtils.smoothstep(-camera.position.z, 9, 17) *
        (camera.position.x > 0 ? 1 : 0);
      const fogColor = new THREE.Color('#e9ecea').lerp(
        new THREE.Color('#151719'),
        darkness,
      );
      if(camera.position.x>23)fogColor.set('#080909');
      scene.background = fogColor;
      (scene.fog as THREE.Fog).color.copy(fogColor);
      floating.forEach((item, i) => {
        item.rotation.y = now * 0.0002 + i;
        item.rotation.x = Math.sin(now * 0.0003 + i) * 0.2;
      });
      if (current !== lastRoom) {
        lastRoom = current;
        lookaheadTextureRoom = null;
        farLookaheadTextureRoom = null;
        if (enteredRef.current) preloadNearby(current);
        updateFoyerPixelRatio(current);
        setRoom(current);
      }
      if (enteredRef.current) preloadNextRoom(current, camera.position.x);
      if (enteredRef.current && !inspectingRef.current) {
        camera.updateMatrixWorld();
        ray.setFromCamera(new THREE.Vector2(0, 0), camera);
        const lookingAtDoor=museumRenderer.door.hit(ray,blockers);
        setInteractionTitle(museumRenderer.door.title);
        setDoorHint(lookingAtDoor?museumRenderer.door.label:null);
        const target = lookingAtDoor?null:pickArtwork(ray, paintings, blockers) as Art | null;
        if ((target?.id || null) !== lastNearby) {
          lastNearby = target?.id || null;
          setNearby(target);
        }
      } else lastNearby = null;
      museumRenderer.door.update(dt,camera.position);
      museumRenderer.update(current);
      // Update room visibility before selecting detail candidates so the
      // first frame after a doorway crossing can start the nearest high-res
      // request immediately.
      updatePaintingDetail(now);
      rotatingSculptures.forEach(model=>{
        if(!model.visible) return;
        model.rotation.y=(model.userData.rotationBaseY as number)+now*.001*(model.userData.rotationSpeed as number)+(model.userData.rotationPhase as number);
      });
      museumRenderer.render();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      detailCache.forEach((texture,painting)=>painting.userData.previewTexture?.dispose());
      museumRenderer.dispose();
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      host.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      host.removeEventListener('click', click);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      document.removeEventListener('pointerlockchange', lock);
      window.removeEventListener('blur', blur);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            (m as THREE.MeshBasicMaterial).map?.dispose();
            m.dispose();
          });
        }
      });
      renderer.dispose();
      host.replaceChildren();
    };
  }, [art]);
  useEffect(() => {
    const context = (document as any).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    Promise.resolve(
      context.registerTool(
        {
          name: 'navigate_gallery',
          description:
            'Eine der zehn Galerien mit Schweizer Gemälden besuchen.',
          inputSchema: {
            type: 'object',
            properties: {
              gallery: { type: 'integer', minimum: 1, maximum: 20 },
            },
            required: ['gallery'],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: false },
          execute: async (input: any) => {
            if (
              !Number.isInteger(input.gallery) ||
              input.gallery < 1 ||
              input.gallery > 20
            )
              throw new Error(
                'Die Galerienummer muss zwischen 1 und 20 liegen.',
              );
            engine.current?.jump(input.gallery - 1);
            engine.current?.tour(false);
            setTour(false);
            return {
              gallery: input.gallery,
              title: galleries[input.gallery - 1],
            };
          },
        },
        { signal: lifecycle.signal },
      ),
    ).catch(() => {});
    return () => lifecycle.abort();
  }, []);
  const enterMuseum = () => {
    enteredRef.current = true;
    // Remove the modal and its focus trap synchronously, retaining the
    // button click's user activation for the pointer-lock request.
    flushSync(() => setEntered(true));
    engine.current?.startPreload?.();
    engine.current?.walk();
  };
  const jump = (n: number) => {
    engine.current?.jump(n);
    setTour(false);
    engine.current?.tour(false);
  };
  const orderedArt = [...art].sort(
    (a, b) =>
      galleryOrder.indexOf(a.category) - galleryOrder.indexOf(b.category) ||
      Number(a.id.split('-')[1]) - Number(b.id.split('-')[1]),
  );
  const selectedIndex = selected
    ? orderedArt.findIndex((a) => a.id === selected.id)
    : -1;
  const changeArtwork = (direction: number) => {
    if (selectedIndex < 0 || !orderedArt.length) return;
    const next = adjacentArtwork(orderedArt, selected!.id, direction);
    if (!next) return;
    setSelected(next);
    setVisited((v) => new Set(v).add(next.id));
  };
  return (
    <main
      className={room >= 10 ? 'dark-wing' : room < 0 ? 'foyer' : 'swiss-wing'}
    >
      <div className="museum">
        <div className="viewport" ref={mount} />
        {error && <div className="error">{error}</div>}
        {entered && (
          <div className="crosshair" aria-hidden="true">
            +
          </div>
        )}
        {doorHint && !selected && entered && (<button className="inspect-prompt" onClick={()=>engine.current?.toggleDoor()}><strong>{interactionTitle}</strong><span>{doorHint} · Klicken oder E</span></button>)}
        {promptArt && !doorHint && !selected && entered && (
          <button
            className={`inspect-prompt${promptFading ? " is-fading" : ""}`}
            onClick={() => engine.current?.inspectArt(promptArt)}
          >
            <strong>{promptArt.title}</strong>
            <span>Zum Betrachten klicken</span>
          </button>
        )}
        {entered && !selected && <div className="analog-controls">
          <AnalogStick label="Laufen" onChange={(x,y)=>engine.current?.stick('move',x,y)}/>
          <AnalogStick label="Umsehen" onChange={(x,y)=>engine.current?.stick('look',x,y)}/>
        </div>}
      </div>
      {!entered && (
        <Dialog open onOpenChange={() => {}}>
          <DialogContent className="welcome-modal" showCloseButton={false}>
            <DialogTitle>Trapanotto Art Gallery</DialogTitle>
            <DialogDescription className="sr-only">Begehbare Kunstgalerie</DialogDescription>
            <div className="welcome-controls">
              <p>
                <strong>Gehen</strong>Pfeiltasten oder WASD
              </p>
            </div>
            {error && <p role="alert">{error}</p>}
            <button
              className="walk-button"
              disabled={!ready}
              onClick={enterMuseum}
            >
              {ready ? 'Museum betreten' : `Laden… ${loadProgress} %`}
              <ArrowUpRight size={20} />
            </button>
          </DialogContent>
        </Dialog>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) {
            inspectingRef.current = false;
            setSelected(null);
            setNearby(null);
          }
        }}
      >
        {selected && (
          <DialogContent
            className="art-overlay"
            fullScreen
            showCloseButton={false}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                event.stopPropagation();
                changeArtwork(event.key === 'ArrowLeft' ? -1 : 1);
              }
            }}
          >
            <button className="close-art" aria-label="Bild schliessen" onClick={() => {
              inspectingRef.current = false;
              flushSync(() => { setSelected(null); setNearby(null); });
              if (!window.matchMedia('(pointer: coarse)').matches) engine.current?.walk();
            }}>
              &times;
            </button>
            <div className="art-stage">
              <img
                key={selected.id}
                src={selected.src}
                alt={selected.title}
                loading="eager"
                decoding="async"
                fetchPriority="high"
              />
            </div>
            <button
              className="art-previous"
              aria-label="Vorheriges Bild"
              onClick={() => changeArtwork(-1)}
            >
              <ArrowLeft size={26} />
            </button>
            <button
              className="art-next"
              aria-label="Nächstes Bild"
              onClick={() => changeArtwork(1)}
            >
              <ArrowRight size={26} />
            </button>
            <div className="art-caption" aria-live="polite">
              <span>
                {categoryNames[selected.category]} · Bild {selectedIndex + 1}{' '}
                von {orderedArt.length}
              </span>
              <DialogTitle>{selected.title}</DialogTitle>
              <DialogDescription>
                {selected.description && <span className="art-description">{selected.description}<br/></span>}Sammlung{' '}
                {selected.category < 10 ? 'Helvetia' : 'Oneiric'}, 2026
              </DialogDescription>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </main>
  );
}
