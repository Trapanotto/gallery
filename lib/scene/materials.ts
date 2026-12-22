import { loadHDRTexture, loadImageTexture, uploadCanvasTexture, type GLContext } from '../engine/gl.ts';
import { assetUrl } from '../assets.ts';
import type { LightingMood } from '../museum/architecture-spec.ts';

export interface PBRSet {
  albedo: WebGLTexture;
  normal: WebGLTexture;
  arm: WebGLTexture;
}

export interface SceneTextures {
  travertine: PBRSet;
  concrete: PBRSet;
  parquet: PBRSet;
  basalt: PBRSet;
  slate: PBRSet;
  plaster: PBRSet;
  pebbles: PBRSet;
  bark: PBRSet;
  hdri: WebGLTexture;
  lightmaps: Record<LightingMood, WebGLTexture>;
  iesWash: WebGLTexture;
  contactShadow: WebGLTexture;
  oliveSprig: WebGLTexture;
  birchSprig: WebGLTexture;
  spruceCard: WebGLTexture;
  pierDeck: WebGLTexture;
  dispose: () => void;
}

function makeSprigCanvas(species: 'olive' | 'birch'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.strokeStyle = species === 'olive' ? '#585144' : '#4a4337';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(128, 252); ctx.quadraticCurveTo(124, 150, 128, 22); ctx.stroke();

  const count = species === 'olive' ? 52 : 34;
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const cy = 228 - t * 195;
    const side = i % 2 === 0 ? 1 : -1;
    const cx = 128 + side * (16 + Math.sin(t * 14 + i) * 32) * (1 - t * 0.3);
    const angle = side * (0.45 + (i % 5) * 0.14);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    if (species === 'olive') {
      const shade = 0.78 + ((i * 17) % 30) * 0.012;
      ctx.fillStyle = `rgb(${Math.round(92 * shade)},${Math.round(112 * shade)},${Math.round(80 * shade)})`;
      ctx.beginPath(); ctx.ellipse(0, 0, 24, 7.5, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      const shade = 0.8 + ((i * 13) % 30) * 0.012;
      ctx.fillStyle = `rgb(${Math.round(78 * shade)},${Math.round(124 * shade)},${Math.round(62 * shade)})`;
      ctx.beginPath(); ctx.moveTo(0, -18); ctx.quadraticCurveTo(17, -4, 0, 16); ctx.quadraticCurveTo(-17, -4, 0, -18); ctx.fill();
    }
    ctx.restore();
  }
  return c;
}

function makeSpruceCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 384;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 384);
  ctx.fillStyle = '#2d251d';
  ctx.fillRect(123, 40, 10, 344);
  const tiers = 15;
  for (let t = 0; t < tiers; t++) {
    const tf = t / (tiers - 1);
    const y = 34 + tf * 296;
    const hw = 18 + Math.pow(tf, 0.78) * 104;
    const shade = 0.74 + (1 - tf) * 0.34;
    ctx.fillStyle = `rgb(${Math.round(28 * shade)},${Math.round(54 * shade)},${Math.round(33 * shade)})`;
    ctx.beginPath();
    ctx.moveTo(128, y - 28);
    for (let s = 1; s <= 11; s++) {
      const f = s / 11;
      ctx.lineTo(128 + hw * f, y + Math.sin(f * Math.PI * 0.65) * 30 + (s % 2 === 0 ? 12 : -3));
    }
    ctx.lineTo(128, y + 30);
    for (let s = 11; s >= 1; s--) {
      const f = s / 11;
      ctx.lineTo(128 - hw * f, y + Math.sin(f * Math.PI * 0.65) * 30 + (s % 2 === 0 ? 12 : -3));
    }
    ctx.closePath(); ctx.fill();
  }
  return c;
}

function makeIESCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.save();
  ctx.translate(128, 108);
  ctx.scale(1.0, 1.38);
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 118);
  g.addColorStop(0.0, 'rgba(255,232,196,0.42)');
  g.addColorStop(0.35, 'rgba(255,218,168,0.18)');
  g.addColorStop(1.0, 'rgba(255,204,144,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 118, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  return c;
}

function makeContactShadowCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
  g.addColorStop(0, 'rgba(8,10,14,0.55)');
  g.addColorStop(0.55, 'rgba(8,10,14,0.22)');
  g.addColorStop(1, 'rgba(8,10,14,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return c;
}

function makePierDeckCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2a1f16';
  ctx.fillRect(0, 0, 512, 512);
  const planks = 8;
  const ph = 512 / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph;
    const tone = 0.85 + Math.sin(p * 3.7) * 0.14;
    const r = Math.round(78 * tone), g = Math.round(58 * tone), b = Math.round(42 * tone);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, y0 + 2, 512, ph - 4);
    // Subtle wood grain fibers
    for (let i = 0; i < 28; i++) {
      const gy = y0 + 4 + ((i * 19 + p * 7) % (ph - 8));
      const a = 0.08 + ((i * 13 + p * 11) % 10) * 0.015;
      ctx.strokeStyle = i % 2 === 0 ? `rgba(26,18,12,${a})` : `rgba(128,98,72,${a * 0.7})`;
      ctx.lineWidth = 1 + (i % 2);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(170, gy + Math.sin(i + p) * 2.5, 340, gy - Math.cos(i * 1.4) * 2.5, 512, gy);
      ctx.stroke();
    }
    // Staggered butt joint + subtle weathered seam
    const jx = ((p * 173 + 96) % 440) + 36;
    ctx.fillStyle = '#18110c';
    ctx.fillRect(jx, y0 + 2, 2, ph - 4);
    ctx.fillRect(0, y0, 512, 3);
    // Two stainless bolt heads flanking butt joint
    ctx.fillStyle = 'rgba(170,175,180,0.45)';
    ctx.beginPath(); ctx.arc(jx - 8, y0 + ph * 0.3, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(jx - 8, y0 + ph * 0.7, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(jx + 10, y0 + ph * 0.3, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(jx + 10, y0 + ph * 0.7, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  return c;
}

export function makeSignTexture(ctx: GLContext, kicker: string, title: string, accent: string, dark: boolean): WebGLTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 192;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 1024, 192);
  g.fillStyle = accent; g.fillRect(18, 28, 56, 4);
  g.fillStyle = dark ? '#d2c2a3' : '#574f43';
  g.font = '500 24px Inter, Arial, sans-serif';
  g.fillText(kicker.toUpperCase(), 18, 72);
  g.fillStyle = dark ? '#f4efe6' : '#1f2321';
  g.font = '500 58px "Cormorant Garamond", Georgia, serif';
  g.fillText(title, 18, 142, 990);
  return uploadCanvasTexture(ctx, c, { srgb: true, repeat: false, mipmaps: true });
}

export function makeFriezeTexture(ctx: GLContext, text: string, bg: string, fg: string): WebGLTexture {
  const c = document.createElement('canvas');
  c.width = 1536; c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = fg;
  g.font = '500 66px "Cormorant Garamond", Georgia, serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 4);
  return uploadCanvasTexture(ctx, c, { srgb: true, repeat: false, mipmaps: true });
}

export async function loadSceneTextures(ctx: GLContext, onProgress?: (pct: number) => void): Promise<SceneTextures> {
  const owned: WebGLTexture[] = [];
  const track = (t: WebGLTexture) => { owned.push(t); return t; };

  const loadSet = async (name: string): Promise<PBRSet> => {
    const [albedo, normal, arm] = await Promise.all([
      loadImageTexture(ctx, assetUrl(`/pbr/${name}_albedo.webp`), { srgb: true, repeat: true }).catch(() => ctx.whiteTex),
      loadImageTexture(ctx, assetUrl(`/pbr/${name}_normal.webp`), { srgb: false, repeat: true }).catch(() => ctx.flatNormalTex),
      loadImageTexture(ctx, assetUrl(`/pbr/${name}_arm.webp`), { srgb: false, repeat: true }).catch(() => ctx.defaultArmTex),
    ]);
    if (albedo !== ctx.whiteTex) track(albedo);
    if (normal !== ctx.flatNormalTex) track(normal);
    if (arm !== ctx.defaultArmTex) track(arm);
    return { albedo, normal, arm };
  };

  const [travertine, concrete, parquet, basalt] = await Promise.all([
    loadSet('travertine'),
    loadSet('concrete'),
    loadSet('parquet'),
    loadSet('basalt'),
  ]);
  onProgress?.(32);

  const [slate, plaster, pebbles, bark, hdri] = await Promise.all([
    loadSet('slate'),
    loadSet('plaster'),
    loadSet('pebbles'),
    loadSet('bark'),
    loadHDRTexture(ctx, assetUrl('/pbr/alps_1k.hdr')).catch(() => ctx.defaultHdriTex),
  ]);
  if (hdri !== ctx.defaultHdriTex) track(hdri);
  onProgress?.(54);

  const loadLM = (mood: LightingMood) =>
    loadImageTexture(ctx, assetUrl(`/baked/lm_${mood}.webp`), { srgb: true, repeat: false, flipY: false })
      .then(track)
      .catch(() => ctx.whiteLightmapTex);
  const [lmMorning, lmGolden, lmEvening] = await Promise.all([loadLM('morning'), loadLM('golden'), loadLM('evening')]);

  const iesWash = track(uploadCanvasTexture(ctx, makeIESCanvas(), { srgb: true, repeat: false, mipmaps: false }));
  const contactShadow = track(uploadCanvasTexture(ctx, makeContactShadowCanvas(), { srgb: true, repeat: false, mipmaps: false }));
  const oliveSprig = track(uploadCanvasTexture(ctx, makeSprigCanvas('olive'), { srgb: true, repeat: false, mipmaps: true }));
  const birchSprig = track(uploadCanvasTexture(ctx, makeSprigCanvas('birch'), { srgb: true, repeat: false, mipmaps: true }));
  const spruceCard = track(uploadCanvasTexture(ctx, makeSpruceCanvas(), { srgb: true, repeat: false, mipmaps: true }));
  const pierDeck = track(uploadCanvasTexture(ctx, makePierDeckCanvas(), { srgb: true, repeat: true, mipmaps: true }));

  return {
    travertine,
    concrete,
    parquet,
    basalt,
    slate,
    plaster,
    pebbles,
    bark,
    hdri,
    lightmaps: { morning: lmMorning, golden: lmGolden, evening: lmEvening },
    iesWash,
    contactShadow,
    oliveSprig,
    birchSprig,
    spruceCard,
    pierDeck,
    dispose: () => {
      for (const t of owned) ctx.gl.deleteTexture(t);
    },
  };
}
