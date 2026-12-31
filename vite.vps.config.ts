import { defineConfig } from 'vite';
import { RectAreaLightTexturesLib } from 'three/addons/lights/RectAreaLightTexturesLib.js';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/postcss';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function buildRevision() {
  try {
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const revision = git('rev-parse', 'HEAD');
    return git('status', '--porcelain') ? revision + '-dirty' : revision;
  } catch {
    return 'unknown';
  }
}

function areaTables() {
  const tables = RectAreaLightTexturesLib.init();
  return [tables.LTC_HALF_1, tables.LTC_HALF_2].map(({ image }) => {
    if (image.width !== 64 || image.height !== 64 || !(image.data instanceof Uint16Array)) {
      throw new Error('Unexpected format for Three.js area light tables');
    }
    return Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength).toString('base64');
  });
}

export default defineConfig({
  define: { __AREA_TABLES__: JSON.stringify(areaTables()) },
  plugins: [
    react(),
    {
      name: 'gallery-revision',
      apply: 'build',
      transformIndexHtml() {
        return [{ tag: 'meta', attrs: { name: 'gallery-revision', content: buildRevision() } }];
      },
    },
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  css: { postcss: { plugins: [tailwindcss()] } },
  build: {
    outDir: 'dist-vps',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    // Libraries change rarely, so they stay cached across gallery updates.
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            // Keep the parser and its decoder out of the eager Three.js bundle.
            { name: 'glb-parser', priority: 10, test: /[\\/](glb-parser\.ts|GLTFLoader\.js|meshopt_decoder\.module\.js)$/ },
            // Neither the separate occlusion nor the edge pass runs on mobile.
            {
              name: 'desktop-effects',
              priority: 10,
              test: /[\\/](desktop-effects\.ts|((SMAA|GTAO)(Pass|Shader)|PoissonDenoiseShader|SimplexNoise)\.js)$/,
            },
            { name: 'three', test: /node_modules[\\/]three/ },
            { name: 'react', test: /node_modules/ },
          ],
        },
      },
    },
  },
  server: { port: 4173, strictPort: true },
});
