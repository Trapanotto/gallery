import { defineConfig } from 'vite';

// Relative paths: the same build runs under /gallery/ on GitHub Pages and at the root of a domain.
export default defineConfig({ base: './', build: { target: 'es2022', outDir: 'dist', assetsInlineLimit: 0 } });
