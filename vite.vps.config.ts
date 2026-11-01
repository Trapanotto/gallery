import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/postcss';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  plugins: [react(), { name: 'cloudflare-module-entry', transformIndexHtml: { order: 'post', handler: (html) => html.replaceAll('<script type="module"', '<script data-cfasync="false" type="module"') } }],
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  css: { postcss: { plugins: [tailwindcss()] } },
  build: { outDir: 'dist-vps', emptyOutDir: true },
});
