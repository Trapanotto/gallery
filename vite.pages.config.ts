import { mergeConfig } from 'vite';
import vpsConfig from './vite.vps.config';

export default mergeConfig(vpsConfig, {
  base: '/gallery/',
  build: { outDir: 'dist-pages', emptyOutDir: true },
});
