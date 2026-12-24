import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

// The module itself needs a browser; the clock is taken out of it.
const src = stripTypeScriptTypes(readFileSync(new URL('./texture-stream.ts', import.meta.url), 'utf8'));
const within = new Function(`${src.match(/export const within = [\s\S]*?\n\}\);/)[0].replace('export ', '')}; return within;`)();
const block = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };

test('a page that was blocked does not throw away what arrived meanwhile', async () => {
  const job = within(120, new Promise((r) => { setTimeout(() => r('picture'), 60); }), 'picture');
  block(300);
  assert.equal(await job, 'picture');
});
test('a request that never answers still ends', async () => {
  await assert.rejects(within(60, new Promise(() => {}), 'picture'), /timed out/);
});
