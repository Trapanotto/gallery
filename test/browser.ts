// Walks through the built gallery in Chromium: start, touch, menu, viewing, deep links, no WebGL.
// Uses the installed Playwright shell, or CHANNEL=msedge|chrome for a local browser with a real GPU.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

const server = process.env.GALLERY_URL ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } });
const url = process.env.GALLERY_URL ?? server!.resolvedUrls!.local[0]!;
const browser = await chromium.launch(process.env.CHANNEL ? { channel: process.env.CHANNEL, args: ['--enable-gpu', '--use-angle=metal'] } : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const phone = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }, desk = { viewport: { width: 960, height: 540 } };
type G = { gallery: { cam: { p: number[]; yaw: number }; state(): { focus: number; near: number; fly: boolean; path: unknown[] }; visit(c: number): void; paintings: { id: string }[]; r: { gl: WebGL2RenderingContext } } };
const state = (p: Page) => p.evaluate(() => { const g = (window as unknown as G).gallery; return { ...g.state(), p: [...g.cam.p], yaw: g.cam.yaw, err: g.r.gl.getError() }; });

async function open(name: string, options: object, query: string, run: (p: Page, bytes: () => number) => Promise<void>, init?: string, late?: string) {
  const context = await browser.newContext({ locale: 'de-CH', ...options }), page = await context.newPage(), errors: string[] = [];
  let bytes = 0;
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', async r => { try { bytes += (await r.body()).length; } catch { /* aborted */ } });
  if (init) await page.addInitScript(init);
  if (late) await page.route(late, async r => { await new Promise(f => setTimeout(f, 2500)); await r.continue().catch(() => {}); });
  await page.goto(url + query);
  await run(page, () => bytes); assert.deepEqual(errors, [], name); await context.close(); console.log('ok', name);
}
const ready = (p: Page) => p.waitForFunction(() => performance.getEntriesByName('gallery-ready').length > 0, null, { timeout: 120000 });

/** Resolves once the visitor has come to rest. */
const still = (p: Page) => p.waitForFunction(() => { const g = (window as unknown as G).gallery, w = window as unknown as { was?: string }, now = g.cam.p.join(); const same = w.was === now; w.was = now; return same; }, null, { polling: 400, timeout: 60000 });
const level = (p: Page, i: number) => p.waitForFunction(i => ((window as unknown as { gallery: { r: { art: { works: { cur: { level: number } | null }[] } } } }).gallery.r.art.works[i]!.cur?.level ?? 0) > 0, i, { timeout: 60000 });

const checks = [
  () => open('phone: loads little, walks, looks, opens a work', phone, '?debug&q=0', async (p, bytes) => {
    await ready(p); assert.ok(bytes() < 1.6e6, `${bytes()} bytes before the first view`);
    const c = await p.context().newCDPSession(p), touch = (type: string, points: number[][]) => c.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points.map(([x, y], id) => ({ x: x!, y: y!, id })) });
    const a = await state(p);
    await touch('touchStart', [[80, 640]]); await touch('touchMove', [[80, 610]]); await touch('touchMove', [[80, 580]]);
    await p.waitForFunction(z => (window as unknown as G).gallery.cam.p[2]! < z - 0.5, a.p[2]!, { timeout: 60000 });
    await touch('touchStart', [[80, 580], [300, 400]]); await touch('touchMove', [[80, 580], [270, 400]]); await touch('touchMove', [[80, 580], [230, 400]]); await touch('touchEnd', []);
    await p.waitForFunction(y => Math.abs((window as unknown as G).gallery.cam.yaw - y) > 0.05, a.yaw, { timeout: 60000 });
    await still(p);
    await p.tap('#menu'); await p.waitForSelector('#panel.open'); await p.locator('#panel .strip button').first().tap();
    await p.waitForFunction(() => { const g = (window as unknown as G).gallery.state(); return g.focus === 0 && !g.fly; }, null, { timeout: 60000 });
    assert.equal(await p.textContent('#caption h2'), 'Stairway of Ice'); assert.equal((await state(p)).err, 0);
  }),
  () => open('desktop: keys, search, language, escape', desk, '?debug&q=0', async p => {
    await ready(p); const a = await state(p);
    await p.keyboard.down('w'); await p.waitForFunction(z => (window as unknown as G).gallery.cam.p[2]! < z - 0.5, a.p[2]!, { timeout: 60000 }); await p.keyboard.up('w');
    await p.keyboard.press('m'); await p.fill('#panel input', 'last dip'); assert.equal(await p.locator('#panel .strip button').count(), 1);
    await p.locator('#panel .strip button').click(); await p.waitForFunction(() => (window as unknown as G).gallery.state().focus === 58, null, { timeout: 60000 });
    await p.keyboard.press('ArrowRight'); assert.equal((await state(p)).focus, 59); await p.keyboard.press('Escape'); assert.equal((await state(p)).focus, -1);
    await p.click('#menu'); await p.getByText('English', { exact: true }).click(); assert.equal(await p.locator('html').getAttribute('lang'), 'en');
  }),
  () => open('link to a work', desk, '?debug&q=0&work=12-3', async p => { await ready(p); await p.waitForFunction(() => (window as unknown as G).gallery.state().focus === 123); assert.ok(await p.isVisible('#caption')); }),
  () => open('late pictures appear, a pinch is no tap', phone, '?debug&q=0&work=5-8', async p => {
    await ready(p); await level(p, 58);
    const c = await p.context().newCDPSession(p), touch = (type: string, xs: number[]) => c.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: xs.map((x, id) => ({ x, y: 380, id })) });
    await touch('touchStart', [190]); await touch('touchStart', [190, 230]); await touch('touchMove', [190, 270]); await touch('touchMove', [190, 320]); await touch('touchEnd', [190]); await touch('touchEnd', []);
    await p.waitForTimeout(300); assert.equal((await state(p)).focus, 58);
  }, undefined, '**/art/m/*'),
  () => open('high tier renders without GL errors', desk, '?debug&q=2', async p => { await ready(p); await p.evaluate(() => (window as unknown as G).gallery.visit(12)); await p.waitForTimeout(2500); assert.equal((await state(p)).err, 0); }),
  () => open('collection without WebGL', phone, '', async p => {
    await p.waitForSelector('.flat #panel .strip button'); assert.equal(await p.locator('#panel .strip button').count(), 200);
    await p.locator('#panel .strip button').nth(3).tap(); await p.waitForFunction(() => { const i = document.querySelector<HTMLImageElement>('#work img'); return i?.complete && i.naturalWidth > 500; });
  }, `HTMLCanvasElement.prototype.getContext = () => null;`),
];
let failed = 0; // one after the other: software rendering needs the whole machine
for (const check of checks) try { await check(); } catch (e) { failed++; console.error(e); }
await browser.close(); await server?.close();
process.exit(failed ? 1 : 0);
