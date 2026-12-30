import type { DetailWork } from './detail-work.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sortedBySize } from './small-things.ts';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CATEGORIES, FURNITURE, PARTITION_WALLS, type FurnitureSpec } from './architecture-spec.ts';
import { assetUrl } from '../assets.ts';
import type { MaterialLibrary } from './materials.ts';

/**
 * Everything that tells of people using the house: seating with cushions out of true, rugs,
 * reading tables, coats, bags, cups, a hang in progress. Each room is drawn in about ten calls,
 * because colour is carried by the vertices and all pieces share a few materials.
 */
type Surface = 'cloth' | 'matte' | 'gloss' | 'wood' | 'brass' | 'dark' | 'shade' | 'shadow' | 'glow' | 'wear' | 'wear-dark' | 'grime' | 'wallgrime' | 'grille' | 'tapestry' | `rug${number}` | 'print' | 'guide' | 'lift' | 'copy';
type Wing = FurnitureSpec['wing'];

const TONES = {
  sand: { seat: '#b7a68c', pillow: ['#8a4f35', '#d9cdb8'], frame: '#5b4431' },
  moss: { seat: '#6d7059', pillow: ['#c9b58c', '#4a4f3f'], frame: '#5b4431' },
  rust: { seat: '#93583c', pillow: ['#d8c7a8', '#3f4a52'], frame: '#4a3626' },
  petrol: { seat: '#34444a', pillow: ['#b98848', '#7c8a8c'], frame: '#1d1b1a' },
  plum: { seat: '#4f3f46', pillow: ['#b98a6a', '#2d3440'], frame: '#1d1b1a' },
} as const;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Normal map of a plain weave: warp and weft take turns on top. */
function weaveNormal() {
  const n = 128, threads = 16;
  return canvasTexture(n, n, (ctx) => {
    const img = ctx.createImageData(n, n);
    const p = n / threads;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const over = (Math.floor(x / p) + Math.floor(y / p)) % 2 === 0;
      const u = ((x % p) + 0.5) / p - 0.5, v = ((y % p) + 0.5) / p - 0.5;
      const nx = (over ? u * 0.5 : u * 1.5), ny = (over ? v * 1.5 : v * 0.5);
      const i = (y * n + x) * 4;
      img.data[i] = 128 + nx * 120;
      img.data[i + 1] = 128 - ny * 120;
      img.data[i + 2] = 215;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, false);
}

const RUGS: Array<{ ground: string; lines: string[] }> = [
  { ground: '#b9ab94', lines: ['#8b7a63', '#d8ccb6', '#7a4d38'] },
  { ground: '#7f4a36', lines: ['#c9a987', '#4f3027', '#2f3a40'] },
  { ground: '#27343d', lines: ['#a87f4a', '#475761', '#141a20'] },
  { ground: '#4a3440', lines: ['#b28a6a', '#2a2029', '#74606a'] },
  { ground: '#8d8f86', lines: ['#6b6d66', '#a5a69c', '#b9b7a8'] }, // plain, long in use
  { ground: '#3a4a50', lines: ['#c4a779', '#8a4b35', '#23303a'] }, // flat-woven stripes
];

/** A hand-knotted rug: borders, a quiet field of lozenges, uneven dye lots and a worn middle. */
function rugTexture(index: number) {
  const { ground, lines } = RUGS[index];
  const w = 768, h = 512;
  const rand = seeded(70 + index);
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, w, h);
    if (index === 5) {
      for (let x = 40, i = 0; x < w - 40; i++) {
        const band = [10, 34, 10, 6, 52, 6][i % 6];
        ctx.fillStyle = [lines[0], lines[1], lines[0], lines[2], ground, lines[2]][i % 6];
        ctx.fillRect(x, 0, Math.min(band, w - 40 - x), h);
        x += band;
      }
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = lines[1];
    if (index < 4) for (let y = 74; y < h - 60; y += 46) for (let x = 78; x < w - 60; x += 68) {
      const o = ((y - 74) / 46) % 2 ? 34 : 0;
      if (x + o > w - 72) continue;
      ctx.beginPath();
      ctx.moveTo(x + o, y - 15); ctx.lineTo(x + o + 20, y); ctx.lineTo(x + o, y + 15); ctx.lineTo(x + o - 20, y); ctx.closePath();
      ctx.stroke();
    }
    (index === 5 ? [] : index === 4 ? [[10, 14, 0]] as const : [[14, 9, 0], [32, 4, 1], [46, 7, 2]] as const).forEach(([inset, width, k]) => {
      ctx.lineWidth = width;
      ctx.strokeStyle = lines[k];
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    });
    for (let y = 0; y < h; y += 2) {
      ctx.fillStyle = rand() < 0.5 ? `rgba(0,0,0,${rand() * 0.13})` : `rgba(255,246,228,${rand() * 0.09})`;
      ctx.fillRect(0, y, w, 2);
    }
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(255,244,226,0.13)';
      ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 4, 1.5);
    }
    const worn = ctx.createRadialGradient(w * 0.46, h * 0.55, 20, w * 0.46, h * 0.55, h * 0.7);
    worn.addColorStop(0, 'rgba(236,226,206,0.14)');
    worn.addColorStop(1, 'rgba(236,226,206,0)');
    ctx.fillStyle = worn;
    ctx.fillRect(0, 0, w, h);
  });
}

/** Woven hangings side by side: ridges under a moon, terraces under a sun, arches, tall leaves. */
function tapestryTexture() {
  const rand = seeded(33);
  return canvasTexture(2048, 1024, (ctx) => {
    ctx.save();
    ctx.scale(2 / 3, 1);
    const designs = [
      { sky: ['#c9b999', '#b59f7c'], disc: '#e6dcc4', ink: ['#8f8a78', '#6a7370', '#48575a', '#2f3d42', '#7d4a35'] },
      { sky: ['#a9694a', '#c08a5c'], disc: '#e2c48e', ink: ['#8a4f3a', '#6d3f36', '#4c343a', '#2d3038', '#a98a5a'] },
    ];
    designs.forEach(({ sky, disc, ink }, k) => {
      const x0 = k * 768;
      ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, 768, 1024); ctx.clip();
      const g = ctx.createLinearGradient(0, 0, 0, 1024); g.addColorStop(0, sky[0]); g.addColorStop(1, sky[1]);
      ctx.fillStyle = g; ctx.fillRect(x0, 0, 768, 1024);
      ctx.fillStyle = disc; ctx.beginPath(); ctx.arc(x0 + (k ? 250 : 510), 250, 104, 0, 7); ctx.fill();
      ink.forEach((c, i) => {
        ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x0, 1024);
        for (let x = 0; x <= 768; x += 12) ctx.lineTo(x0 + x, Math.round((400 + i * 125 - (110 - i * 14) * Math.sin(x * 0.0062 + i * 1.9 + k) - 34 * Math.sin(x * 0.019 + i * 2.7)) / 6) * 6);
        ctx.lineTo(x0 + 768, 1024); ctx.fill();
      });
      ctx.strokeStyle = ink[3]; ctx.lineWidth = 26; ctx.strokeRect(x0 + 13, 13, 742, 998);
      ctx.strokeStyle = disc; ctx.lineWidth = 4; ctx.strokeRect(x0 + 34, 34, 700, 956);
      ctx.restore();
    });
    // Arches: half circles in rows, each row a little out of step
    const row = ['#b5533a', '#d9c39a', '#2f4a52', '#c98f4e', '#6d7f73'];
    ctx.save(); ctx.beginPath(); ctx.rect(1536, 0, 768, 1024); ctx.clip();
    ctx.fillStyle = '#e0d3b8'; ctx.fillRect(1536, 0, 768, 1024);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
      const cx = 1536 + 96 + x * 192, cy = 128 + y * 128;
      for (const [k, r] of [[0, 92], [1, 60], [2, 28]]) { ctx.fillStyle = k === 1 ? '#e0d3b8' : row[(x * 2 + y + k + (y % 3)) % 5]; ctx.beginPath(); if ((x + y) % 3) ctx.arc(cx, cy, r, Math.PI, 0); else ctx.arc(cx, cy - 128, r, 0, Math.PI); ctx.fill(); }
    }
    ctx.restore();
    // Leaves: three tall stems on a dark ground
    ctx.save(); ctx.beginPath(); ctx.rect(2304, 0, 768, 1024); ctx.clip();
    ctx.fillStyle = '#2d3b36'; ctx.fillRect(2304, 0, 768, 1024);
    for (const [sx, top, tone] of [[2480, 210, '#a9b08a'], [2690, 90, '#d4c193'], [2895, 290, '#7f9478']] as Array<[number, number, string]>) {
      ctx.strokeStyle = ctx.fillStyle = tone; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(sx, 1024); ctx.lineTo(sx, top); ctx.stroke();
      for (let y = top, i = 0; y < 960; y += 62, i++) for (const s of [-1, 1]) {
        const len = 34 + 62 * Math.sin(Math.min(1, (i + 1) / 7) * 1.5);
        ctx.save(); ctx.translate(sx, y + (s > 0 ? 24 : 0)); ctx.rotate(s * 0.95); ctx.beginPath(); ctx.ellipse(0, -len, 19, len, 0, 0, 7); ctx.fill(); ctx.restore();
      }
    }
    ctx.strokeStyle = '#d4c193'; ctx.lineWidth = 6; ctx.strokeRect(2334, 30, 708, 964);
    ctx.restore();
    ctx.restore();
    // Weft: every thread takes the dye a little differently
    for (let y = 0; y < 1024; y += 3) for (let x = 0; x < 2048; x += 48) {
      ctx.fillStyle = rand() < 0.5 ? `rgba(0,0,0,${rand() * 0.15})` : `rgba(255,244,220,${rand() * 0.11})`;
      ctx.fillRect(x + rand() * 30, y, 30 + rand() * 60, 3);
    }
  });
}

/** One sheet for everything printed or drawn: open book, newspaper, sketch, crate stencil, exit sign, form. */
const PRINT = {
  book: [0, 0, 512, 340], news: [512, 0, 400, 512], sketch: [0, 340, 400, 500],
  crate: [400, 512, 512, 300], exit: [0, 860, 400, 160], sketch2: [512, 812, 200, 212], label: [720, 820, 280, 180],
} as const;
function printTexture() {
  const rand = seeded(5);
  return canvasTexture(1024, 1024, (ctx) => {
    ctx.fillStyle = '#efe9dc';
    ctx.fillRect(0, 0, 1024, 1024);
    const lines = (x: number, y: number, w: number, n: number, step: number, ink = 'rgba(40,36,30,0.62)') => {
      ctx.fillStyle = ink;
      for (let i = 0; i < n; i++) ctx.fillRect(x, y + i * step, w * (i % 7 === 6 ? 0.55 : 0.93 + rand() * 0.07), step * 0.34);
    };
    const mountains = (x: number, y: number, w: number, h: number, sky: string, rock: string) => {
      ctx.fillStyle = sky;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = rock;
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      for (let i = 0; i <= 8; i++) ctx.lineTo(x + (w * i) / 8, y + h * (0.25 + rand() * 0.5));
      ctx.lineTo(x + w, y + h);
      ctx.fill();
    };
    lines(28, 40, 200, 24, 11);
    mountains(284, 36, 200, 150, '#8fa9b3', '#4b5a5c');
    lines(284, 206, 200, 9, 11);
    const fold = ctx.createLinearGradient(226, 0, 286, 0);
    fold.addColorStop(0, 'rgba(60,48,30,0)'); fold.addColorStop(0.5, 'rgba(60,48,30,0.45)'); fold.addColorStop(1, 'rgba(60,48,30,0)');
    ctx.fillStyle = fold; ctx.fillRect(226, 0, 60, 340);
    ctx.fillStyle = '#e2dccd'; ctx.fillRect(512, 0, 400, 512);
    ctx.fillStyle = '#1f1d1a'; ctx.font = '700 38px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText('Seeblatt', 712, 48); ctx.fillRect(532, 60, 360, 3);
    for (let c = 0; c < 3; c++) lines(532 + c * 122, 76, 112, c === 1 ? 14 : 38, 11);
    mountains(654, 236, 112, 100, '#b9b5aa', '#5f5c55'); lines(654, 346, 112, 13, 11);
    // Charcoal studies on the easels
    const sketch = (x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = '#ece4d3'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(38,34,30,0.55)';
      const cx = x + w * 0.5, cy = y + h * 0.46;
      if (h > 300) {
        // The view from the terrace: ridge, wood, water, shaded with the side of the stick
        const ridge = (base: number, height: number, seed: number) => (u: number) => y + h * (base - height * Math.abs(Math.sin(u * 3.3 + seed)) * (0.6 + 0.4 * Math.sin(u * 9 + seed * 2)) - height * 0.12 * Math.sin(u * 23));
        for (const [base, height, seed, ink] of [[0.5, 0.3, 0.4, 0.34], [0.58, 0.13, 2.1, 0.55]]) {
          const f = ridge(base, height, seed);
          ctx.strokeStyle = `rgba(38,34,30,${ink + 0.3})`; ctx.lineWidth = 2.4; ctx.beginPath();
          for (let k = 0; k <= 60; k++) { const u = k / 60; ctx.lineTo(x + 26 + u * (w - 52), f(u) + (rand() - 0.5) * 2); }
          ctx.stroke();
          ctx.lineWidth = 1.5; ctx.strokeStyle = `rgba(38,34,30,${ink * 0.6})`;
          for (let k = 0; k < 170; k++) { const u = rand(), top = f(u), px = x + 26 + u * (w - 52), len = 12 + rand() * h * 0.13; ctx.beginPath(); ctx.moveTo(px, top + 2); ctx.lineTo(px - len * 0.35, Math.min(top + len, y + h * 0.61)); ctx.stroke(); }
        }
        ctx.strokeStyle = 'rgba(38,34,30,0.4)';
        for (let k = 0; k < 60; k++) { const py = y + h * (0.62 + rand() * 0.24), px = x + 30 + rand() * (w - 130); ctx.lineWidth = 0.8 + rand() * 1.8; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + 20 + rand() * 60, py + (rand() - 0.5) * 2); ctx.stroke(); }
        return;
      }
      for (let i = 0; i < 46; i++) {
        ctx.lineWidth = 0.7 + rand() * 1.8;
        ctx.beginPath();
        ctx.ellipse(cx + (rand() - 0.5) * 9, cy + (rand() - 0.5) * 9, w * (0.16 + (i % 4) * 0.035), h * (0.2 + (i % 5) * 0.02), rand() * 0.4, rand() * 6, rand() * 6 + 1.6);
        ctx.stroke();
      }
      for (let i = 0; i < 60; i++) {
        const hx = cx + w * 0.04 + rand() * w * 0.2, hy = cy - h * 0.18 + rand() * h * 0.4;
        ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + 15, hy + 20); ctx.stroke();
      }
    };
    sketch(0, 340, 400, 500);
    sketch(512, 812, 200, 212);
    ctx.fillStyle = '#b8925e'; ctx.fillRect(400, 512, 512, 300);
    for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(${rand() < 0.5 ? '70,44,20' : '230,196,140'},0.1)`; ctx.fillRect(400 + rand() * 300, 512 + rand() * 300, 60 + rand() * 200, 1); }
    ctx.fillStyle = 'rgba(34,26,18,0.82)'; ctx.font = '700 34px Arial, sans-serif';
    ctx.fillText('KUNSTHALLE TRAPANOTTO', 656, 590); ctx.font = '700 28px Arial, sans-serif'; ctx.fillText('ZERBRECHLICH · FRAGILE', 656, 640);
    for (const ax of [560, 752]) { ctx.beginPath(); ctx.moveTo(ax, 676); ctx.lineTo(ax + 26, 712); ctx.lineTo(ax + 9, 712); ctx.lineTo(ax + 9, 768); ctx.lineTo(ax - 9, 768); ctx.lineTo(ax - 9, 712); ctx.lineTo(ax - 26, 712); ctx.fill(); }
    ctx.fillStyle = '#0c7a45'; ctx.fillRect(0, 860, 400, 160);
    ctx.fillStyle = '#f1fff6'; ctx.fillRect(250, 884, 74, 112); ctx.fillStyle = '#0c7a45'; ctx.fillRect(258, 892, 58, 104);
    ctx.strokeStyle = ctx.fillStyle = '#f1fff6'; ctx.lineWidth = 13; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.arc(212, 896, 11, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(204, 916); ctx.lineTo(192, 952); ctx.lineTo(218, 966); ctx.lineTo(214, 994); ctx.moveTo(192, 952); ctx.lineTo(172, 974); ctx.lineTo(150, 972); ctx.moveTo(204, 922); ctx.lineTo(236, 934); ctx.moveTo(200, 920); ctx.lineTo(172, 930); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(112, 940); ctx.lineTo(48, 940); ctx.moveTo(74, 912); ctx.lineTo(46, 940); ctx.lineTo(74, 968); ctx.stroke();
    lines(740, 850, 230, 9, 14);
  });
}

/** A copy in progress: charcoal outlines on a toned ground, colour as far as the painter came. */
async function paintCopy(img: CanvasImageSource, size: number, stage: number, work: DetailWork) {
  if (!await work.next()) return;
  // Paint each copy on its own canvas. A yield must not leak clipping or brush
  // state into another easel, or upload a partly painted atlas.
  const small = document.createElement('canvas'); small.width = small.height = size;
  const ctx = small.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, size, size);
  const src = ctx.getImageData(0, 0, size, size).data, out = ctx.createImageData(size, size), o = out.data;
  const rand = seeded(91 + stage * 7), light = new Float32Array(size * size);
  if (!await work.chunks(light.length, 4096, (start, end) => {
    for (let i = start; i < end; i++) light[i] = (src[i * 4] * 0.3 + src[i * 4 + 1] * 0.59 + src[i * 4 + 2] * 0.11) / 255;
  })) return;
  const ground = [[214, 196, 164], [201, 178, 143], [222, 211, 190]][stage % 3];
  if (!await work.chunks(size, 4, (start, end) => {
    for (let y = start; y < end; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x, l = Math.max(x - 2, 0), r = Math.min(x + 2, size - 1), u = Math.max(y - 2, 0), d = Math.min(y + 2, size - 1);
      const edge = Math.hypot(light[y * size + r] - light[y * size + l], light[d * size + x] - light[u * size + x]);
      const grain = 0.82 + rand() * 0.36, line = Math.min(0.78, Math.max(0, edge - 0.09) * 2.6) * grain, tone = (1 - light[i]) * 0.2 * grain;
      for (let c = 0; c < 3; c++) o[i * 4 + c] = ground[c] * (1 - line) * (1 - tone) + 30 * line;
      o[i * 4 + 3] = 255;
    }
  })) return;
  ctx.putImageData(out, 0, 0);
  // Colour goes on in strokes: large ones everywhere it has been, small ones where it is finished
  const front = (u: number, v: number) => (stage === 0 ? 0.62 - v : stage === 1 ? 0.95 - v * 0.6 - u * 0.62 : 0.3 - Math.hypot(u - 0.52, v - 0.44)) + 0.05 * Math.sin(u * 13 + v * 7) + 0.03 * Math.sin(u * 31 - v * 19);
  ctx.lineCap = 'round';
  for (const [n, w, need, alpha] of [[2600, 0.032, -0.02, 0.6], [5200, 0.014, 0.05, 0.8], [15000, 0.0065, 0.12, 0.9]]) {
    if (!await work.chunks(n, 128, (start, end) => {
      for (let k = start; k < end; k++) {
        const u = rand(), v = rand();
        if (front(u, v) < need + rand() * 0.07) continue;
        const px = Math.min(size - 3, Math.floor(u * size)) + 1, py = Math.min(size - 3, Math.floor(v * size)) + 1, i = py * size + px;
        const gx = light[i + 1] - light[i - 1], gy = light[Math.min(i + size, size * size - 1)] - light[Math.max(i - size, 0)];
        const a = Math.hypot(gx, gy) > 0.02 ? Math.atan2(gx, -gy) : 0.5 + Math.sin(u * 5 + v * 3) * 0.6, len = w * size * (0.9 + rand());
        const j = 0.93 + rand() * 0.14;
        ctx.strokeStyle = `rgba(${src[i * 4] * j | 0},${src[i * 4 + 1] * j | 0},${src[i * 4 + 2] * j | 0},${alpha})`;
        ctx.lineWidth = w * size * (0.6 + rand() * 0.5);
        ctx.beginPath(); ctx.moveTo(px - Math.cos(a) * len / 2, py - Math.sin(a) * len / 2); ctx.lineTo(px + Math.cos(a) * len / 2, py + Math.sin(a) * len / 2); ctx.stroke();
      }
    })) return;
  }
  return small;
}

/** The plan of the house by the entrance: both floors, the names of the rooms, where one stands. */
function guideTexture() {
  return canvasTexture(1448, 936, (ctx) => {
    ctx.fillStyle = '#1c2126'; ctx.fillRect(0, 0, 1448, 936);
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f0e8d8'; ctx.font = '600 54px Georgia, serif'; ctx.fillText('Orientierung', 60, 92);
    ctx.fillStyle = '#c4a46a'; ctx.fillRect(60, 116, 1328, 2);
    ctx.fillStyle = '#c9c0ae'; ctx.font = '21px Arial, sans-serif';
    ctx.fillText('Untergeschoss: Kabinett, Schaulager und Atelier, Lift beim Eingang', 470, 62);
    ctx.fillText('Seepavillon: mit dem Ruderboot ab Steg', 470, 92);
    const px = (x: number) => 724 + x * 8.6;
    for (const floor of [0, 1]) {
      const cy = floor ? 300 : 620, pz = (z: number) => cy + z * 4.7;
      ctx.fillStyle = '#c4a46a'; ctx.font = '600 24px Arial, sans-serif'; ctx.fillText(floor ? 'OBERGESCHOSS' : 'ERDGESCHOSS', 60, pz(-28) + 4);
      ctx.strokeStyle = '#d9cfbb'; ctx.lineWidth = 3; ctx.fillStyle = '#2a3138';
      for (const s of [-1, 1]) {
        const x0 = px(s < 0 ? -54 : 18), w = 36 * 8.6;
        ctx.fillRect(x0, pz(-28), w, 42 * 4.7); ctx.strokeRect(x0, pz(-28), w, 42 * 4.7);
        ctx.fillStyle = s < 0 ? '#3f5a48' : '#26394a'; ctx.fillRect(px(s * 36 - 6), pz(-13), 12 * 8.6, 14 * 4.7); ctx.fillStyle = '#2a3138';
      }
      ctx.beginPath(); ctx.ellipse(px(0), pz(0), 16.6 * 8.6, 16.6 * 4.7, 0, 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.rect(px(-9.6), pz(-37), 19.2 * 8.6, 23 * 4.7); ctx.fill(); ctx.stroke();
      if (!floor) { ctx.beginPath(); ctx.rect(px(-8.5), pz(15.6), 17 * 8.6, 9.4 * 4.7); ctx.fill(); ctx.stroke(); }
      for (const c of CATEGORIES.filter((k) => k.floor === floor)) {
        const s = c.wing === 'helvetia' ? -1 : 1;
        const [lx, lz] = [[27, 9.5], [39, 5.6], [48, -1.5], [48, -18], [33, -22.5]][c.salonIndex] ?? [36, 0];
        ctx.beginPath(); ctx.arc(px(s * lx), pz(lz), 15, 0, 7); ctx.fillStyle = c.accent; ctx.fill();
        ctx.fillStyle = '#14181c'; ctx.font = '700 18px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String(c.id + 1), px(s * lx), pz(lz) + 7); ctx.textAlign = 'left';
      }
      if (!floor) {
        ctx.fillStyle = '#d9583c'; ctx.beginPath(); ctx.arc(px(-6.6), pz(22), 9, 0, 7); ctx.fill();
      }
    }
    ctx.font = '19px Arial, sans-serif';
    const names = [...CATEGORIES].sort((a, b) => a.id - b.id);
    names.forEach((c, i) => {
      const x = 60 + Math.floor(i / 5) * 336, y = 782 + (i % 5) * 30;
      ctx.fillStyle = c.accent; ctx.beginPath(); ctx.arc(x + 9, y - 6, 9, 0, 7); ctx.fill();
      ctx.fillStyle = '#e6decf'; ctx.fillText(`${c.id + 1}  ${c.name}`, x + 28, y, 296);
    });
    ctx.fillStyle = '#d9583c'; ctx.beginPath(); ctx.arc(1176, 82, 9, 0, 7); ctx.fill();
    ctx.fillStyle = '#e6decf'; ctx.font = '22px Arial, sans-serif'; ctx.fillText('Sie sind hier', 1196, 90);
  });
}

function liftTexture() {
  return canvasTexture(1024, 256, (ctx) => {
    ctx.fillStyle = '#1c2126'; ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = '#f0e8d8'; ctx.font = '600 92px Georgia, serif'; ctx.fillText('Untergeschoss', 60, 122);
    ctx.fillStyle = '#c4a46a'; ctx.font = '40px Arial, sans-serif'; ctx.fillText('Kabinett · Schaulager · Atelier', 62, 196);
    ctx.lineWidth = 9; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = '#c4a46a';
    ctx.beginPath(); ctx.moveTo(916, 60); ctx.lineTo(916, 186); ctx.moveTo(872, 144); ctx.lineTo(916, 190); ctx.lineTo(960, 144); ctx.stroke();
  });
}
function radialTexture(stops: Array<[number, string]>) {
  return canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 63);
    stops.forEach(([o, c]) => g.addColorStop(o, c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

export interface LivedIn {
  shared: THREE.Group;
  helvetia: THREE.Group;
  oneiric: THREE.Group;
  outdoor: THREE.Group;
  sanctuary: THREE.Group;
  /** Gives the easels the paintings they look at; the copies are as far as their painters got. */
  paintCopies: (hung: Array<{ position: readonly number[]; normal?: readonly number[]; src: string }>, work: DetailWork) => void;
  dispose: () => void;
}

const DECALS = ['shadow', 'glow', 'wear', 'wear-dark', 'grime', 'wallgrime'];

export function createLivedIn(mats: MaterialLibrary): LivedIn {
  const buckets = new Map<string, THREE.BufferGeometry[]>();
  const stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  let room: Wing = 'shared';
  const rand = seeded(1207);
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);

  /** Runs `make` in a frame moved by x, y, z and turned by the given angles. */
  const at = (x: number, y: number, z: number, make: () => void, ry = 0, rx = 0, rz = 0) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), quat.setFromEuler(euler.set(rx, ry, rz, 'YXZ')), one);
    stack.push(stack[stack.length - 1].clone().multiply(m));
    make();
    stack.pop();
  };
  const put = (geo: THREE.BufferGeometry, surface: Surface, color = '#ffffff', keepUv = false) => {
    const g = geo;
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    const pos = g.attributes.position, nor = g.attributes.normal;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const c = new THREE.Color(color);
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      if (!keepUv) {
        const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
        // Texture in metres, seen along the main axis of the face
        if (ay >= ax && ay >= az) uv.setXY(i, pos.getX(i), pos.getZ(i));
        else if (ax >= az) uv.setXY(i, pos.getZ(i), pos.getY(i));
        else uv.setXY(i, pos.getX(i), pos.getY(i));
      }
      c.toArray(col, i * 3);
    }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.applyMatrix4(stack[stack.length - 1]);
    const key = `${room}|${surface}`;
    const list = buckets.get(key);
    if (list) list.push(g);
    else buckets.set(key, [g]);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, s: Surface, color?: string, round = 0) =>
    put((round ? new RoundedBoxGeometry(w, h, d, round < 0.008 ? 1 : round < 0.055 ? 2 : 3, Math.min(round, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d)).translate(x, y, z), s, color);
  const rod = (r: number, h: number, x: number, y: number, z: number, s: Surface, color?: string, r2 = r, sides = r < 0.012 ? 8 : 16) =>
    put(new THREE.CylinderGeometry(r2, r, h, sides).translate(x, y, z), s, color);
  /** A round bar between two points. */
  const bar = (a: [number, number, number], b: [number, number, number], r: number, s: Surface, color?: string) =>
    put(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(...a), new THREE.Vector3(...b)), 1, r, 8), s, color);
  const flat = (w: number, d: number, x: number, y: number, z: number, s: Surface) =>
    put(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, y, z), s, '#ffffff', true);
  const print = (region: keyof typeof PRINT, geo: THREE.BufferGeometry) => {
    const [x, y, w, h] = PRINT[region];
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + 2 + uv.getX(i) * (w - 4)) / 1024, 1 - (y + 2 + (1 - uv.getY(i)) * (h - 4)) / 1024);
    put(geo, 'print', '#ffffff', true);
  };
  const shadow = (w: number, d: number, y = 0.02) => flat(w, d, 0, y, 0, 'shadow');
  /** The tight dark spot right where a leg meets the floor. */
  const foot = (x: number, z: number, r = 0.07, y = 0.024) => { flat(r * 2, r * 2, x, y, z, 'shadow'); flat(r * 1.2, r * 1.2, x, y + 0.001, z, 'shadow'); };
  /** Cloth over a rail along x: `front` and `back` say how far it hangs down on either side. */
  const drape = (width: number, front: number, back: number, color: string, flare = 0.1, seed = 0) => {
    const r = 0.028, total = front + back + Math.PI * r;
    const g = new THREE.PlaneGeometry(1, 1, width < 0.3 ? 10 : 30, Math.max(8, Math.round(total * 22)));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * 2;
      const hem = 1 - 0.06 * Math.abs(Math.sin(u * 2.3 + seed)) - 0.12 * u * u;
      const s = (p.getY(i) + 0.5) * total;
      const over = s - front;
      const down = over < 0 ? -over * hem : over > Math.PI * r ? (over - Math.PI * r) * hem : 0;
      const t = THREE.MathUtils.clamp(over / r, 0, Math.PI);
      const side = Math.cos(t);
      const fold = Math.min(1, down * 3.2) * (0.02 * Math.sin(u * 7.5 + seed) + 0.012 * Math.sin(u * 15 + seed * 2.1 + down * 3));
      p.setXYZ(i, (u * width * (1 + flare * down)) / 2, Math.sin(t) * r - down - 0.05 * Math.abs(u) ** 3, side * (r + 0.012 * down) + fold + side * 0.01);
    }
    g.computeVertexNormals();
    const inside = g.clone();
    const idx = inside.index!;
    for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i); idx.setX(i, idx.getX(i + 1)); idx.setX(i + 1, a); }
    inside.computeVertexNormals();
    put(g, 'cloth', color);
    put(inside, 'cloth', color);
  };
  /** A jacket left over the back of a chair: collar at the top, one sleeve hanging free. */
  const jacketOver = (color: string, lining: string) => {
    drape(0.52, 0.17, 0.52, color, 0.16, rand() * 6);
    at(0, 0.004, 0.004, () => drape(0.2, 0.06, 0.05, lining, 0.3, 1));
    for (const s of [-1, 1]) {
      const path = [[s * 0.225, -0.01, -0.03], [s * 0.275, -0.09, -0.055], [s * 0.285, -0.28, -0.06], [s * (s > 0 ? 0.3 : 0.255), -0.5, s > 0 ? -0.05 : -0.075]];
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path.map((v) => new THREE.Vector3(v[0], v[1], v[2]))), 16, 0.043, 12);
      put(g.scale(1, 1, 0.8), 'cloth', color);
    }
  };

  const PAINTS = ['#f1ede2', '#d9a11f', '#b9532a', '#8d1f22', '#1f3f93', '#2f86a8', '#2c6a4a', '#3f2c22'];
  const copies: THREE.Matrix4[] = [];
  // ── Small things ────────────────────────────────────────────────────────────
  const COVERS = ['#26343f', '#7a3c2f', '#c9bda4', '#4d5a45', '#9c7a3e', '#33303a'];
  const books = (n: number) => {
    let y = 0;
    for (let i = 0; i < n; i++) {
      const w = 0.3 - i * 0.022 - rand() * 0.02, h = 0.022 + rand() * 0.022;
      const cover = COVERS[Math.floor(rand() * COVERS.length)];
      at((rand() - 0.5) * 0.03, y, (rand() - 0.5) * 0.03, () => {
        box(w - 0.012, h, w * 0.76 - 0.012, 0, h / 2, 0, 'matte', '#e9e1d0');
        box(w, 0.004, w * 0.76, 0, 0.002, 0, 'matte', cover);
        box(w, 0.004, w * 0.76, 0, h, 0, 'matte', cover);
        box(0.005, h, w * 0.76, -w / 2, h / 2, 0, 'matte', cover);
      }, (rand() - 0.5) * 0.6);
      y += h + 0.003;
    }
  };
  const openBook = () => {
    box(0.44, 0.005, 0.29, 0, 0.003, 0, 'matte', '#7a3c2f');
    const g = new THREE.PlaneGeometry(0.42, 0.275, 16, 1).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, 0.008 + 0.024 * Math.sqrt(Math.sin(Math.min(1, Math.abs(p.getX(i)) / 0.21) * Math.PI)));
    g.computeVertexNormals();
    print('book', g);
  };
  const cup = () => {
    put(new THREE.LatheGeometry([[0, 0], [0.045, 0.002], [0.076, 0.013], [0.072, 0.013], [0.03, 0.006]].map(([x, y]) => new THREE.Vector2(x, y)), 24), 'gloss', '#ece6da');
    put(new THREE.LatheGeometry([[0, 0.012], [0.022, 0.012], [0.036, 0.04], [0.04, 0.07], [0.037, 0.07], [0.033, 0.042], [0, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)), 24), 'gloss', '#ece6da');
    put(new THREE.CircleGeometry(0.036, 20).rotateX(-Math.PI / 2).translate(0, 0.06, 0), 'gloss', '#3a2113');
    put(new THREE.TorusGeometry(0.016, 0.0045, 6, 14).translate(0.05, 0.043, 0), 'gloss', '#ece6da');
  };
  const glasses = () => {
    for (const s of [-1, 1]) {
      put(new THREE.TorusGeometry(0.022, 0.0022, 6, 20).translate(s * 0.03, 0.024, 0), 'dark');
      bar([s * 0.052, 0.03, 0], [s * 0.046, 0.004, -0.12], 0.0018, 'dark');
    }
    bar([-0.009, 0.028, 0], [0.009, 0.028, 0], 0.0018, 'dark');
  };
  const newspaper = () => {
    box(0.29, 0.012, 0.37, 0, 0.006, 0, 'matte', '#d9d2c2');
    print('news', new THREE.PlaneGeometry(0.29, 0.37).rotateX(-Math.PI / 2).translate(0, 0.0135, 0));
  };
  const bowl = (color: string) => put(new THREE.LatheGeometry([[0, 0], [0.06, 0], [0.07, 0.01], [0.15, 0.06], [0.175, 0.095], [0.165, 0.095], [0.13, 0.055], [0, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)), 36), 'gloss', color);
  const vase = (color: string) => {
    put(new THREE.LatheGeometry([[0, 0], [0.05, 0], [0.085, 0.07], [0.08, 0.14], [0.034, 0.22], [0.03, 0.27], [0.04, 0.285], [0.032, 0.285], [0.02, 0.22]].map(([x, y]) => new THREE.Vector2(x, y)), 32), 'gloss', color);
    // Dry branches with seed heads
    for (let i = 0; i < 7; i++) {
      const a = rand() * 6.28, lean = 0.08 + rand() * 0.2, h = 0.5 + rand() * 0.28;
      const mid = new THREE.Vector3(Math.cos(a) * lean * 0.35, 0.28 + h * 0.4, Math.sin(a) * lean * 0.35);
      const tip = new THREE.Vector3(Math.cos(a) * lean, 0.2 + h, Math.sin(a) * lean);
      put(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.2, 0), mid, tip), 5, 0.0028, 5), 'matte', '#6a5638');
      for (let k = 0; k < 4; k++) {
        const q = mid.clone().lerp(tip, 0.4 + k * 0.2);
        put(new THREE.IcosahedronGeometry(0.013 + rand() * 0.009, 1).translate(q.x + (rand() - 0.5) * 0.04, q.y, q.z + (rand() - 0.5) * 0.04), 'matte', '#c4a57a');
      }
    }
  };
  const pillow = (w: number, color: string) => {
    const g = new RoundedBoxGeometry(w, w, 0.17, 4, 0.08);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / (w / 2), v = p.getY(i) / (w / 2);
      const belly = Math.max(0.12, (1 - u * u * 0.8) * (1 - v * v * 0.8)); // thin at the seams, corners drawn out
      p.setXYZ(i, p.getX(i) * (1 - 0.1 * (1 - v * v)), p.getY(i) * (1 - 0.1 * (1 - u * u)), p.getZ(i) * belly);
    }
    g.computeVertexNormals();
    put(g, 'cloth', color);
  };
  const toteBag = (color: string) => {
    const g = new RoundedBoxGeometry(0.38, 0.36, 0.13, 5, 0.04);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = (p.getY(i) + 0.18) / 0.36;
      p.setZ(i, p.getZ(i) * (1.05 - 0.4 * t * t) + Math.sin(p.getX(i) * 17) * 0.012 * t);
      p.setY(i, p.getY(i) + 0.18 - 0.03 * t * Math.cos(p.getX(i) * 8));
    }
    g.computeVertexNormals();
    shadow(0.62, 0.36, 0.012);
    shadow(0.46, 0.2, 0.014);
    put(g, 'cloth', color);
    for (const s of [-1, 1]) put(new THREE.TorusGeometry(0.085, 0.007, 6, 18, Math.PI).scale(1, 1.5, 1).rotateX(s * 0.5).translate(0, 0.33, s * 0.02), 'cloth', color);
  };
  const umbrella = (color: string) => {
    put(new THREE.ConeGeometry(0.045, 0.62, 10).rotateX(Math.PI).translate(0, 0.37, 0), 'cloth', color);
    rod(0.006, 0.84, 0, 0.46, 0, 'dark');
    put(new THREE.TorusGeometry(0.042, 0.011, 8, 16, Math.PI).translate(0.042, 0.87, 0), 'wood');
  };
  /** A coat on a hanger: folds that deepen towards the hem, sleeves, a collar. Hangs from the origin. */
  const coat = (color: string, length: number, lining: string, hook = true) => {
    const g = new THREE.CylinderGeometry(0.2, 0.27, length, 48, 10, true);
    const p = g.attributes.position;
    const phase = rand() * 6;
    for (let i = 0; i < p.count; i++) {
      const down = 0.5 - p.getY(i) / length;
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const fold = 1 + (0.03 + 0.12 * down) * Math.sin(a * 7 + phase + down * 0.8) * (0.6 + 0.4 * Math.sin(a * 2 + phase));
      const shoulder = Math.min(1, 0.3 + Math.sqrt(Math.max(0, down)) * 2.2);
      p.setXYZ(i, p.getX(i) * fold * shoulder, p.getY(i) - length / 2 - 0.12, p.getZ(i) * fold * 0.42 * shoulder);
    }
    g.computeVertexNormals();
    put(g, 'cloth', color);
    for (const s of [-1, 1]) {
      const sleeve = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.13, -0.12, 0), new THREE.Vector3(s * 0.225, -0.2, 0.01), new THREE.Vector3(s * 0.255, -0.42, 0.03), new THREE.Vector3(s * 0.25, -0.72, 0.05)]), 10, 0.052, 10);
      put(sleeve, 'cloth', color);
    }
    put(new THREE.TorusGeometry(0.052, 0.02, 8, 20).scale(1, 0.62, 1).rotateX(1.35).translate(0, -0.125, 0), 'cloth', lining);
    if (!hook) return;
    put(new THREE.TorusGeometry(0.02, 0.003, 6, 14, Math.PI * 1.4).rotateZ(-0.35).translate(0, 0.012, 0), 'brass');
    bar([0, -0.01, 0], [0, -0.13, 0], 0.003, 'brass');
  };
  const throwBlanket = (color: string) => {
    // Laid over the arm of a sofa: up one side, across, down the other
    const g = new THREE.PlaneGeometry(0.5, 1.15, 12, 24);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getY(i) + 0.575;
      const wave = Math.sin(u * 19 + v * 2) * 0.008;
      let x: number, y: number;
      if (v < 0.42) { x = -0.105 - wave; y = 0.2 + v; }
      else if (v < 0.63) { x = -0.105 + (v - 0.42); y = 0.625 + wave * 0.5; }
      else { x = 0.105 + wave; y = 0.62 - (v - 0.63) * 0.36; }
      p.setXYZ(i, x, y, u * (1 + (v < 0.42 ? (0.42 - v) * 0.12 : 0)));
    }
    g.computeVertexNormals();
    const back = g.clone();
    const idx = back.index!;
    for (let i = 0; i < idx.count; i += 3) { const t = idx.getX(i); idx.setX(i, idx.getX(i + 1)); idx.setX(i + 1, t); }
    back.computeVertexNormals();
    put(g, 'cloth', color);
    put(back, 'cloth', color);
  };

  // ── Furniture; the front faces +z ───────────────────────────────────────────
  const sofa = (f: FurnitureSpec, width: number) => {
    const tone = TONES[f.tone ?? 'sand'];
    const seats = Math.max(1, Math.round(width / 0.85));
    const inner = width - 0.36, w = inner / seats;
    shadow(width + 0.7, 1.55);
    shadow(width + 0.15, 1.05, 0.022);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) rod(0.018, 0.15, sx * (width / 2 - 0.1), 0.075, sz * 0.34, 'wood', tone.frame, 0.028);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) foot(sx * (width / 2 - 0.1), sz * 0.34, 0.09, 0.026);
    shadow(width * 0.98, 0.86, 0.025);
    box(width - 0.04, 0.15, 0.84, 0, 0.215, 0, 'cloth', tone.seat, 0.04);
    box(width - 0.06, 0.5, 0.17, 0, 0.5, -0.36, 'cloth', tone.seat, 0.07);
    for (const s of [-1, 1]) box(0.19, 0.44, 0.88, s * (width / 2 - 0.095), 0.4, 0, 'cloth', tone.seat, 0.075);
    for (let i = 0; i < seats; i++) {
      const x = -inner / 2 + w * (i + 0.5);
      box(w - 0.012, 0.17, 0.68, x, 0.37 - (i % 2) * 0.012, 0.09, 'cloth', tone.seat, 0.06);
      at(x, 0.62, -0.2, () => box(w - 0.02, 0.4, 0.17, 0, 0, 0, 'cloth', tone.seat, 0.075), (rand() - 0.5) * 0.05, -0.2);
    }
  };
  const lampGlow = (r: number, y = 0.024) => flat(r * 2, r * 2, 0, y, 0, 'glow');
  const floorLamp = () => {
    shadow(0.6, 0.6);
    rod(0.15, 0.025, 0, 0.013, 0, 'brass', undefined, 0.145, 32);
    rod(0.011, 1.5, 0, 0.76, 0, 'brass');
    put(new THREE.CylinderGeometry(0.15, 0.23, 0.3, 40, 1, true).translate(0, 1.56, 0), 'shade');
    put(new THREE.TorusGeometry(0.23, 0.004, 6, 40).rotateX(Math.PI / 2).translate(0, 1.41, 0), 'brass');
    put(new THREE.TorusGeometry(0.15, 0.004, 6, 40).rotateX(Math.PI / 2).translate(0, 1.71, 0), 'brass');
    lampGlow(2.6);
    lampGlow(1.1, 0.026);
    // Its cable lies on the floor and ends in a brass floor socket
    put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.02, -0.14], [0.12, 0.006, -0.36], [0.34, 0.006, -0.4], [0.4, 0.006, -0.62], [0.3, 0.02, -0.8]].map((v) => new THREE.Vector3(...(v as [number, number, number])))), 26, 0.0045, 6), 'dark');
    box(0.13, 0.008, 0.13, 0.3, 0.004, -0.85, 'brass', undefined, 0.003);
    box(0.04, 0.03, 0.05, 0.3, 0.02, -0.83, 'dark', undefined, 0.006);
  };
  const lowTable = (f: FurnitureSpec) => {
    shadow(1.7, 1.7);
    shadow(0.9, 0.9, 0.022);
    const oneiric = f.wing === 'oneiric';
    rod(0.2, 0.33, 0, 0.165, 0, oneiric ? 'dark' : 'wood', undefined, 0.16, 32);
    rod(0.52, 0.04, 0, 0.35, 0, oneiric ? 'gloss' : 'wood', '#20242b', 0.52, 56);
    if (oneiric) put(new THREE.TorusGeometry(0.52, 0.008, 8, 56).rotateX(Math.PI / 2).translate(0, 0.35, 0), 'brass');
    at(0, 0.371, 0, () => {
      const v = f.variant ?? 0;
      at(-0.22, 0, -0.12, () => books(3 + (v % 2)), 0.4);
      if (v % 3 === 0) { at(0.16, 0, 0.16, openBook, -0.35); at(0.27, 0, -0.18, cup, 1); }
      if (v % 3 === 1) { at(0.2, 0, -0.1, () => vase('#5d6f66')); at(-0.05, 0, 0.3, glasses, 0.6); }
      if (v % 3 === 2) { at(0.2, 0, 0.02, () => bowl('#8d6a43')); at(-0.12, 0, 0.27, newspaper, 1.1); }
    });
  };
  const chair = (jacket?: string) => {
    shadow(0.95, 0.95);
    box(0.44, 0.035, 0.42, 0, 0.45, 0, 'wood', undefined, 0.012);
    for (const s of [-1, 1]) {
      bar([s * 0.19, 0, 0.19], [s * 0.18, 0.44, 0.17], 0.016, 'wood');
      bar([s * 0.2, 0, -0.23], [s * 0.18, 0.45, -0.18], 0.016, 'wood');
      bar([s * 0.18, 0.45, -0.18], [s * 0.19, 0.84, -0.26], 0.015, 'wood');
    }
    at(0, 0.76, -0.245, () => box(0.42, 0.15, 0.02, 0, 0, 0, 'wood', undefined, 0.009), 0, -0.2);
    if (jacket) at(0, 0.845, -0.262, () => jacketOver(jacket, '#2a2623'), 0, 0.12);
    for (const s of [-1, 1]) { foot(s * 0.19, 0.19); foot(s * 0.2, -0.23); }
  };
  const readingTable = (f: FurnitureSpec) => {
    const L = 4.0, D = 1.15;
    shadow(L + 1.2, D + 1.5);
    box(L, 0.05, D, 0, 0.735, 0, 'wood', undefined, 0.012);
    box(L - 0.4, 0.09, 0.05, 0, 0.665, D / 2 - 0.14, 'wood');
    box(L - 0.4, 0.09, 0.05, 0, 0.665, -D / 2 + 0.14, 'wood');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { box(0.075, 0.71, 0.075, sx * (L / 2 - 0.18), 0.355, sz * (D / 2 - 0.14), 'wood'); foot(sx * (L / 2 - 0.18), sz * (D / 2 - 0.14), 0.13); }
    for (const x of [-1.05, 1.05]) at(x, 0.76, 0, () => {
      rod(0.085, 0.02, 0, 0.01, 0, 'brass', undefined, 0.08, 24);
      rod(0.008, 0.34, 0, 0.18, 0, 'brass');
      box(0.3, 0.012, 0.016, 0, 0.35, 0, 'brass');
      put(new THREE.CylinderGeometry(0.075, 0.075, 0.36, 24, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, 0.35, 0), 'shade');
      lampGlow(0.55, 0.004);
    });
    const spread: Array<[number, number, number, () => void]> = [
      [-1.55, 0.26, 0.12, openBook], [-0.45, -0.24, 2.9, openBook], [0.5, 0.24, -0.2, openBook], [1.6, -0.2, 3.3, newspaper],
      [-1.62, -0.28, 0.3, () => books(5)], [0.1, 0.02, 0.9, () => books(4)], [1.62, 0.26, 0.5, () => books(2)],
      [-1.15, 0.33, 0.4, glasses], [0.9, 0.36, 1.3, cup], [-0.05, -0.38, 0.4, cup],
    ];
    for (const [x, z, r, make] of spread) at(x, 0.76, z, make, r);
    // Chairs as they were left
    const seats: Array<[number, number, number, string?]> = [[-1.4, 0.82, 0.12], [0.02, 1.02, -0.32], [1.4, 0.78, 0.05, f.wing === 'oneiric' ? '#3c3440' : '#5d6250'], [-1.35, -0.8, -0.1], [0.0, -0.76, 0.06], [1.42, -1.0, 0.42]];
    for (const [x, z, r, jacket] of seats) at(x, 0, z, () => chair(jacket), (z > 0 ? Math.PI : 0) + r);
    at(-1.86, 0, 0.8, () => toteBag('#9c8f72'), 1.9);
  };
  const easel = (stage: number) => {
    // A drop cloth, never quite square to the easel
    at(0.05, 0, 0.42, () => {
      const g = new THREE.PlaneGeometry(1.9, 1.75, 26, 24).rotateX(-Math.PI / 2), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setXYZ(i, x + 0.03 * Math.sin(z * 5 + stage), 0.007 + 0.006 * Math.max(0, Math.sin(x * 7 + z * 3 + stage * 2)) * Math.max(0, Math.sin(z * 5 - x * 2)), z + 0.035 * Math.sin(x * 4 + stage * 1.7)); }
      g.computeVertexNormals();
      put(g, 'cloth', '#b9b0a0');
      for (let k = 0; k < 34; k++) put(new THREE.CircleGeometry(0.004 + rand() * rand() * 0.022, 9).rotateX(-Math.PI / 2).translate((rand() - 0.5) * 1.1, 0.0145, (rand() - 0.6) * 0.9), 'matte', PAINTS[k % PAINTS.length]);
    }, 0.12 - stage * 0.11);
    shadow(1.1, 1.1, 0.016);
    for (const s of [-1, 1]) bar([s * 0.3, 0, 0.22], [s * 0.05, 1.72, -0.08], 0.014, 'wood');
    bar([0, 0, -0.5], [0, 1.6, -0.09], 0.014, 'wood');
    at(0, 0, 0.1, () => {
      box(0.62, 0.025, 0.06, 0, 0.8, 0.03, 'wood');
      at(0, 1.135, -0.03, () => {
        box(0.64, 0.64, 0.02, 0, 0, 0, 'cloth', '#ddd2bb', 0.004);
        for (const e of [-1, 1]) { box(0.035, 0.64, 0.016, e * 0.302, 0, -0.016, 'wood'); box(0.64, 0.035, 0.016, 0, e * 0.302, -0.016, 'wood'); }
        const g = new THREE.PlaneGeometry(0.638, 0.638).translate(0, 0, 0.0108), uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * 0.992 + 0.004 + stage) / 3);
        put(g, 'copy', '#ffffff', true);
        copies[stage] = new THREE.Matrix4().copy(stack[stack.length - 1]);
      }, 0, -0.17);
      // Brushes and a rag on the ledge
      for (let k = 0; k < 3; k++) { const x = -0.24 + k * 0.06; bar([x, 0.82, 0.045], [x + 0.19, 0.818, 0.05 + k * 0.004], 0.0035, 'gloss', ['#8c2f22', '#23333c', '#c08a3a'][k]); box(0.022, 0.008, 0.008, x + 0.2, 0.819, 0.05 + k * 0.004, 'matte', PAINTS[(k + stage) % PAINTS.length], 0.003); }
      at(0.24, 0.812, 0.062, () => drape(0.13, 0.13, 0.03, ['#d8cdb8', '#a7b3b2', '#cdb9a0'][stage], 0.3, stage * 2));
    });
  };
  /** Everything a painter unpacks: a case of tubes, a palette, jars. */
  const paintBox = (n: number) => {
    box(0.42, 0.055, 0.3, 0, 0.0275, 0, 'wood', undefined, 0.004);
    box(0.39, 0.004, 0.27, 0, 0.0565, 0, 'dark');
    at(0, 0.055, -0.15, () => box(0.42, 0.3, 0.02, 0, 0.15, 0, 'wood', undefined, 0.004), 0, -0.24);
    for (let i = 0; i < 9; i++) at(-0.165 + i * 0.041, 0.064, 0.05 + (rand() - 0.5) * 0.03, () => { box(0.022, 0.014, 0.085, 0, 0, 0, 'gloss', '#d9d6cc', 0.005); box(0.0225, 0.0145, 0.03, 0, 0.0002, 0.006, 'matte', PAINTS[(i + n) % PAINTS.length], 0.005); rod(0.006, 0.014, 0, -0.006, 0.05, 'dark'); }, (rand() - 0.5) * 0.5);
    for (let i = 0; i < 5; i++) bar([-0.17 + i * 0.012, 0.064, -0.09 + i * 0.016], [0.1 + i * 0.02, 0.064, -0.1 + i * 0.016], 0.0035, 'gloss', ['#8c2f22', '#c08a3a', '#23333c'][i % 3]);
  };
  const palette = (n: number) => {
    put(new THREE.CylinderGeometry(0.17, 0.17, 0.006, 40).scale(1.25, 1, 0.85).translate(0, 0.003, 0), 'gloss', '#9c6b3c');
    PAINTS.forEach((c, i) => { const a = 2.5 + i * 0.52; put(new THREE.SphereGeometry(0.018 + rand() * 0.008, 12, 6).scale(1.1, 0.35, 0.9).translate(Math.cos(a) * 0.165, 0.008, Math.sin(a) * 0.108), 'gloss', c); });
    for (let i = 0; i < 6; i++) put(new THREE.CircleGeometry(0.02 + rand() * 0.025, 12).rotateX(-Math.PI / 2).scale(1.5, 1, 0.7).translate((rand() - 0.4) * 0.16, 0.0066 + i * 0.0002, (rand() - 0.5) * 0.09), 'gloss', PAINTS[(i * 3 + n) % PAINTS.length]);
  };
  const brushJar = (n: number, tint: string) => {
    put(new THREE.CylinderGeometry(0.042, 0.038, 0.11, 24, 1, true).translate(0, 0.055, 0), 'gloss', tint);
    put(new THREE.CircleGeometry(0.04, 20).rotateX(-Math.PI / 2).translate(0, 0.07, 0), 'gloss', '#7d776a');
    for (let i = 0; i < n; i++) { const a = rand() * 6.28, h = 0.2 + rand() * 0.09, x = Math.cos(a) * 0.05, z = Math.sin(a) * 0.05; bar([x * -0.4, 0.05, z * -0.4], [x, h, z], 0.0032, 'gloss', ['#8c2f22', '#c08a3a', '#23333c', '#4d5a45'][i % 4]); bar([x, h, z], [x * 1.15, h + 0.03, z * 1.15], 0.006, 'matte', i % 3 ? '#8a6a45' : PAINTS[i % PAINTS.length]); }
  };
  const stool = (color: string) => {
    shadow(0.65, 0.65);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4; bar([Math.cos(a) * 0.19, 0, Math.sin(a) * 0.19], [Math.cos(a) * 0.1, 0.44, Math.sin(a) * 0.1], 0.013, 'wood'); }
    rod(0.17, 0.035, 0, 0.455, 0, 'cloth', color, 0.17, 32);
  };
  // Trees and pot plants are placed by the builder
  const MAKE: Record<Exclude<FurnitureSpec['kind'], 'tree' | 'plant'>, (f: FurnitureSpec) => void> = {
    sofa: (f) => {
      sofa(f, 2.3);
      const tone = TONES[f.tone ?? 'sand'];
      at(-0.72, 0.62, -0.02, () => pillow(0.46, tone.pillow[0]), 0.35, -0.32, 0.12);
      at(0.75, 0.6, 0.0, () => pillow(0.42, tone.pillow[1]), -0.4, -0.38, -0.2);
      if ((f.variant ?? 0) % 2 === 0) at(1.055, 0, 0.05, () => throwBlanket(tone.pillow[1]));
      else { at(0.15, 0.462, 0.14, openBook, 0.5); at(-1.5, 0, 0.1, () => toteBag('#3a4148'), 1.2); }
    },
    club: (f) => {
      sofa(f, 0.92);
      if ((f.variant ?? 0) % 2) at(0.02, 0.6, -0.02, () => pillow(0.38, TONES[f.tone ?? 'sand'].pillow[0]), 0.1, -0.36, 0.1);
    },
    rug: (f) => {
      const w = f.w, d = f.d;
      put(new THREE.BoxGeometry(w, 0.02, d).translate(0, 0.01, 0), `rug${f.variant ?? 0}`, '#ffffff', true);
    },
    'low-table': lowTable,
    'side-table': (f) => {
      shadow(0.75, 0.75);
      rod(0.13, 0.02, 0, 0.01, 0, 'brass', undefined, 0.13, 28);
      rod(0.012, 0.52, 0, 0.27, 0, 'brass');
      rod(0.21, 0.024, 0, 0.54, 0, 'wood', undefined, 0.21, 40);
      at(0, 0.553, 0, () => { at(0.05, 0, 0.05, cup, f.x); at(-0.08, 0, -0.04, () => books(2), 0.3); });
    },
    'floor-lamp': floorLamp,
    'reading-table': readingTable,
    guard: (f) => {
      chair(f.wing === 'oneiric' ? '#23262d' : '#2c3440');
      at(0.02, 0.468, 0.02, newspaper, 0.25);
      at(0.4, 0, 0.05, () => umbrella('#1f2a36'), 0.4, 0.08, 0.13);
    },
    'coat-rail': () => {
      shadow(2.0, 0.9);
      for (const s of [-1, 1]) {
        bar([s * 0.78, 0.02, -0.24], [s * 0.78, 0.02, 0.24], 0.014, 'brass');
        rod(0.013, 1.7, s * 0.78, 0.86, 0, 'brass');
      }
      bar([-0.86, 1.7, 0], [0.86, 1.7, 0], 0.014, 'brass');
      bar([-0.78, 0.16, 0], [0.78, 0.16, 0], 0.01, 'brass');
      ([[-0.6, '#6e5a45', 1.02, '#3b2f26'], [-0.36, '#27303a', 0.86, '#151a20'], [-0.08, '#7f3f32', 0.94, '#c9b08c'], [0.36, '#8b8573', 1.06, '#5b5648'], [0.58, '#2f3b34', 0.8, '#1c2420']] as Array<[number, string, number, string]>)
        .forEach(([x, color, length, lining]) => at(x, 1.68, 0, () => coat(color, length, lining), Math.PI / 2 + (rand() - 0.5) * 0.4));
      at(0.1, 0.0, 0.1, () => toteBag('#a5482f'), 0.3);
    },
    'umbrella-stand': () => {
      shadow(0.7, 0.7);
      put(new THREE.CylinderGeometry(0.15, 0.13, 0.5, 32, 1, true).translate(0, 0.25, 0), 'brass');
      rod(0.128, 0.02, 0, 0.012, 0, 'dark', undefined, 0.128, 28);
      ([['#1d2530', 0.1, 0.12], ['#7a2f2a', -0.14, 0.05], ['#3d4a3c', 0.04, -0.15], ['#c0aa7a', -0.04, -0.1]] as Array<[string, number, number]>)
        .forEach(([c, rx, rz], i) => at(rz * -0.5, 0.02, rx * 0.5, () => umbrella(c), i * 1.7, rx, rz));
    },
    doormat: (f) => {
      box(f.w, 0.014, f.d, 0, 0.007, 0, 'cloth', '#2b2a28');
      for (const s of [-1, 1]) { box(f.w + 0.04, 0.018, 0.02, 0, 0.009, s * f.d / 2, 'brass'); box(0.02, 0.018, f.d, s * f.w / 2, 0.009, 0, 'brass'); }
    },
    easel: (f) => {
      const v = f.variant ?? 0;
      easel(v);
      if (v === 0) { at(0.72, 0.01, 0.25, () => paintBox(0), -0.5); at(-0.55, 0.012, 0.5, () => brushJar(7, '#9fb0ae'), 0); at(-0.66, 0.012, 0.36, () => rod(0.034, 0.13, 0, 0.065, 0, 'gloss', '#6a3f1a', 0.034, 20)); }
      if (v === 1) { at(-0.7, 0.01, 0.35, () => paintBox(4), 0.6); at(0.6, 0.012, 0.42, () => palette(1), 0.4); at(0.62, 0.012, 0.1, () => brushJar(5, '#b98a5a')); }
      if (v === 2) { at(0.62, 0.012, 0.35, () => toteBag('#8f6a3a'), 0.5); at(-0.6, 0.012, 0.3, () => brushJar(4, '#c9d3d1')); at(-0.62, 0.012, 0.55, openBook, 0.4); }
    },
    stool: (f) => { stool(['#8a4f35', '#4d5a45', '#b7a68c'][(f.variant ?? 0) % 3]); if (f.wing === 'helvetia' && f.variant === 0) at(0, 0.474, 0, () => palette(0), 0.8); if ((f.variant ?? 0) === 1) at(0.36, 0, 0.1, () => toteBag('#6d7059'), 0.7); },
    crate: () => {
      const w = 1.75, h = 1.7, d = 0.34;
      shadow(w + 0.9, d + 1.0);
      for (const s of [-1, 1]) box(0.1, 0.09, d + 0.12, s * 0.55, 0.045, 0, 'matte', '#8c6a40');
      box(w, h, d, 0, 0.09 + h / 2, 0, 'matte', '#b08a57');
      print('crate', new THREE.PlaneGeometry(w - 0.24, 0.88).translate(0, 1.18, d / 2 + 0.004));
      for (const z of [-1, 1]) {
        for (const s of [-1, 1]) {
          box(0.11, h, 0.028, s * (w / 2 - 0.055), 0.09 + h / 2, z * (d / 2 + 0.014), 'matte', '#9a7646');
          box(w - 0.22, 0.11, 0.028, 0, 0.09 + (s > 0 ? h - 0.055 : 0.055), z * (d / 2 + 0.014), 'matte', '#9a7646');
        }
      }
      // A picture in its blanket, leaning against the crate
      at(-0.42, 0.02, d / 2 + 0.24, () => {
        box(0.95, 0.78, 0.07, 0, 0.39, 0, 'cloth', '#7c8791', 0.025);
        for (const x of [-0.26, 0.25]) box(0.05, 0.786, 0.076, x, 0.39, 0, 'matte', '#c7a76a');
      }, 0.05, -0.2);
    },
    ladder: () => {
      shadow(0.9, 1.4);
      for (const s of [-1, 1]) {
        bar([s * 0.25, 0, 0.42], [s * 0.18, 1.85, 0.03], 0.02, 'matte', '#c9c6bd');
        bar([s * 0.25, 0, -0.42], [s * 0.18, 1.85, -0.03], 0.016, 'matte', '#c9c6bd');
      }
      for (let i = 1; i <= 6; i++) { const t = i / 6.9; box(0.5 - t * 0.14, 0.022, 0.085, 0, 1.85 * t, 0.42 - 0.39 * t, 'matte', '#a9a69d'); }
      box(0.42, 0.03, 0.2, 0, 1.86, 0, 'matte', '#a3392c');
    },
    trolley: () => {
      shadow(1.3, 1.0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        put(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 18).rotateZ(Math.PI / 2).translate(sx * 0.36, 0.045, sz * 0.2), 'dark');
        rod(0.012, 0.8, sx * 0.36, 0.48, sz * 0.2, 'matte', '#5a6168');
      }
      for (const y of [0.16, 0.8]) box(0.78, 0.03, 0.46, 0, y, 0, 'matte', '#5a6168', 0.01);
      box(0.4, 0.17, 0.2, -0.14, 0.9, 0.05, 'gloss', '#a3392c', 0.02);
      bar([-0.26, 1.0, 0.05], [-0.02, 1.0, 0.05], 0.012, 'dark');
      put(new THREE.TorusGeometry(0.055, 0.018, 8, 24).rotateX(Math.PI / 2).translate(0.2, 0.835, 0.1), 'matte', '#c7a76a');
      box(0.56, 0.035, 0.05, 0.02, 0.835, -0.16, 'gloss', '#c9a93a', 0.008);
      box(0.34, 0.1, 0.3, 0.14, 0.23, 0, 'cloth', '#d8d0c0', 0.04);
      at(0.3, 0.82, -0.02, () => print('label', new THREE.PlaneGeometry(0.2, 0.28).rotateX(-Math.PI / 2)), 0.3);
    },
    cafe: (f) => {
      const v = f.variant ?? 0;
      shadow(1.9, 1.9);
      rod(0.2, 0.025, 0, 0.013, 0, 'dark', undefined, 0.2, 32);
      rod(0.025, 0.7, 0, 0.37, 0, 'dark');
      rod(0.36, 0.022, 0, 0.735, 0, 'gloss', '#d9d4c8', 0.36, 48);
      put(new THREE.TorusGeometry(0.36, 0.011, 8, 48).rotateX(Math.PI / 2).translate(0, 0.735, 0), 'dark');
      const seat = (r: number, dist: number, twist: number) => at(Math.sin(r) * dist, 0, Math.cos(r) * dist, () => {
        shadow(0.8, 0.8);
        rod(0.2, 0.02, 0, 0.45, 0, 'dark', undefined, 0.2, 28);
        for (const s of [-1, 1]) {
          bar([s * 0.17, 0, 0.18], [s * 0.13, 0.45, 0.12], 0.0085, 'dark');
          bar([s * 0.17, 0, -0.2], [s * 0.15, 0.45, -0.14], 0.0085, 'dark');
          bar([s * 0.15, 0.45, -0.14], [s * 0.17, 0.72, -0.2], 0.0085, 'dark');
        }
        put(new THREE.TorusGeometry(0.17, 0.0085, 8, 22, Math.PI).translate(0, 0.72, -0.2), 'dark');
        for (let i = -2; i <= 2; i++) bar([i * 0.05, 0.45, -0.17], [i * 0.055, 0.72 + Math.sqrt(0.0289 - (i * 0.055) ** 2), -0.2], 0.004, 'dark');
      }, r + Math.PI + twist);
      seat(0.2, 0.66, 0.06);
      seat(2.5, v === 1 ? 0.98 : 0.7, v === 1 ? 0.6 : -0.1);
      if (v !== 2) seat(4.4, 0.72, 0.15);
      at(0, 0.747, 0, () => {
        at(0.17, 0, 0.12, cup, 0.8);
        if (v === 0) { at(-0.13, 0, 0.13, cup, 2); at(0.02, 0, -0.17, newspaper, 1.8); }
        if (v === 1) at(-0.12, 0, -0.04, openBook, 0.6);
        if (v === 2) { at(-0.1, 0, -0.1, () => books(1), 0.4); at(-0.16, 0, 0.13, glasses, 2); }
      });
      if (v === 1) return;
      at(-0.62, 0, -0.62, () => {
        box(0.5, 0.07, 0.5, 0, 0.035, 0, 'matte', '#55524c', 0.02);
        rod(0.022, 2.6, 0, 1.3, 0, 'wood');
        const r = 1.45, top = 2.62, edge = 2.22;
        for (const up of [true, false]) {
          const g = new THREE.ConeGeometry(r, top - edge, 8, 1, true).translate(0, (top + edge) / 2 - (up ? 0 : 0.006), 0).toNonIndexed();
          if (!up) { const p = g.attributes.position; for (let i = 0; i < p.count; i += 3) { const a = [p.getX(i), p.getY(i), p.getZ(i)]; p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)); p.setXYZ(i + 1, a[0], a[1], a[2]); } }
          g.computeVertexNormals();
          put(g, 'cloth', up ? '#d8ccb2' : '#b9ab8e');
        }
        for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832; bar([0, 2.6, 0], [Math.sin(a) * r, edge - 0.01, Math.cos(a) * r], 0.007, 'wood'); }
      }, 0, 0.03);
    },
    'pier-things': (f) => {
      // Left on a bench, whose seat is 0.5 m up
      at(0, 0.56, 0, () => {
        const v = f.variant ?? 0;
        if (v === 0) { at(-0.1, 0, 0, () => box(0.42, 0.07, 0.3, 0, 0.035, 0, 'cloth', '#7f3f32', 0.03), 0.2); at(0.35, 0, 0.08, openBook, -0.4); }
        if (v === 1) { toteBag('#cbbf9f'); at(0.42, 0, 0.05, newspaper, 0.3); }
        if (v === 2) { at(0, 0, 0, () => books(2), 0.3); at(0.3, 0, 0.1, glasses, 0.4); }
      });
    },
    extinguisher: () => {
      box(0.02, 0.34, 0.09, -0.075, 0.62, 0, 'matte', '#d8d4ca');
      rod(0.07, 0.42, 0, 0.58, 0, 'gloss', '#a81f1a', 0.07, 28);
      put(new THREE.SphereGeometry(0.07, 24, 10, 0, 6.2832, 0, Math.PI / 2).translate(0, 0.79, 0), 'gloss', '#a81f1a');
      rod(0.02, 0.07, 0, 0.88, 0, 'dark');
      box(0.03, 0.02, 0.12, 0, 0.93, 0.02, 'dark');
      put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.88, 0.02), new THREE.Vector3(0.02, 0.8, 0.11), new THREE.Vector3(0.03, 0.5, 0.09)]), 10, 0.01, 7), 'dark');
      box(0.072, 0.1, 0.09, 0.03, 0.6, 0, 'matte', '#e8e2d2');
      box(0.008, 0.2, 0.2, -0.084, 1.3, 0, 'gloss', '#a81f1a');
      box(0.006, 0.09, 0.035, -0.078, 1.28, 0, 'matte', '#f2eee4');
      // Hygrograph beside it, as in every climate-controlled room
      box(0.03, 0.11, 0.15, -0.07, 1.5, 0.42, 'matte', '#ece7dc', 0.01);
      box(0.004, 0.045, 0.09, -0.053, 1.505, 0.42, 'gloss', '#3a4a42');
    },
    tapestry: (f) => {
      const w = f.w, h = w * 1.207;
      const g = new THREE.PlaneGeometry(w, h, 40, 8).translate(0, h / 2, 0.12);
      const p = g.attributes.position, uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const down = 1 - p.getY(i) / h;
        p.setZ(i, p.getZ(i) + 0.016 * Math.sin(p.getX(i) * 5.2 + (f.variant ?? 0)) * (0.3 + down) + 0.03 * down);
        uv.setX(i, (uv.getX(i) + (f.variant ?? 0)) / 4);
      }
      g.computeVertexNormals();
      put(g, 'tapestry', '#ffffff', true);
      bar([-w / 2 - 0.12, h + 0.01, 0.12], [w / 2 + 0.12, h + 0.01, 0.12], 0.019, 'wood');
      for (const s of [-1, 1]) { bar([s * w * 0.36, h + 0.01, 0.12], [s * w * 0.36, h + 0.01, -0.2], 0.012, 'brass'); put(new THREE.SphereGeometry(0.03, 14, 10).translate(s * (w / 2 + 0.12), h + 0.01, 0.12), 'brass'); }
      for (let i = 0; i < 58; i++) { const x = -w / 2 + 0.025 + (i * (w - 0.05)) / 57; bar([x, 0.01, 0.15], [x + (rand() - 0.5) * 0.03, -0.13 - rand() * 0.03, 0.15], 0.006, 'cloth', '#b9ab94'); }
    },
    basket: () => {
      shadow(0.75, 0.75);
      const wall = new THREE.LatheGeometry(Array.from({ length: 25 }, (_, i) => new THREE.Vector2(0.17 + 0.03 * Math.sin((i / 24) * 2.4) + (i % 2) * 0.006, i * 0.018)), 40);
      put(wall, 'matte', '#a5865a');
      put(new THREE.TorusGeometry(0.192, 0.014, 8, 40).rotateX(Math.PI / 2).translate(0, 0.435, 0), 'matte', '#8a6d45');
      for (const [x, z, r, c] of [[-0.05, 0.03, 0.3, '#e6dfd0'], [0.07, -0.04, 1.4, '#d9d0bd'], [0.02, 0.08, 2.3, '#efe9dc']] as Array<[number, number, number, string]>) at(x, 0.41, z, () => box(0.22, 0.1, 0.16, 0, 0, 0, 'cloth', c, 0.045), r, 0.2, 0.15);
    },
    pushchair: () => {
      shadow(0.95, 1.3);
      for (const s of [-1, 1]) {
        for (const [z, r] of [[-0.3, 0.13], [0.34, 0.085]]) {
          put(new THREE.TorusGeometry(r - 0.012, 0.014, 10, 32).rotateY(Math.PI / 2).translate(s * 0.25, r, z), 'dark');
          put(new THREE.CylinderGeometry(r * 0.3, r * 0.3, 0.03, 18).rotateZ(Math.PI / 2).translate(s * 0.25, r, z), 'matte', '#b9b4a8');
          for (let k = 0; k < 5; k++) { const a = k * 1.257; bar([s * 0.25, r, z], [s * 0.25, r + Math.sin(a) * (r - 0.02), z + Math.cos(a) * (r - 0.02)], 0.004, 'matte', '#b9b4a8'); }
          foot(s * 0.25, z, 0.09);
        }
        bar([s * 0.23, 0.13, -0.3], [s * 0.22, 0.52, 0.06], 0.012, 'matte', '#2b2d30');
        bar([s * 0.23, 0.09, 0.34], [s * 0.22, 0.62, -0.1], 0.012, 'matte', '#2b2d30');
        bar([s * 0.22, 0.62, -0.1], [s * 0.22, 1.02, -0.46], 0.012, 'matte', '#2b2d30');
      }
      bar([-0.22, 1.02, -0.46], [0.22, 1.02, -0.46], 0.017, 'matte', '#6b4630');
      at(0, 0.5, 0.04, () => box(0.4, 0.07, 0.34, 0, 0, 0, 'cloth', '#4c5a55', 0.03), 0, 0.08);
      at(0, 0.7, -0.16, () => box(0.4, 0.44, 0.06, 0, 0, 0, 'cloth', '#4c5a55', 0.03), 0, -0.42);
      bar([-0.21, 0.72, 0.14], [0.21, 0.72, 0.14], 0.016, 'matte', '#6b4630');
      // Hood, half open
      const hood = new THREE.SphereGeometry(0.27, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(0.82, 0.8, 1).rotateX(-0.75).translate(0, 0.86, -0.2);
      const under = hood.clone().scale(0.985, 0.985, 0.985).translate(0, 0.012, 0);
      const ix = under.index!;
      for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
      under.computeVertexNormals();
      put(hood, 'cloth', '#4c5a55'); put(under, 'cloth', '#38423f');
      box(0.38, 0.12, 0.42, 0, 0.24, 0, 'cloth', '#33393a', 0.04);
      at(0.02, 0.53, 0.1, () => { box(0.36, 0.05, 0.26, 0, 0.03, 0, 'cloth', '#d3b98a', 0.024); box(0.34, 0.2, 0.02, 0, -0.05, 0.15, 'cloth', '#d3b98a', 0.009); });
      at(0, 0.6, 0.02, () => { put(new THREE.SphereGeometry(0.055, 18, 12).translate(0, 0.06, 0), 'cloth', '#a87f56'); put(new THREE.SphereGeometry(0.043, 18, 12).translate(0, 0.145, 0.01), 'cloth', '#a87f56'); for (const s of [-1, 1]) put(new THREE.SphereGeometry(0.016, 10, 8).translate(s * 0.032, 0.182, 0.005), 'cloth', '#8b6541'); });
    },
    'kids-table': () => {
      shadow(1.3, 1.3);
      rod(0.46, 0.035, 0, 0.46, 0, 'wood', undefined, 0.46, 48);
      for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.78; bar([Math.cos(a) * 0.37, 0, Math.sin(a) * 0.37], [Math.cos(a) * 0.3, 0.45, Math.sin(a) * 0.3], 0.018, 'wood'); foot(Math.cos(a) * 0.37, Math.sin(a) * 0.37, 0.08); }
      const small = (x: number, z: number, color: string) => at(x, 0, z, () => {
        shadow(0.48, 0.48);
        for (let i = 0; i < 3; i++) { const a = i * 2.094 + x; bar([Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13], [Math.cos(a) * 0.08, 0.27, Math.sin(a) * 0.08], 0.012, 'wood'); }
        rod(0.14, 0.03, 0, 0.285, 0, 'gloss', color, 0.14, 28);
      });
      small(0.62, 0.2, '#b5533a'); small(-0.38, 0.6, '#c9a24a'); small(-0.7, -0.32, '#4f6f73'); small(0.3, -0.66, '#7c8b62');
      const tones = ['#b5402f', '#d8a53a', '#2f6e8f', '#4f8a4d', '#6b4a86', '#d9772f'];
      at(0, 0.478, 0, () => {
        // Drawings in the making: a sun, a mountain, a house
        const page = (x: number, z: number, r: number, k: number) => at(x, 0.001 + k * 0.0006, z, () => {
          const flatShape = (g: THREE.BufferGeometry, color: string, y: number) => put(g.rotateX(-Math.PI / 2).translate(0, y, 0), 'matte', color);
          flatShape(new THREE.PlaneGeometry(0.3, 0.21), '#f0eadc', 0.0005);
          if (k === 0) { flatShape(new THREE.CircleGeometry(0.03, 18).translate(0.08, 0.05, 0), '#d8a53a', 0.0015); flatShape(new THREE.CircleGeometry(0.09, 3, Math.PI / 6).translate(-0.05, -0.05, 0), '#2f6e8f', 0.0015); }
          if (k === 1) { flatShape(new THREE.PlaneGeometry(0.09, 0.07).translate(0, -0.03, 0), '#b5402f', 0.0015); flatShape(new THREE.CircleGeometry(0.065, 3, Math.PI / 6).translate(0, 0.03, 0), '#6b4a30', 0.0015); }
          if (k === 2) for (let i = 0; i < 5; i++) flatShape(new THREE.RingGeometry(0.035 + i * 0.012, 0.045 + i * 0.012, 24, 1, 0, Math.PI).translate(0, -0.05, 0), tones[i], 0.0015);
        }, r);
        page(0.2, 0.12, 0.5, 0); page(-0.14, 0.2, -0.3, 1); page(-0.12, -0.2, 2.5, 2);
        put(new THREE.CylinderGeometry(0.04, 0.036, 0.09, 20, 1, true).translate(0.1, 0.045, -0.12), 'gloss', '#d9d4c8');
        for (let i = 0; i < 7; i++) { const a = i * 0.9; bar([0.1 + Math.cos(a) * 0.012, 0.004, -0.12 + Math.sin(a) * 0.012], [0.1 + Math.cos(a) * 0.045, 0.15 + (i % 3) * 0.012, -0.12 + Math.sin(a) * 0.045], 0.0045, 'matte', tones[i % 6]); }
        for (let i = 0; i < 6; i++) { const a = rand() * 6.28, r = 0.1 + rand() * 0.25, d = rand() * 3; bar([Math.cos(a) * r, 0.007, Math.sin(a) * r], [Math.cos(a) * r + Math.cos(d) * 0.1, 0.007, Math.sin(a) * r + Math.sin(d) * 0.1], 0.005, 'matte', tones[i]); }
      });
      // One pencil and one sheet have gone over the edge
      bar([0.86, 0.007, -0.3], [0.94, 0.007, -0.36], 0.005, 'matte', tones[2]);
      at(-0.2, 0.026, -0.98, () => put(new THREE.PlaneGeometry(0.3, 0.21).rotateX(-Math.PI / 2), 'matte', '#efe8d8'), 0.7);
    },
    leaflets: () => {
      shadow(0.95, 0.8);
      box(0.5, 0.03, 0.4, 0, 0.015, 0, 'dark', undefined, 0.008);
      box(0.46, 1.25, 0.03, 0, 0.64, -0.12, 'wood', undefined, 0.006);
      for (let k = 0; k < 4; k++) at(0, 0.3 + k * 0.27, -0.09, () => {
        box(0.46, 0.012, 0.075, 0, 0, 0.035, 'brass'); box(0.46, 0.05, 0.006, 0, 0.025, 0.072, 'brass');
        for (let c = 0; c < 4; c++) {
          const n = 1 + Math.floor(rand() * 4), color = COVERS[(k * 2 + c) % COVERS.length];
          for (let j = 0; j < n; j++) at(-0.165 + c * 0.11, 0.008, 0.012 + j * 0.011, () => { box(0.095, 0.2 - (j === n - 1 && c % 3 === 1 ? 0.012 : 0), 0.004, 0, 0.1, 0, 'matte', color); if (j === n - 1) box(0.06, 0.012, 0.001, -0.008, 0.16, 0.0026, 'matte', '#efe6d2'); }, 0, -0.1, (rand() - 0.5) * 0.05);
        }
      });
    },
    'cafe-bar': () => {
      const green = '#66746a', V = (p: number[][]) => p.map(([x, y]) => new THREE.Vector2(x, y));
      shadow(4.6, 3.0); shadow(3.6, 1.2);
      // Counter towards the lake: boards on a dark plinth, an oak top, a brass rail for the feet
      at(0, 0, 0.45, () => {
        box(3.1, 0.1, 0.5, 0, 0.05, 0, 'dark');
        box(3.2, 0.9, 0.52, 0, 0.55, 0, 'matte', '#525e56');
        for (let i = 0; i < 27; i++) box(0.108, 0.86, 0.02, -1.547 + i * 0.119, 0.55, 0.268, 'matte', i % 4 === 1 ? '#6d7b70' : i % 3 ? green : '#606e64', 0.004);
        for (const s of [-1, 1]) for (let i = 0; i < 4; i++) box(0.02, 0.86, 0.118, s * 1.608, 0.55, -0.19 + i * 0.127, 'matte', green, 0.004);
        box(3.36, 0.045, 0.66, 0, 1.023, 0, 'wood', undefined, 0.01);
        bar([-1.5, 0.2, 0.4], [1.5, 0.2, 0.4], 0.016, 'brass');
        for (const x of [-1.3, 0, 1.3]) bar([x, 0.2, 0.4], [x, 0.2, 0.27], 0.009, 'brass');
      });
      // Back wall with shelves, sides, and a roof that throws the rain towards the lake
      box(3.5, 2.6, 0.05, 0, 1.3, -0.96, 'matte', '#566259');
      for (let i = 0; i < 28; i++) box(0.12, 2.55, 0.016, -1.688 + i * 0.125, 1.3, -0.93, 'matte', i % 3 ? '#6f7d73' : '#68766c', 0.004);
      for (const s of [-1, 1]) {
        box(0.09, 2.72, 0.09, s * 1.78, 1.36, -0.9, 'wood'); box(0.09, 2.5, 0.09, s * 1.78, 1.25, 1.06, 'wood');
        bar([s * 1.78, 2.05, 1.06], [s * 1.78, 2.48, 0.62], 0.028, 'wood');
      }
      const slope = Math.atan2(0.2, 2.3);
      at(0, 2.63, 0.09, () => {
        box(3.9, 0.05, 2.36, 0, 0.03, 0, 'wood');
        box(3.96, 0.022, 2.42, 0, 0.068, 0, 'dark');
        for (let i = 0; i < 9; i++) box(0.018, 0.03, 2.42, -1.92 + i * 0.48, 0.09, 0, 'dark');
        for (const x of [-1.2, 0, 1.2]) box(0.07, 0.1, 2.2, x, -0.045, 0, 'wood');
      }, 0, slope);
      box(3.7, 0.28, 0.03, 0, 2.37, 1.12, 'matte', '#4a564e');
      // Two enamel lamps shifted clear of the chalkboard menu and raised slightly
      for (const x of [-0.28, 0.78]) {
        bar([x, 2.12, 0.3], [x, 2.62, 0.3], 0.004, 'dark');
        put(new THREE.CylinderGeometry(0.035, 0.15, 0.13, 32, 1, true).translate(x, 2.07, 0.3), 'gloss', '#4a564e');
        put(new THREE.CylinderGeometry(0.032, 0.146, 0.126, 32, 1, true).translate(x, 2.068, 0.3), 'shade');
        put(new THREE.SphereGeometry(0.036, 16, 12).translate(x, 2.03, 0.3), 'shade');
        flat(2.0, 1.1, x, 1.048, 0.42, 'glow'); flat(1.2, 0.8, x, 1.05, 0.42, 'glow'); flat(2.8, 1.0, x, 0.924, -0.68, 'glow'); flat(2.6, 2.2, x, 0.03, 1.5, 'glow');
        put(new THREE.PlaneGeometry(2.4, 2.0).translate(x, 1.5, -0.915), 'glow', '#ffffff', true);
      }
      // Back counter: machine, grinder, beans
      box(3.3, 0.86, 0.5, 0, 0.45, -0.68, 'matte', '#525e56'); box(3.36, 0.04, 0.54, 0, 0.9, -0.67, 'wood', undefined, 0.008);
      at(0.42, 0.92, -0.72, () => {
        for (const x of [-0.3, 0.3]) for (const z of [-0.13, 0.17]) rod(0.018, 0.04, x, 0.02, z, 'dark');
        box(0.74, 0.06, 0.44, 0, 0.065, 0.02, 'gloss', '#c8c8c2', 0.02); // drip tray
        for (let i = 0; i < 17; i++) box(0.009, 0.006, 0.16, -0.32 + i * 0.04, 0.098, 0.13, 'dark');
        box(0.74, 0.32, 0.2, 0, 0.24, -0.12, 'gloss', '#94473b', 0.03);
        box(0.78, 0.2, 0.44, 0, 0.42, 0, 'gloss', '#94473b', 0.045);
        box(0.6, 0.035, 0.012, 0, 0.42, 0.222, 'brass', undefined, 0.004);
        for (const x of [-0.2, 0, 0.2]) {
          rod(0.036, 0.07, x, 0.29, 0.15, 'gloss', '#d2d2cc', 0.036, 24); rod(0.04, 0.03, x, 0.25, 0.15, 'gloss', '#9b9b95', 0.04, 24);
          if (x < 0.1) { bar([x, 0.245, 0.17], [x + 0.03, 0.228, 0.31], 0.012, 'dark'); bar([x, 0.235, 0.15], [x, 0.2, 0.17], 0.006, 'gloss', '#d2d2cc'); }
        }
        for (const s of [-1, 1]) { bar([s * 0.34, 0.36, 0.2], [s * 0.36, 0.13, 0.24], 0.006, 'gloss', '#d2d2cc'); put(new THREE.SphereGeometry(0.022, 14, 10).translate(s * 0.34, 0.45, 0.235), 'dark'); }
        put(new THREE.CylinderGeometry(0.038, 0.038, 0.012, 24).rotateX(Math.PI / 2).translate(-0.05, 0.335, 0.226), 'gloss', '#efece2');
        for (let i = 0; i < 10; i++) at(-0.29 + (i % 5) * 0.145, 0.522 + Math.floor(i / 5) * 0.05, -0.03, cup, i * 1.3);
        for (const [a, b] of [[[-0.37, 0.57, -0.2], [0.37, 0.57, -0.2]], [[-0.37, 0.57, 0.2], [0.37, 0.57, 0.2]]]) bar(a as [number, number, number], b as [number, number, number], 0.007, 'brass');
      });
      at(1.1, 0.92, -0.72, () => {
        box(0.17, 0.3, 0.24, 0, 0.15, 0, 'gloss', '#2a2c2e', 0.025); rod(0.03, 0.05, 0, 0.19, 0.13, 'dark');
        put(new THREE.LatheGeometry(V([[0.05, 0], [0.055, 0.02], [0.1, 0.13], [0.1, 0.2], [0.07, 0.215], [0, 0.22]]), 28).translate(0, 0.3, 0), 'gloss', '#4a2f1c');
      });
      for (let i = 0; i < 3; i++) at(1.38 + (i % 2) * 0.09, 0.92, -0.62 - i * 0.09, () => box(0.08, 0.2, 0.06, 0, 0.1, 0, 'matte', ['#c9b48a', '#8a4a32', '#c9b48a'][i], 0.008), i * 0.5);
      // Shelves above, filled the way one fills them
      for (const y of [1.62, 1.98]) {
        box(1.8, 0.03, 0.2, 0.72, y, -0.82, 'wood', undefined, 0.004);
        for (const x of [0.05, 1.4]) box(0.02, 0.1, 0.14, x, y - 0.06, -0.84, 'brass');
      }
      for (let i = 0; i < 9; i++) { const x = -0.1 + i * 0.105; if (i !== 5) for (let k = 0; k < (i % 3 ? 2 : 3); k++) put(new THREE.LatheGeometry(V([[0, 0], [0.028, 0], [0.036, 0.075], [0.033, 0.075], [0.026, 0.006], [0, 0.006]]), 18).translate(x, 1.636 + k * 0.022, -0.8 + (i % 2) * 0.02), 'gloss', i % 4 === 2 ? '#8ea39a' : '#ece6da'); }
      for (const [x, c, h] of [[1.0, '#2f4a3a', 1], [1.09, '#7a5a30', 0.94], [1.19, '#c9c3b2', 1.05], [1.3, '#5c1f24', 0.97], [1.44, '#2f4a3a', 1.02]] as Array<[number, string, number]>)
        put(new THREE.LatheGeometry(V([[0, 0], [0.036, 0], [0.037, 0.17], [0.014, 0.23], [0.014, 0.29], [0, 0.29]]), 20).scale(1, h, 1).translate(x, 1.636, -0.82), 'gloss', c);
      for (let i = 0; i < 6; i++) { const x = -0.05 + i * 0.2 + (i % 2) * 0.03; if (i === 3) { at(x, 1.996, -0.82, () => bowl('#8a8f86')); continue; } rod(0.05, 0.13, x, 2.06, -0.82, 'gloss', ['#e2d6bd', '#4a2f1c', '#c08a4a', '', '#e2d6bd', '#7d2f28'][i], 0.05, 22); rod(0.053, 0.022, x, 2.135, -0.82, 'wood', undefined, 0.053, 22); }
      // On the counter: cake under glass, sugar, napkins, a jug of water, the tip jar
      at(-0.95, 1.046, 0.42, () => {
        shadow(0.42, 0.42);
        rod(0.17, 0.014, 0, 0.09, 0, 'gloss', '#ece6da', 0.17, 40); rod(0.03, 0.085, 0, 0.042, 0, 'gloss', '#ece6da', 0.05, 24);
        const cake = (from: number, sweep: number, r: number, y: number, h: number, c: string) => put(new THREE.CylinderGeometry(r, r, h, 40, 1, false, from, sweep).translate(0, y, 0), 'matte', c);
        cake(0, 4.6, 0.135, 0.12, 0.046, '#a8703c'); cake(0, 4.6, 0.136, 0.147, 0.012, '#6d3f1f');
        for (const a of [0, 4.6]) at(0, 0.125, 0, () => box(0.132, 0.05, 0.002, 0, 0, 0.0675 * 0, 'matte', '#c79257'), 0);
        for (let i = 0; i < 9; i++) put(new THREE.SphereGeometry(0.011, 10, 8).translate(Math.sin(0.25 + i * 0.5) * 0.112, 0.158, Math.cos(0.25 + i * 0.5) * 0.112), 'matte', '#8a5a30');
        for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832; bar([Math.sin(a) * 0.155, 0.1, Math.cos(a) * 0.155], [Math.sin(a) * 0.155, 0.103, Math.cos(a) * 0.155], 0.003, 'brass'); }
      });
      at(-0.52, 1.046, 0.5, () => { for (let i = 0; i < 5; i++) at(((i * 7) % 5) * 0.006, 0.012 + i * 0.013, 0, () => box(0.13, 0.012, 0.13, 0, 0, 0, 'cloth', i % 2 ? '#e6dfd0' : '#d9d0bd', 0.004), i * 0.07); });
      at(-0.28, 1.046, 0.58, () => { rod(0.036, 0.085, 0, 0.043, 0, 'gloss', '#f0ebdf', 0.036, 22); rod(0.038, 0.02, 0, 0.095, 0, 'dark', undefined, 0.02, 22); });
      at(1.28, 1.046, 0.52, () => { rod(0.05, 0.12, 0, 0.06, 0, 'gloss', '#b9c6bd', 0.05, 26); for (let i = 0; i < 7; i++) put(new THREE.CylinderGeometry(0.012, 0.012, 0.002, 14).translate(Math.sin(i * 2.4) * 0.03, 0.122 + (i % 3) * 0.002, Math.cos(i * 2.4) * 0.03), 'brass'); });
      at(-1.4, 1.046, 0.48, () => put(new THREE.LatheGeometry(V([[0, 0], [0.055, 0], [0.075, 0.07], [0.07, 0.14], [0.04, 0.2], [0.045, 0.24], [0.04, 0.24], [0.035, 0.2], [0, 0.17]]), 28), 'gloss', '#a9c0bd'));
      // A tea towel over the edge, a bin, two crates of bottles behind the counter
      at(1.62, 1.02, 0.3, () => drape(0.26, 0.3, 0.2, '#c8c2b0', 0.05, 2), Math.PI / 2);
      at(-1.25, 0, -0.25, () => box(0.4, 0.28, 0.3, 0, 0.14, 0, 'matte', '#8b6a40', 0.01));
    },
    'bar-cart': () => {
      shadow(1.6, 1.0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        put(new THREE.CylinderGeometry(0.05, 0.05, 0.025, 18).rotateZ(Math.PI / 2).translate(sx * 0.44, 0.05, sz * 0.2), 'dark');
        rod(0.011, 0.86, sx * 0.44, 0.5, sz * 0.2, 'dark');
      }
      for (const y of [0.22, 0.88]) { box(0.94, 0.025, 0.46, 0, y, 0, 'wood', undefined, 0.006); for (const sz of [-1, 1]) bar([-0.44, y + 0.07, sz * 0.22], [0.44, y + 0.07, sz * 0.22], 0.006, 'dark'); }
      at(-0.28, 0.893, 0, () => { for (let i = 0; i < 6; i++) at((i % 2) * 0.1, Math.floor(i / 2) * 0.05, 0, cup, i); });
      for (const [x, z, c] of [[0.02, -0.08, '#2f4a3a'], [0.12, -0.05, '#7a5a30'], [0.2, -0.1, '#c9c3b2']] as Array<[number, number, string]>) put(new THREE.LatheGeometry([[0, 0], [0.036, 0], [0.037, 0.18], [0.014, 0.23], [0.014, 0.3], [0, 0.3]].map(([a, b]) => new THREE.Vector2(a, b)), 22).translate(x, 0.893, z), 'gloss', c);
      at(0.3, 0.893, 0.05, () => { box(0.2, 0.03, 0.2, 0, 0.015, 0, 'cloth', '#e6dfd0', 0.01); box(0.19, 0.03, 0.19, 0.005, 0.046, 0, 'cloth', '#d9d0bd', 0.01); });
      box(0.34, 0.2, 0.3, -0.22, 0.335, 0, 'matte', '#8b6a40', 0.01);
      at(0.2, 0.233, 0, () => bowl('#8a8f86'));
    },
    pot: (f) => {
      const v = (f.variant ?? 0) % 4;
      shadow(0.9, 0.9);
      const both = (g: THREE.BufferGeometry, color: string) => {
        g.computeVertexNormals();
        const back = g.clone(), ix = back.index!;
        for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
        back.computeVertexNormals();
        put(g, 'matte', color); put(back, 'matte', color);
      };
      const tall = v % 2 ? 0.34 : 0.46;
      const profile = v % 2 ? [[0, 0], [0.17, 0], [0.24, 0.1], [0.25, 0.24], [0.22, tall], [0.205, tall], [0.2, tall - 0.05]] : [[0, 0], [0.16, 0], [0.225, tall - 0.06], [0.24, tall - 0.06], [0.24, tall], [0.215, tall], [0.21, tall - 0.05]];
      put(new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), 40), 'matte', ['#a5603f', '#3a3d3f', '#8a8173', '#6f7c78'][v]);
      put(new THREE.CircleGeometry(0.21, 28).rotateX(-Math.PI / 2).translate(0, tall - 0.05, 0), 'matte', '#2c2119');
      if (v % 2) {
        // Mother-in-law's tongue: stiff blades with a slight twist
        for (let i = 0; i < 17; i++) {
          const a = i * 2.4, r = 0.03 + 0.024 * Math.sqrt(i) * 1.3, h = 0.5 + rand() * 0.5, lean = 0.05 + r * 0.9, twist = rand() * 2;
          const g = new THREE.PlaneGeometry(1, 1, 2, 9), p = g.attributes.position;
          for (let k = 0; k < p.count; k++) {
            const t = p.getY(k) + 0.5, u = p.getX(k) * 2, w = 0.034 * Math.sin(Math.min(1, t * 1.25 + 0.42) * Math.PI * 0.5) * Math.min(1, (1 - t) * 4.5), b = a + twist * t + 1.57;
            const out = r + lean * t * t;
            p.setXYZ(k, Math.cos(a) * out + Math.cos(b) * u * w, tall - 0.06 + t * h, Math.sin(a) * out + Math.sin(b) * u * w + Math.abs(u) * 0.008);
          }
          both(g, ['#4c6844', '#5d7a4d', '#3f5a40'][i % 3]);
        }
      } else {
        // A young fig: three stems, large leathery leaves
        for (let s = 0; s < 3; s++) {
          const a = s * 2.1 + 0.4, h = 0.9 + s * 0.22, lean = 0.1 + s * 0.04;
          const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(Math.cos(a) * 0.05, tall - 0.06, Math.sin(a) * 0.05), new THREE.Vector3(Math.cos(a) * 0.07, tall + h * 0.5, Math.sin(a) * 0.07), new THREE.Vector3(Math.cos(a) * lean, tall + h, Math.sin(a) * lean));
          put(new THREE.TubeGeometry(curve, 8, 0.009, 7), 'matte', '#5b4a35');
          const leaves = 12 + s * 2;
          for (let i = 0; i < leaves; i++) {
            const t = 0.28 + (0.72 * i) / (leaves - 1), at0 = curve.getPoint(t), dir = i * 2.4 + s, len = 0.27 - 0.11 * t + rand() * 0.04, rise = -0.1 + 0.75 * t;
            const g = new THREE.PlaneGeometry(1, 1, 4, 7), p = g.attributes.position;
            for (let k = 0; k < p.count; k++) {
              const l = p.getY(k) + 0.5, u = p.getX(k) * 2, w = len * 0.36 * Math.sin(Math.PI * Math.pow(l, 0.8)) + 0.002, out = 0.02 + l * len;
              const y = Math.sin(rise) * out - 0.3 * out * out * 4 * (1 - t * 0.5) + Math.abs(u) * w * 0.35 + Math.sin(l * 9) * u * u * 0.006;
              p.setXYZ(k, at0.x + Math.cos(dir) * out * Math.cos(rise) - Math.sin(dir) * u * w, at0.y + y, at0.z + Math.sin(dir) * out * Math.cos(rise) + Math.cos(dir) * u * w);
            }
            both(g, ['#3f5f3a', '#4d7043', '#35523a', '#5c7d4a'][(i + s) % 4]);
          }
        }
      }
    },
    archive: (f) => {
      const w = 2.1, h = 2.15, d = 0.4;
      shadow(w + 0.5, d + 0.8);
      for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) box(0.035, h, 0.035, sx * (w / 2 - 0.018), h / 2, sz * (d / 2 - 0.018), 'dark');
      for (let k = 0; k < 5; k++) {
        const y = 0.12 + k * 0.49;
        box(w, 0.025, d, 0, y, 0, 'wood');
        if (k === 4) continue;
        let x = -w / 2 + 0.07;
        while (x < w / 2 - 0.2) {
          if (Math.abs(x + 0.08) < 0.1) { x += 0.17; continue; }
          const kind = rand();
          if (kind < 0.5) { // archive box, label to the front
            const bw = 0.13 + rand() * 0.03, bh = 0.31 + rand() * 0.02;
            box(bw, bh, 0.29, x + bw / 2, y + 0.013 + bh / 2, 0.02, 'matte', ['#8c8069', '#6f7468', '#a3977e', '#5d5548'][Math.floor(rand() * 4)], 0.004);
            box(0.06, 0.08, 0.003, x + bw / 2, y + 0.23, 0.167, 'matte', '#efe8d8');
            rod(0.009, 0.004, x + bw / 2, y + 0.08, 0.166, 'brass');
            x += bw + 0.008;
          } else if (kind < 0.72) { // a run of bound volumes
            for (let b = 0; b < 5; b++) { const bw = 0.025 + rand() * 0.025, bh = 0.23 + rand() * 0.1; box(bw, bh, 0.2, x + bw / 2, y + 0.013 + bh / 2, 0.03, 'matte', COVERS[Math.floor(rand() * COVERS.length)], 0.003); x += bw + 0.002; }
          } else if (kind < 0.86) { // rolled plans
            for (let r = 0; r < 5; r++) put(new THREE.CylinderGeometry(0.026, 0.026, 0.36, 14).rotateX(Math.PI / 2).translate(x + 0.04 + (r % 3) * 0.054 + (r > 2 ? 0.027 : 0), y + 0.04 + (r > 2 ? 0.046 : 0), 0), 'matte', r % 2 ? '#dcd2bb' : '#cbbf9f');
            x += 0.21;
          } else { at(x + 0.12, y + 0.013, 0.02, () => ((f.variant ?? 0) % 2 ? bowl('#7d5a34') : books(4)), 0.2); x += 0.32; }
        }
      }
      at(-0.55, h - 0.02, 0, () => box(0.5, 0.26, 0.32, 0, 0.13, 0, 'matte', '#8b6a40', 0.006));
      at(0.45, h - 0.02, 0.02, () => vase('#5d4634'));
    },
    lockers: () => {
      const cols = 6, rows = 4, cw = 0.45, ch = 0.44;
      shadow(3.1, 1.1);
      box(cols * cw + 0.04, 0.08, 0.42, 0, 0.04, 0, 'dark');
      box(cols * cw + 0.03, rows * ch + 0.03, 0.44, 0, 0.09 + (rows * ch) / 2, -0.01, 'matte', '#33403f');
      box(cols * cw + 0.08, 0.03, 0.5, 0, 0.12 + rows * ch, 0, 'wood');
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
        const x = (c - (cols - 1) / 2) * cw, y = 0.095 + (r + 0.5) * ch, n = c * rows + r;
        if (n === 9) { // left open, a bag inside
          box(cw - 0.05, ch - 0.05, 0.004, x, y, 0.212, 'dark');
          at(x - cw / 2 + 0.01, y, 0.215, () => { box(cw - 0.012, ch - 0.012, 0.018, cw / 2, 0, 0, 'matte', '#5d6f66', 0.004); box(0.03, 0.05, 0.02, cw - 0.06, 0, 0.012, 'brass', undefined, 0.004); }, -1.9);
          box(0.26, 0.24, 0.05, x + 0.02, y - 0.07, 0.2, 'cloth', '#8a4f35', 0.03);
          continue;
        }
        box(cw - 0.012, ch - 0.012, 0.018, x, y, 0.219, 'matte', n % 7 === 3 ? '#6b7d74' : '#5d6f66', 0.004);
        box(0.05, 0.035, 0.003, x, y + 0.13, 0.2295, 'matte', '#e8e2d2');
        put(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 16).rotateX(Math.PI / 2).translate(x + 0.16, y, 0.232), 'brass');
        if ((n * 7) % 5 > 1) { bar([x + 0.16, y, 0.242], [x + 0.16, y - 0.055, 0.245], 0.002, 'brass'); box(0.024, 0.038, 0.004, x + 0.16, y - 0.07, 0.246, 'matte', '#a3392c', 0.002); }
        for (let k = -1; k <= 1; k++) box(0.09, 0.005, 0.002, x, y - 0.13 - k * 0.018, 0.2285, 'dark');
      }
      at(-0.8, 0.135 + rows * ch, 0, () => box(0.4, 0.16, 0.28, 0, 0.08, 0, 'cloth', '#6d7059', 0.05), 0.3);
      at(0.55, 0.135 + rows * ch, 0.02, () => { rod(0.115, 0.1, 0, 0.05, 0, 'cloth', '#c9bda4', 0.1, 28); rod(0.17, 0.008, 0, 0.004, 0, 'cloth', '#c9bda4', 0.17, 32); }, 0);
    },
    'guide-board': () => {
      box(2.3, 1.5, 0.03, 0, 0.75, 0, 'dark', undefined, 0.004);
      const g = new THREE.PlaneGeometry(2.26, 1.46).translate(0, 0.75, 0.017);
      put(g, 'guide', '#ffffff', true);
      for (const s of [-1, 1]) for (const y of [0.06, 1.44]) put(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 16).rotateX(Math.PI / 2).translate(s * 1.09, y, 0.02), 'brass');
    },
    // The way down to the open storage; its twin is in depot-spec.ts
    lift: () => {
      for (const s of [-1, 1]) box(0.16, 2.44, 0.1, s * 0.74, 1.22, 0.04, 'brass', undefined, 0.006);
      box(1.64, 0.18, 0.1, 0, 2.35, 0.04, 'brass', undefined, 0.006);
      box(1.32, 2.26, 0.02, 0, 1.13, 0.0, 'dark');
      for (const s of [-1, 1]) box(0.652, 2.24, 0.03, s * 0.33, 1.13, 0.012, 'brass', undefined, 0.003);
      box(1.32, 0.012, 0.09, 0, 0.012, 0.045, 'dark');
      put(new THREE.PlaneGeometry(1.5, 0.375).translate(0, 2.68, 0.022), 'lift', '#ffffff', true);
      box(1.54, 0.415, 0.02, 0, 2.68, 0.01, 'dark');
      box(0.1, 0.2, 0.024, -1.02, 1.14, 0.012, 'brass', undefined, 0.006);
      put(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 24).rotateX(Math.PI / 2).translate(-1.02, 1.12, 0.03), 'shade');
    },
    'desk-chair': () => {
      shadow(0.95, 0.95);
      for (let i = 0; i < 5; i++) { const a = i * 1.257; bar([0, 0.09, 0], [Math.cos(a) * 0.28, 0.055, Math.sin(a) * 0.28], 0.015, 'dark'); put(new THREE.SphereGeometry(0.028, 12, 8).translate(Math.cos(a) * 0.28, 0.028, Math.sin(a) * 0.28), 'dark'); }
      rod(0.024, 0.36, 0, 0.27, 0, 'dark');
      box(0.48, 0.07, 0.46, 0, 0.485, 0, 'cloth', '#6b4630', 0.03);
      at(0, 0.82, -0.24, () => box(0.43, 0.46, 0.05, 0, 0, 0, 'cloth', '#6b4630', 0.024), 0, -0.13);
      bar([0, 0.44, -0.18], [0, 0.72, -0.28], 0.014, 'dark');
      at(0, 1.05, -0.275, () => drape(0.42, 0.2, 0.3, '#3b4652', 0.1, 2), 0, -0.1);
    },
    'exit-sign': () => {
      box(0.05, 0.22, 0.5, 0, 0, 0, 'matte', '#e4e0d6', 0.01);
      for (const s of [-1, 1]) {
        at(s * 0.027, 0, 0, () => print('exit', new THREE.PlaneGeometry(0.46, 0.184)), s * Math.PI / 2);
        rod(0.005, 0.6, 0, 0.4, s * 0.17, 'dark');
      }
    },
  };

  for (const f of FURNITURE) {
    if (f.kind === 'tree' || f.kind === 'plant') continue;
    const make = MAKE[f.kind];
    room = f.wing;
    at(f.x, f.y, f.z, () => make(f), f.rot);
  }

  // ── Fine detail: what every real wall and floor carries ─────────────────────
  const socket = () => {
    box(0.15, 0.085, 0.012, 0, 0, 0.006, 'matte', '#efeae0', 0.004);
    for (const sx of [-0.036, 0.036]) {
      put(new THREE.CylinderGeometry(0.025, 0.025, 0.004, 6).rotateX(Math.PI / 2).translate(sx, 0, 0.0125), 'matte', '#d9d3c6');
      for (const [hx, hy] of [[-0.01, 0], [0.01, 0], [0, 0.007]]) put(new THREE.CircleGeometry(0.0028, 8).translate(sx + hx, hy, 0.0152), 'dark');
    }
  };
  const camera = () => {
    box(0.09, 0.05, 0.1, 0, 0.03, 0.05, 'matte', '#e4e0d8', 0.012);
    put(new THREE.SphereGeometry(0.05, 20, 10, 0, 6.2832, Math.PI / 2, Math.PI / 2).translate(0, 0.006, 0.055), 'gloss', '#15171a');
  };
  /** The foot of a wall, seen into the room (+z): dust in the corner, knocks above the skirting, air slot, sockets, a cord before the pictures. */
  const wallFoot = (length: number, cord: boolean) => {
    const strip = (w: number, h: number) => {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * w) / 4);
      return g;
    };
    put(strip(length, 0.75).rotateX(-Math.PI / 2).translate(0, 0.0135, 0.375), 'grime', '#ffffff', true);
    put(strip(length, 0.6).translate(0, 0.44, 0.004), 'wallgrime', '#ffffff', true);
    if (!cord) return;
    box(length - 2.4, 0.004, 0.085, 0, 0.013, 0.3, 'grille');
    for (const z of [0.252, 0.348]) box(length - 2.4, 0.006, 0.01, 0, 0.013, z, 'dark');
    for (const x of [-0.36, -0.07, 0.29]) at(length * x, 0.3, 0, socket);
    for (const x of [-0.46, 0.46]) at(length * x, 4.32, 0, camera);
    const bays = Math.round((length - 5) / 2.4), step = (length - 5) / bays;
    for (let i = 0; i <= bays; i++) {
      const x = -length / 2 + 2.5 + i * step;
      rod(0.055, 0.012, x, 0.02, 0.78, 'dark', undefined, 0.055, 20);
      rod(0.0055, 0.42, x, 0.23, 0.78, 'dark');
      put(new THREE.SphereGeometry(0.01, 10, 8).translate(x, 0.44, 0.78), 'brass');
      if (i < bays) put(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, 0.43, 0.78), new THREE.Vector3(x + step / 2, 0.408, 0.78), new THREE.Vector3(x + step, 0.43, 0.78)), 8, 0.0028, 5), 'dark');
    }
  };
  const wear = (w: number, d: number, x: number, z: number) => put(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.0125, z), room === 'oneiric' ? 'wear-dark' : 'wear');
  const detector = () => {
    rod(0.055, 0.03, 0, -0.015, 0, 'matte', '#ece8df', 0.05, 24);
    rod(0.03, 0.022, 0, -0.04, 0, 'matte', '#d8d4ca', 0.034, 20);
  };
  for (const s of [-1, 1]) {
    room = s < 0 ? 'helvetia' : 'oneiric';
    for (const y of [0, 5.6]) {
      at(s * 36, y, 0, () => {
        wear(35.5, 15, 0, -20.5);
        wear(35.5, 13, 0, 7.5);
        wear(12, 14, 12, -6);
        wear(12, 14, -12, -6);
        for (const x of [-15, -5, 5, 15]) for (const z of [-24.5, 11]) at(x, y ? 5.99 : 5.20, z, detector);
      });
      at(s * 36, y, 13.76, () => wallFoot(35.5, true), Math.PI);
      at(s * 36, y, -27.76, () => wallFoot(35.5, true));
      at(s * 53.76, y, -7, () => wallFoot(41.5, true), (-s * Math.PI) / 2);
      at(s * 18.24, y, 9.4, () => wallFoot(8.7, false), (s * Math.PI) / 2);
      at(s * 18.24, y, -13.55, () => wallFoot(16.9, false), (s * Math.PI) / 2);
    }
  }
  for (const pw of PARTITION_WALLS) {
    room = pw.wing;
    const alongX = pw.w > pw.d;
    for (const side of [-1, 1]) {
      at(pw.x + (alongX ? 0 : (side * pw.w) / 2), pw.yBase, pw.z + (alongX ? (side * pw.d) / 2 : 0), () => wallFoot(Math.max(pw.w, pw.d), false), alongX ? (side > 0 ? 0 : Math.PI) : (side * Math.PI) / 2);
    }
  }
  room = 'shared';
  put(new THREE.RingGeometry(5.7, 15.9, 96, 1).rotateX(-Math.PI / 2).translate(0, 0.0125, 0), 'wear');
  wear(19.4, 20.6, 0, -26.4);
  wear(6.4, 7.6, 0, 20.9);
  // The shop's shelf: books stand close, lean where one was taken out, a few lie flat
  for (const [k, y] of [0.494, 0.974, 1.414].entries()) at(-6.25, y, 17.07, () => {
    let x = -0.84;
    const room = k === 2 ? 0.225 : 0.42;
    while (x < 0.8) {
      const pick = rand();
      if (pick < 0.07 && x < 0.55) { const n = 2 + Math.floor(rand() * 3); let top = 0; for (let i = 0; i < n; i++) { const h = 0.016 + rand() * 0.02; at(x + 0.12, top + h / 2, 0.02, () => { box(0.21, h, 0.16, 0, 0, 0, 'cloth', COVERS[Math.floor(rand() * 6)], 0.002); box(0.2, h * 0.7, 0.155, 0.007, 0, 0.004, 'matte', '#e8e2d2'); }, (rand() - 0.5) * 0.2); top += h; } x += 0.26; continue; }
      const w = 0.012 + rand() * rand() * 0.05, h = Math.min(room - 0.02, 0.17 + rand() * 0.13), d = 0.13 + rand() * 0.06, lean = rand() < 0.08 ? 0.16 : 0;
      const color = ['#26343f', '#7a3c2f', '#d8ceb8', '#4d5a45', '#b08a45', '#33303a', '#a3a79c', '#6b2a30', '#e6dfcf', '#35566a'][Math.floor(rand() * 10)];
      at(x + w / 2 + lean * h * 0.5, h / 2, 0.075 - d / 2 + 0.06, () => { box(w, h, d, 0, 0, 0, 'cloth', color, 0.002); if (w > 0.022 && rand() < 0.6) box(w * 0.7, 0.006, 0.001, 0, h * (0.18 + rand() * 0.2), d / 2 + 0.0006, 'brass'); if (w > 0.03) box(w * 0.55, h * 0.3, 0.001, 0, -h * 0.05, d / 2 + 0.0004, 'matte', color === '#e6dfcf' || color === '#d8ceb8' ? '#5b5245' : '#e2d8c2'); }, 0, 0, -lean);
      x += w + 0.0015 + lean * h + (rand() < 0.04 ? 0.05 : 0);
    }
    // One of them stands with its cover to the room
    if (k === 1) at(0.6, 0.15, 0.142, () => { box(0.2, 0.28, 0.02, 0, 0, 0, 'cloth', '#7a3c2f', 0.002); box(0.13, 0.09, 0.001, 0, 0.05, 0.0105, 'matte', '#e2d8c2'); box(0.1, 0.006, 0.001, 0, -0.06, 0.0105, 'brass'); }, 0, -0.1);
  });
  // The reception desk in use
  at(5.35, 1.092, 18.2, () => {
    box(0.36, 0.016, 0.13, 0.62, 0.008, -0.3, 'matte', '#d8d4ca', 0.005);
    for (let r = 0; r < 4; r++) box(0.33, 0.004, 0.02, 0.62, 0.018, -0.345 + r * 0.028, 'matte', '#f0ece2');
    box(0.06, 0.028, 0.1, 0.9, 0.014, -0.3, 'matte', '#2b2d30', 0.012);
    at(-0.82, 0, -0.22, () => { box(0.1, 0.02, 0.16, 0, 0.02, 0, 'dark', undefined, 0.008); box(0.075, 0.003, 0.05, 0, 0.032, -0.035, 'gloss', '#4f6f73'); }, -0.4);
    box(0.2, 0.13, 0.13, -0.5, 0.065, -0.28, 'wood', undefined, 0.006);
    for (let i = 0; i < 5; i++) box(0.17, 0.12, 0.0025, -0.5, 0.12, -0.315 + i * 0.016, 'matte', i % 2 ? '#e8e2d2' : '#c9bda4');
    at(1.02, 0, 0.18, cup, 0.6);
    at(-0.48, 0, 0.2, () => { print('label', new THREE.PlaneGeometry(0.21, 0.297).rotateX(-Math.PI / 2).translate(0, 0.003, 0)); bar([0.13, 0.006, -0.05], [0.16, 0.006, 0.08], 0.004, 'dark'); }, 0.15);
    for (let i = 0; i < 6; i++) at(-1.13 + i * 0.012, 0.002 + i * 0.003, 0.24, () => box(0.1, 0.002, 0.21, 0, 0, 0, 'matte', i % 2 ? '#7a3c2f' : '#e3dac6'), -0.25 + i * 0.09);
    rod(0.035, 0.095, 0.48, 0.048, 0.3, 'gloss', '#2e4a55', 0.038, 24);
    for (let i = 0; i < 4; i++) bar([0.48, 0.02, 0.3], [0.48 + (i - 1.5) * 0.02, 0.17, 0.3 + (i % 2 ? 0.02 : -0.02)], 0.0035, 'matte', ['#c9a93a', '#1d2530', '#a3392c', '#6d7059'][i]);
    at(0.95, 0, -0.14, glasses, 2.6);
    // Stamp cards for the trails, with the stamp on its pad
    at(0.74, 0, 0.24, () => {
      for (let i = 0; i < 9; i++) at((i % 3) * 0.002, 0.001 + i * 0.0014, (i % 2) * 0.003, () => box(0.15, 0.0013, 0.105, 0, 0, 0, 'matte', i % 2 ? '#e9e1cf' : '#f1eadb'), (i % 4) * 0.02 - 0.03);
      for (let i = 0; i < 6; i++) { const x = -0.045 + (i % 3) * 0.045, z = -0.012 + Math.floor(i / 3) * 0.036; box(0.036, 0.0006, 0.027, x, 0.0135, z, 'matte', '#a8977a'); box(0.033, 0.0008, 0.024, x, 0.0136, z, 'matte', '#f1eadb'); }
      box(0.09, 0.0008, 0.006, -0.02, 0.0135, -0.041, 'matte', '#8c2a2a');
      box(0.1, 0.014, 0.075, 0.155, 0.007, 0, 'dark', undefined, 0.004); box(0.084, 0.004, 0.06, 0.155, 0.0145, 0, 'matte', '#7e1f24');
      rod(0.021, 0.018, 0.15, 0.0255, 0.004, 'wood', undefined, 0.021, 24); rod(0.007, 0.03, 0.15, 0.049, 0.004, 'wood', undefined, 0.011, 16);
      put(new THREE.SphereGeometry(0.016, 20, 14).scale(1, 1.15, 1).translate(0.15, 0.074, 0.004), 'wood');
    }, 0.12);
  });

  // ── Materials ───────────────────────────────────────────────────────────────
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T): T => { disposables.push(o); return o; };
  const weave = track(weaveNormal());
  weave.repeat.set(9, 9);
  const pile = track(weave.clone());
  pile.repeat.set(26, 18);
  const noise = seeded(41);
  // Six metres of floor as it looks after a season: heel marks, drag lines, dull patches
  const wearTex = track(canvasTexture(1024, 1024, (ctx) => {
    const wrap = (x: number, y: number, r: number, draw: () => void) => {
      for (const ox of [-1024, 0, 1024]) for (const oy of [-1024, 0, 1024]) {
        if (x + ox + r < 0 || x + ox - r > 1024 || y + oy + r < 0 || y + oy - r > 1024) continue;
        ctx.save(); ctx.translate(x + ox, y + oy); draw(); ctx.restore();
      }
    };
    for (let i = 0; i < 46; i++) {
      const r = 40 + noise() * 130, a = 0.03 + noise() * 0.05, tint = noise() < 0.6 ? '30,24,18' : '225,214,196';
      wrap(noise() * 1024, noise() * 1024, r, () => {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, `rgba(${tint},${a})`); g.addColorStop(1, `rgba(${tint},0)`);
        ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2);
      });
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 430; i++) {
      const len = 4 + noise() * noise() * 44, turn = 0.5 + (noise() - 0.5) * 1.6 + (noise() < 0.3 ? 1.6 : 0), bend = (noise() - 0.5) * 3, dark = noise() < 0.72;
      const alpha = 0.05 + noise() * 0.13, width = 0.6 + noise() * (len < 24 ? 2.4 : 0.8);
      wrap(noise() * 1024, noise() * 1024, 110, () => {
        ctx.rotate(turn);
        ctx.strokeStyle = dark ? `rgba(24,18,14,${alpha})` : `rgba(240,232,216,${alpha * 0.4})`;
        ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.quadraticCurveTo(0, bend, len / 2, 0); ctx.stroke();
      });
    }
    for (let i = 0; i < 700; i++) { ctx.fillStyle = noise() < 0.5 ? 'rgba(20,16,12,0.26)' : 'rgba(244,238,226,0.09)'; ctx.fillRect(noise() * 1022, noise() * 1022, 1 + noise() * 1.6, 1 + noise() * 1.6); }
  }));
  wearTex.repeat.set(1 / 6, 1 / 6);
  /** Four metres along a wall; the wall is at the top edge for the floor, at the bottom for the wall. */
  const edgeTex = (wall: boolean) => track(canvasTexture(1024, 128, (ctx) => {
    for (let x = 0; x < 1024; x += 4) {
      const reach = 0.72 + 0.12 * Math.sin((x / 1024) * 6.2832 * 3) + 0.08 * Math.sin((x / 1024) * 6.2832 * 7 + 1);
      const g = ctx.createLinearGradient(0, wall ? 128 : 0, 0, wall ? 128 - 128 * reach : 128 * reach);
      const a = wall ? 0.12 : 0.42;
      g.addColorStop(0, `rgba(26,20,15,${a})`); g.addColorStop(0.18, `rgba(26,20,15,${a * 0.45})`); g.addColorStop(1, 'rgba(26,20,15,0)');
      ctx.fillStyle = g; ctx.fillRect(x, 0, 4, 128);
    }
    if (wall) for (let i = 0; i < 34; i++) {
      const x = 20 + noise() * 960, y = 128 - noise() * noise() * 100, len = 4 + noise() * 34;
      ctx.strokeStyle = `rgba(44,36,30,${0.07 + noise() * 0.17})`; ctx.lineWidth = 0.7 + noise() * 1.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y + (noise() - 0.5) * 9); ctx.stroke();
    }
  }));
  const decal = (map: THREE.Texture, opacity: number) => track(new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity }));
  const grilleTex = track(canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#0b0b0c'; ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#5c564b'; for (let x = 0; x < 64; x += 16) ctx.fillRect(x, 0, 6, 64);
  }));
  grilleTex.repeat.set(16, 16);
  const cloth = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, normalMap: weave, normalScale: new THREE.Vector2(0.32, 0.32), envMapIntensity: 0.55 }));
  const sheet = track(printTexture());
  // Until the originals have arrived the canvases show their ground
  const cell = 384, copyTex = track(canvasTexture(cell * 3, cell, (ctx) => { ['#d6c4a4', '#c9b28f', '#ded3be'].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * cell, 0, cell, cell); }); }));
  const materials: Record<string, THREE.Material> = {
    copy: track(new THREE.MeshStandardMaterial({ map: copyTex, roughness: 0.6, envMapIntensity: 0.5 })),
    cloth,
    matte: track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.6 })),
    gloss: track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, envMapIntensity: 1.15 })),
    wood: mats.oakBench,
    wear: decal(wearTex, 1),
    'wear-dark': decal(wearTex, 0.16), // unlit marks would glow on black stone
    grime: decal(edgeTex(false), 1),
    wallgrime: decal(edgeTex(true), 1),
    grille: track(new THREE.MeshStandardMaterial({ map: grilleTex, roughness: 0.5, metalness: 0.4 })),
    tapestry: track(new THREE.MeshStandardMaterial({ map: track(tapestryTexture()), normalMap: pile, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 1, envMapIntensity: 0.4, side: THREE.DoubleSide })),
    brass: mats.brass,
    dark: mats.bronzeDark,
    shade: track(new THREE.MeshStandardMaterial({ color: '#e8d6b4', emissive: '#ffc887', emissiveIntensity: 0.85, roughness: 0.9, side: THREE.DoubleSide })),
    lift: track(new THREE.MeshStandardMaterial({ map: track(liftTexture()), roughness: 0.55, envMapIntensity: 0.5 })),
    guide: track(new THREE.MeshStandardMaterial({ map: track(guideTexture()), roughness: 0.55, envMapIntensity: 0.5 })),
    print: track(new THREE.MeshStandardMaterial({ map: sheet, roughness: 0.9, envMapIntensity: 0.5 })),
    shadow: track(new THREE.MeshBasicMaterial({ map: mats.contactShadowTex, transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
    glow: track(new THREE.MeshBasicMaterial({ map: track(radialTexture([[0, 'rgba(255,205,140,0.5)'], [0.45, 'rgba(255,190,120,0.17)'], [1, 'rgba(255,180,100,0)']])), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })),
  };
  // Card, paper and cloth are not stone: keep the automatic micro relief off them
  for (const [k, m] of Object.entries(materials)) if (!['wood', 'brass', 'dark'].includes(k)) m.userData.skipAutoPbr = true;
  RUGS.forEach((_, i) => {
    materials[`rug${i}`] = track(new THREE.MeshStandardMaterial({ map: track(rugTexture(i)), normalMap: pile, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 1, envMapIntensity: 0.35 }));
  });

  const groups: Record<Wing, THREE.Group> = { shared: new THREE.Group(), helvetia: new THREE.Group(), oneiric: new THREE.Group(), outdoor: new THREE.Group(), sanctuary: new THREE.Group() };
  // Snow settles on these, so they must not be the ones used indoors
  const outside = new Map<Surface, THREE.Material>();
  for (const [key, geos] of buckets) {
    const [wing, surface] = key.split('|') as [Wing, Surface];
    const decal = DECALS.includes(surface);
    const shared = ['wood', 'brass', 'dark'].includes(surface); // joined with the building's own pieces later
    if (!decal && !shared) {
      geos.forEach((g) => g.computeBoundingSphere());
      geos.sort((a, b) => b.boundingSphere!.radius - a.boundingSphere!.radius);
    }
    const merged = mergeGeometries(geos, false)!;
    track(merged);
    if (wing === 'outdoor' && !outside.has(surface)) outside.set(surface, track(materials[surface].clone()));
    const mesh = new THREE.Mesh(merged, wing === 'outdoor' ? outside.get(surface)! : materials[surface]);
    if (!decal && !shared) sortedBySize(mesh, geos);
    geos.forEach((g) => g.dispose());
    mesh.castShadow = !decal && !surface.startsWith('rug') && surface !== 'shade' && surface !== 'grille';
    mesh.receiveShadow = !decal;
    mesh.renderOrder = surface === 'glow' ? 3 : surface === 'shadow' ? 2 : decal ? 1 : 0;
    mesh.userData.skipReflector = mesh.userData.skipLakeReflector = true;
    if (decal) mesh.userData.skipGTAO = true;
    else mesh.userData.inFloorMirror = true;
    groups[wing].add(mesh);
  }
  let gone = false;
  const paintCopies: LivedIn['paintCopies'] = (hung, work) => {
    const taken = new Set<string>(), eye = new THREE.Vector3(), out = new THREE.Vector3();
    copies.forEach((m, i) => {
      eye.setFromMatrixPosition(m); out.set(0, 0, -1).transformDirection(m);
      let best: string | null = null, score = Infinity;
      for (const { position: [x, y, z], normal, src } of hung) {
        const dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz), ahead = (dx * out.x + dz * out.z) / Math.max(0.001, d);
        if (Math.abs(y - eye.y) > 2 || d > 12.5 || ahead < 0.55 || taken.has(src)) continue;
        if (normal && out.x * normal[0] + out.z * normal[2] > -0.35) continue;
        if (d * (2.2 - ahead) >= score) continue;
        best = src; score = d * (2.2 - ahead);
      }
      if (!best) return;
      taken.add(best);
      const img = new Image();
      img.onload = async () => {
        if (gone) return;
        const copy = await paintCopy(img, cell, i, work);
        if (!copy || gone || !await work.next()) return;
        (copyTex.image as HTMLCanvasElement).getContext('2d')!.drawImage(copy, i * cell, 0);
        copyTex.needsUpdate = true;
        performance.mark('gallery:easel-ready');
      };
      img.src = assetUrl(best);
    });
  };
  return { ...groups, paintCopies, dispose: () => { gone = true; disposables.forEach((d) => d.dispose()); } };
}
