# Trapanotto Art Gallery

Begehbares Museum mit 200 Gemälden in zwei Flügeln, 20 Galerieräumen, rotierenden Skulpturen und einem separaten WC-Monument.

- GitHub Pages: <https://trapanotto.github.io/gallery/>
- Bestehende Galerie: <https://gallery.trapanotto.ch/>

## Lokal starten

Node.js 24 und pnpm 11.25.0 verwenden:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

```sh
pnpm test
pnpm typecheck
pnpm build:pages
```

`pnpm build:pages` erzeugt `dist-pages/` für den Pfad `/gallery/`.
`pnpm build:vps` erzeugt `dist-vps/` für eine eigene Domain im Wurzelpfad `/`.

## Quellcode und Assets

- `app/page.tsx`: Szene, Bewegung, Gemälde und Vorladen bis zwei Räume voraus.
- `lib/`: Architektur, Reflexionen, WC-Interaktionen und räumliches Geometrie-Batching.
- `public/art/`, `public/models/`, `public/textures/`: alle ausgelieferten Projektinhalte.
- `tools/`: Blender-Quelldateien, Modellgeneratoren und Bild-/Modellwerkzeuge.

Die statische Anwendung startet in `vps-main.tsx`. Die enthaltenen Next-/Vinext-Konfigurationsdateien stammen aus dem ursprünglichen Projekt; der veröffentlichte Build verwendet Vite und benötigt keinen Server.

## Veröffentlichung

Der Workflow `.github/workflows/pages.yml` prüft und baut jeden Push auf `main` und veröffentlicht ihn über GitHub Pages.

Der Import vom 1. November 2026 basiert auf dem VPS-Release `20260918-202122` samt Live-Hotfix vom 21. September 2026. Alle 725 öffentlichen Asset-Dateien wurden per SHA-256 mit der Live-Galerie verglichen. Der Hotfix dequantisiert Blender-Geometrie vor dem Transformieren und Batching; der zugehörige Regressionstest ist enthalten.
