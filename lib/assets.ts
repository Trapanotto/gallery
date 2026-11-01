// Vite supplies '/' for the VPS build and '/gallery/' for GitHub Pages.
// Manifest entries keep their original paths so the same assets work on both.
export function assetUrl(path: string): string {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(path)) return path;
  const base = import.meta.env?.BASE_URL ?? '/';
  return base + path.replace(/^\/+/, '');
}
