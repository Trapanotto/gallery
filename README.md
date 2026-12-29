# Trapanotto Art Gallery

Begehbares Museum mit 200 Gemälden in zwei Flügeln, 20 Galerieräumen, rotierenden Skulpturen und einem separaten WC-Monument.

- GitHub Pages: <https://trapanotto.github.io/gallery/>
- Bestehende Galerie: <https://gallery.trapanotto.ch/>

## Sammlung und Werklinks

Mit `?mode=2d` öffnet sich die Sammlung ohne WebGL. Ein Klick auf die Vorschau öffnet die Werkansicht. «Grossansicht» öffnet das Bild in einem eigenen Tab. Die Suche in 2D und über K in 3D berücksichtigt Originaltitel, Saal und beide Beschreibungssprachen. Flügel, Etage, Saal, Themenrundgang und Favoriten lassen sich kombinieren. Die fünf Rundgänge verwenden die Reihenfolge der Stempelkarten. Beim Blättern in 2D werden nur die aktuellen Treffer angezeigt.

Die Auswahl DE/EN gilt für den Einstieg, die Sammlung, die Werkansicht und die Werkzeugleiste. Die Titel bleiben im Original. Die deutschen und englischen Kurztexte stehen in `public/art/manifest.json` unter `descriptionDe` und `description`. «Vorlesen» verwendet die verfügbare Sprachausgabe des Browsers. Die Stimmen hängen vom Gerät ab.

«Link kopieren» erzeugt einen 2D-Link, etwa `?mode=2d&work=0-0&lang=de`. «In 3D besuchen» führt beim Eintritt vor das ausgewählte Bild. Für Links, Favoriten und Rundgänge gilt dieselbe Kennung aus Saalnummer und Position ab null. Beim Erweitern des Manifests die Reihenfolge innerhalb der Säle beibehalten. Favoriten und Sprache werden im jeweiligen Browser pro Domain gespeichert. Das Kabinett mit acht Plätzen bleibt unabhängig davon.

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

- `app/page.tsx`: Szene, Bewegung, Gemälde und Vorladen nach Sichtbarkeit und Entfernung.
- `lib/`: Architektur, Reflexionen, WC-Interaktionen und räumliches Geometrie-Batching.
- `lib/museum/landscape.ts`, `water.ts`, `outdoor-shading.ts`: Gelände, Wald, Wiese, See und Himmel mit gemeinsamem Licht.
- `lib/museum/texture-stream.ts`: wählt je nach Startprofil und Oberfläche 512-, 1K- oder 2K-Texturen und verteilt die Uploads über mehrere Frames.
- `public/art/`, `public/models/`, `public/tex/`, `public/landscape/`: alle ausgelieferten Projektinhalte.
- `tools/bake/`: erzeugt Gelände, Bäume und Oberflächen (`node tools/bake/run.mjs <Ziel> <Aufgabe>`, `terrain.mjs`, `detail.mjs`, `finishes.mjs`).
- `tools/build_textures.mjs`, `tools/build_thumbs.mjs`: verkleinern die Quellen aus `tools/textures/` und die Gemälde-Vorschauen; beide brauchen `ffmpeg`.
- `tools/`: Blender-Quelldateien, Modellgeneratoren und Bild-/Modellwerkzeuge.

Die statische Anwendung startet in `vps-main.tsx`. Die enthaltenen Next-/Vinext-Konfigurationsdateien stammen aus dem ursprünglichen Projekt; der veröffentlichte Build verwendet Vite und benötigt keinen Server.

## Veröffentlichung

Der Workflow `.github/workflows/pages.yml` prüft Pull Requests nach `main` und Pushes auf `main`. Typprüfung, Regressionstests, Pages-Build und beide Browsertests müssen erfolgreich sein. Nur Pushes und manuelle Läufe auf `main` veröffentlichen den geprüften Build auf GitHub Pages.

Der Import vom 1. November 2026 basiert auf dem VPS-Release `20260918-202122` samt Live-Hotfix vom 21. September 2026. Alle 725 öffentlichen Asset-Dateien wurden per SHA-256 mit der Live-Galerie verglichen. Der Hotfix dequantisiert Blender-Geometrie vor dem Transformieren und Batching; der zugehörige Regressionstest ist enthalten.

## Einstieg und Touch-Steuerung prüfen

Die Startseite bietet die 3D-Kunsthalle und die Sammlung in 2D. Der Direktaufruf mit `?mode=2d` lädt die 200 Werke ohne Three.js oder WebGL. Die Grossansicht eines Werks öffnet sich in einem neuen Tab. In 3D öffnet K die Suche über alle Werke und M den Grundriss. Tab wechselt zwischen Bedienelementen, Escape schliesst Dialoge. Die virtuelle Kamerafahrt lässt sich mit beiden Sticks übernehmen.

Wenn WebGL 2 beim Start fehlt oder die Grafik länger als fünf Sekunden ausfällt, stehen «Sammlung in 2D öffnen» und «Erneut versuchen» zur Wahl. Kehrt die Grafik vorher zurück, wird die Seite neu geladen. Nach einem Ausfall bleibt eine begehbare Position samt Blickrichtung für den Wiedereintritt bis zu zehn Minuten im Tab gespeichert, sofern Sitzungsspeicher verfügbar ist. Bei Flug, Boot, Teleskop oder Kamerafahrt beginnt der nächste Besuch am Eingang.

Die Playwright-Tests laufen gegen den gebauten Pages-Stand unter `/gallery/`. Ein lokaler Server startet dafür auf einem freien Port und endet nach den Tests. Nach Änderungen den Build erneut erstellen.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r tools/requirements-browser.txt
.venv/bin/python -m playwright install --only-shell chromium
pnpm build:pages
pnpm test:browser
```

- `tools/test_museum.py` prüft den direkten 2D-Zugang, Tastatur und Dialogfokus, die vollständige Suche, die Bildansicht beider Flügel, Grafikqualität und WebGL-Ausfall mit Wiedereinstieg. Anschliessend folgen eine zusammenhängende Runde um das Museum, Schwimmen und Klettern am Steg, Rudern und eine Fluglandung.
- `tools/test_android_sticks.py` simuliert ein Pixel 7, blockiert WebGL beim ersten Aufruf und prüft die Sammlung, den Neustart, die mobile Suche, die Übernahme der Kamerafahrt, Bewegung und Stillstand mit beiden Sticks sowie Mehrfinger-Gesten.

Die Tests verwenden eine reduzierte Pixeldichte für Software-Rendering. Für längere Wege startet die Figur an definierten Positionen. Die Bewegung erfolgt in festen Schritten mit der Kollisionslogik der Anwendung. Die Tests messen keine Bildrate.

Für Einzeltests bei laufendem `pnpm dev` eines der beiden Skripte mit `.venv/bin/python` starten. Die Standardadresse ist `http://127.0.0.1:4173/`. Mit `GALLERY_URL` lässt sich beim Einzeltest ein anderer Build einschliesslich Basispfad prüfen. Mit `BROWSER_CHANNEL=msedge pnpm test:browser` läuft die Suite in einem lokal installierten Edge.

Der [Versionsvergleich](DEPLOYMENT.md#versionsvergleich) läuft mit `pnpm check:deployments`.

## Ladezeit und Bildrate messen

Nach der Playwright-Installation aus dem vorigen Abschnitt die lokale VPS-Version bauen und messen.

```sh
pnpm build:vps
pnpm profile:gallery
```

Mit `BROWSER_CHANNEL=msedge` läuft die Messung in Edge. `GALLERY_BUILD` kann auf ein anderes VPS-Buildverzeichnis zeigen. Für Vergleiche denselben Browser, Rechner und Grafikmodus verwenden. Software-Rendering kann wesentlich länger dauern.

Das Skript öffnet zwei frische Browserkontexte mit dem Pixel-7-Profil und einem Desktopfenster von 1280 × 720 Pixeln. Pro Profil erscheint eine JSON-Zeile.

- `entryMs` misst die Zeit bis zum Eintrittsknopf im DOM. `entry`, `welcome` und `end` summieren die bis dahin fertig geladenen Ressourcen beim Erscheinen des Knopfs, drei Sekunden später und am Ende der Route. Gemessen wird `encodedBodySize` in Bytes auf dem lokalen Server ohne HTTP-Komprimierung. HTML, Header und externe Schriften sind ausgenommen.
- `route` erfasst an Eingang, Lichthof, Terrasse und Vorplatz nach jeweils 600 ms Anlaufzeit 2,5 Sekunden lang die Bildrate und das 95. Perzentil der Framezeiten. Dreiecke und Zeichenaufrufe sind Momentaufnahmen des letzten Frames.
- `marks` enthält die Startzeit der Szene, die Dauer der Shader-Vorbereitung und die kumulierte CPU-Zeit der Textur-Uploads beim Start. Diese Zeiten überschneiden sich. Sie messen keine GPU-Laufzeit.

Die Browsertests prüfen vor dem Eintritt weniger als 10 MB, maximal einen Abruf der Geländemaske und das Zurückstellen entfernter Modelle. Die Zielwerte von fünf Sekunden bis zum Einstieg, 30 FPS mobil und 60 FPS am Desktop müssen auf Referenzgeräten mit realer Grafikbeschleunigung geprüft werden. Die Emulation nutzt die Hardware des Testrechners.

### Mobile Dateien erneuern

`node tools/build_mobile.mjs` erzeugt aus den Originalen die in `lib/museum/mobile-assets.json` festgelegten Modell- und Texturvarianten. Das Werkzeug ruft die im Skript versionierten Programme über `pnpm dlx` ab. Die abgeleiteten Dateien sind eingecheckt und werden beim Website-Build direkt übernommen. Die Auswahl der Dateien gilt für das beim Start erkannte Geräteprofil. Manuelle Grafikwechsel passen die Darstellung an, bereits geladene Modelle und Oberflächen bleiben erhalten.

Für die sechs Normalmaps beansprucht WebP bei 512 Pixeln Breite insgesamt 364 kB. Ein lokaler Vergleich mit Basis Universal 1.16.4 und den Optionen `-ktx2 -mipmap -linear -uastc` ergab 1,74 MB zuzüglich der Decoderdateien. WebP bleibt für diese Karten die kleinere Downloadvariante. Ein möglicher Vorteil komprimierter GPU-Texturen beim Grafikspeicher wurde nicht gemessen.

### Lokaler Vergleich mit dem Stand nach Phase 2

Messung in Edge gegen zwei lokale VPS-Builds, jeweils mit frischem Browserkontext. Der Ausgangsstand ist `7ed9469`. Die Zahlen sind einzelne Messläufe. Insbesondere Zeit und Bildrate schwanken je nach Rechner und Auslastung.

| Messpunkt | Pixel-7-Profil vorher | Pixel-7-Profil nachher | Desktop vorher | Desktop nachher |
|---|---:|---:|---:|---:|
| Bis zum Eintrittsknopf | 9,84 MB | 4,31 MB | 16,14 MB | 5,09 MB |
| Nach weiteren 3 Sekunden | 17,04 MB | 6,52 MB | 29,36 MB | 8,26 MB |
| Am Ende der Route | 22,67 MB | 15,05 MB | 41,18 MB | 22,32 MB |
| Zeit bis zum Knopf | 1,21 s | 1,17 s | 1,46 s | 1,21 s |
| Bildrate an den vier Messpunkten | 58,8–60,3 FPS | 58,8–60,2 FPS | 58,2–60,2 FPS | 54,0–60,1 FPS |

Die Downloads sinken über die gesamte Route. Der direkte Sprung in den Lichthof und auf den Vorplatz belastet den Desktop beim Nachladen. Dort lagen die Bildraten in dieser Messung bei 55,8 und 54,0 FPS. Die Detailansicht verwendet weiterhin die vollständigen Gemälde. In der 3D-Szene lädt die Stufe High-End die volle Auflösung in Blickrichtung ab 14 Metern, Mittel ab 12 Metern.
