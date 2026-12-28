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
- `lib/museum/landscape.ts`, `water.ts`, `outdoor-shading.ts`: Gelände, Wald, Wiese, See und Himmel mit gemeinsamem Licht.
- `lib/museum/texture-stream.ts`: lädt Texturen erst klein (`public/tex/1k`), dann nach Bedarf gross (`public/tex/2k`).
- `public/art/`, `public/models/`, `public/tex/`, `public/landscape/`: alle ausgelieferten Projektinhalte.
- `tools/bake/`: erzeugt Gelände, Bäume und Oberflächen (`node tools/bake/run.mjs <Ziel> <Aufgabe>`, `terrain.mjs`, `detail.mjs`, `finishes.mjs`).
- `tools/build_textures.mjs`, `tools/build_thumbs.mjs`: verkleinern die Quellen aus `tools/textures/` und die Gemälde-Vorschauen; beide brauchen `ffmpeg`.
- `tools/`: Blender-Quelldateien, Modellgeneratoren und Bild-/Modellwerkzeuge.

Die statische Anwendung startet in `vps-main.tsx`. Die enthaltenen Next-/Vinext-Konfigurationsdateien stammen aus dem ursprünglichen Projekt; der veröffentlichte Build verwendet Vite und benötigt keinen Server.

## Veröffentlichung

Der Workflow `.github/workflows/pages.yml` prüft Pull Requests nach `main` und Pushes auf `main`. Typprüfung, Regressionstests, Pages-Build und beide Browsertests müssen erfolgreich sein. Nur Pushes und manuelle Läufe auf `main` veröffentlichen den geprüften Build auf GitHub Pages.

Der Import vom 1. November 2026 basiert auf dem VPS-Release `20260918-202122` samt Live-Hotfix vom 21. September 2026. Alle 725 öffentlichen Asset-Dateien wurden per SHA-256 mit der Live-Galerie verglichen. Der Hotfix dequantisiert Blender-Geometrie vor dem Transformieren und Batching; der zugehörige Regressionstest ist enthalten.

## Einstieg und Touch-Steuerung prüfen

Wenn WebGL 2 beim Start nicht verfügbar ist, lässt sich die Sammlung in 2D öffnen. Die Grossansicht eines Werks öffnet sich in einem neuen Tab. «Erneut versuchen» lädt die 3D-Ansicht neu.

Die Playwright-Tests laufen gegen den gebauten Pages-Stand unter `/gallery/`. Ein lokaler Server startet dafür auf einem freien Port und endet nach den Tests. Nach Änderungen den Build erneut erstellen.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r tools/requirements-browser.txt
.venv/bin/python -m playwright install --only-shell chromium
pnpm build:pages
pnpm test:browser
```

- `tools/test_museum.py` prüft den Eintritt, einen Wechsel der Grafikqualität und die Bildansicht in beiden Flügeln. Anschliessend folgen eine zusammenhängende Runde um das Museum, Schwimmen und Klettern am Steg, Rudern und eine Fluglandung.
- `tools/test_android_sticks.py` simuliert ein Pixel 7, blockiert WebGL beim ersten Aufruf und prüft die Sammlung, den Neustart, beide Sticks und Mehrfinger-Gesten.

Die Tests verwenden eine reduzierte Pixeldichte für Software-Rendering. Für längere Wege startet die Figur an definierten Positionen. Die Bewegung erfolgt in festen Schritten mit der Kollisionslogik der Anwendung. Die Tests messen keine Bildrate.

Für Einzeltests bei laufendem `pnpm dev` eines der beiden Skripte mit `.venv/bin/python` starten. Die Standardadresse ist `http://127.0.0.1:4173/`. Mit `GALLERY_URL` lässt sich beim Einzeltest ein anderer Build einschliesslich Basispfad prüfen. Mit `BROWSER_CHANNEL=msedge pnpm test:browser` läuft die Suite in einem lokal installierten Edge.

Der [Versionsvergleich](DEPLOYMENT.md#versionsvergleich) läuft mit `pnpm check:deployments`.
