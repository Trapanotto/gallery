// Bakes the procedural textures to PNG: node tools/bake/run.mjs <outDir>
// Needs playwright-core and an installed Edge or Chrome.
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const out = process.argv[2] ?? 'tools/textures/procedural';
const task = process.argv[3] ?? 'bakeProcedural';
fs.mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'vite.vps.config.ts', server: { port: 4196, strictPort: true, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', args: ['--use-angle=default', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('console', (m) => m.type() !== 'debug' && console.log(m.text().slice(0, 300)));
  page.on('pageerror', (e) => console.error(e));
  await page.goto('http://localhost:4196/tools/bake/index.html');
  await page.waitForFunction((t) => t in window, task, { timeout: 30000 });
  for (const [name, png] of await page.evaluate((t) => window[t](), task)) {
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(png, 'base64'));
    console.log(name);
  }
} finally {
  await browser.close();
  await server.close();
}
