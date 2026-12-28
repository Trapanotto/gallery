// Rebuild mobile-only variants from the full-resolution sources. Run from the repository root.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assets from '../lib/museum/mobile-assets.json' with { type: 'json' };

mkdirSync('public/tex/512', { recursive: true });
for (const name of assets.textures) {
  execFileSync('pnpm', ['dlx', 'sharp-cli@5.2.0', '-i', `tools/textures/pbr/${name}.webp`,
    '-o', `public/tex/512/${name}.webp`, '-q', '82', 'resize', '512'], { stdio: 'inherit' });
}

mkdirSync('public/models/ph/mobile', { recursive: true });
for (const name of assets.models) {
  execFileSync('pnpm', ['dlx', '@gltf-transform/cli@4.5.1', 'simplify', `public/models/ph/${name}.glb`,
    `public/models/ph/mobile/${name}.glb`, '--ratio', '0.36', '--error', '0.004'], { stdio: 'inherit' });
}
