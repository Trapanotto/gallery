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

- `index.html` und `app/entrance.ts` zeigen das erste Werk und die 2D-Navigation. Der Browser behält diese Ansicht, bis der Besucher eintritt.
- `vps-main.tsx` startet die parallelen Importe für Oberfläche und optionalen 3D-Rundgang. `app/mount.tsx` bindet React ein. Die direkte 2D-Ansicht lädt weder Three.js noch die 3D-Module.
- `app/page.tsx` zeichnet die Oberfläche. `app/use-museum.ts` hält deren Zustand und die stabilen Verbindungen zur 3D-Szene.
- `app/runtime.ts` verwaltet die Lebensdauer von WebGL, Eingaben, Szene und Streaming. `lib/museum/visitor.ts` und `movement.ts` enthalten den Simulationszustand und die Bewegung.
- `lib/museum/frame-clock.ts`, `frame-budget.ts` und `device-profile.ts` steuern Pausen, adaptive Auflösung und Grafikstufen.
- `vite.vps.config.ts` packt die beiden 64 × 64 grossen Tabellen für Flächenleuchten aus Three.js als 16-Bit-Gleitkommazahlen. `lib/museum/area-tables.ts` übergibt sie direkt an WebGL.
- `lib/`: Architektur, Reflexionen, WC-Interaktionen und räumliches Geometrie-Batching.
- `lib/museum/landscape.ts`, `water.ts`, `outdoor-shading.ts`: Gelände, Wald, Wiese, See und Himmel mit gemeinsamem Licht.
- `lib/museum/texture-stream.ts`: wählt je nach Startprofil und Oberfläche 512-, 1K- oder 2K-Texturen und verteilt die Uploads über mehrere Frames.
- `public/art/`, `public/models/`, `public/tex/`, `public/landscape/`: alle ausgelieferten Projektinhalte.
- `tools/bake/`: erzeugt Gelände, Bäume und Oberflächen (`node tools/bake/run.mjs <Ziel> <Aufgabe>`, `terrain.mjs`, `detail.mjs`, `finishes.mjs`).
- `tools/build_textures.mjs`, `tools/build_thumbs.mjs`: verkleinern die Quellen aus `tools/textures/` und die Gemälde-Vorschauen; beide brauchen `ffmpeg`.
- `tools/`: Blender-Quelldateien, Modellgeneratoren und Bild-/Modellwerkzeuge.

Die statische Anwendung startet in `vps-main.tsx`. Die enthaltenen Next-/Vinext-Konfigurationsdateien stammen aus dem ursprünglichen Projekt; der veröffentlichte Build verwendet Vite und benötigt keinen Server.

## Veröffentlichung

Der Workflow `.github/workflows/pages.yml` prüft Pull Requests nach `main` und Pushes auf `main`. Typprüfung, Regressionstests, Builds für Pages und VPS aus demselben Commit und beide Browsertests müssen erfolgreich sein. Nur Pushes und manuelle Läufe auf `main` veröffentlichen den geprüften Build auf GitHub Pages. Danach prüft Chromium die veröffentlichte Version, einen englischen 2D-Werklink mit Bild und den 3D-Einstieg.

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

- `tools/test_museum.py` prüft den direkten 2D-Zugang, Tastatur und Dialogfokus, die vollständige Suche, die Bildansicht beider Flügel, Grafikqualität und WebGL-Ausfall mit Wiedereinstieg. Der Test prüft ausserdem, dass vor dem Einschalten kein Audio geladen wird, die drei Raumschleifen nur einmal starten und der Browser alle 28 MP3-Dateien dekodiert. Anschliessend folgen eine zusammenhängende Runde um das Museum, Schwimmen und Klettern am Steg, Rudern und eine Fluglandung.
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

Das Skript öffnet für jedes Profil einen frischen Chromium-Kontext und gibt eine JSON-Zeile aus. Mit `GALLERY_PROFILE=laptop pnpm profile:gallery` lässt sich ein einzelnes Profil wählen.

| Profil | Emulation |
|---|---|
| `mobile` | Pixel 7 |
| `iphone` | iPhone 13 im Chromium-Browser, ohne Safari |
| `laptop` | 1366 × 768, Pixeldichte 1,5, vier gemeldete logische Kerne und 4 GB gemeldeter Speicher |
| `desktop` | 1280 × 720 |

Die Laptop-Simulation prüft die Auswahl der Grafikstufe. CPU, GPU und Arbeitsspeicher bleiben die des Testrechners.

- `entryMs` misst die Zeit bis zum Eintrittsknopf im DOM. `entry`, `welcome` und `end` summieren die bis dahin fertig geladenen Ressourcen beim Erscheinen des Knopfs, drei Sekunden später und am Ende der Route. Gemessen wird `encodedBodySize` in Bytes auf dem lokalen Server ohne HTTP-Komprimierung. HTML, Header und externe Schriften sind ausgenommen.
- `route` erfasst an Eingang, Lichthof, Terrasse und Vorplatz nach jeweils 600 ms Anlaufzeit 2,5 Sekunden lang die Bildrate und das 95. Perzentil der Framezeiten. `transitionMaxMs` erfasst den längsten Abstand zwischen Frames während dieser ersten 600 ms. Pixelzahl des 3D-Canvas, Dreiecke und Zeichenaufrufe sind Momentaufnahmen des letzten Frames.
- `marks` enthält die Startzeit der Szene, die Dauer der Shader-Vorbereitung und die kumulierte CPU-Zeit der Textur-Uploads beim Start. Diese Zeiten überschneiden sich. Sie messen keine GPU-Laufzeit.

Die Browsertests prüfen vor dem Eintritt weniger als 10 MB, maximal einen Abruf der Geländemaske und das Zurückstellen entfernter Modelle. Die Zielwerte von fünf Sekunden bis zum Einstieg, 30 FPS mobil und 60 FPS am Desktop müssen auf Referenzgeräten mit realer Grafikbeschleunigung geprüft werden. Die Emulation nutzt die Hardware des Testrechners.

### Mobilen Kaltstart prüfen

Beim normalen Einstieg erscheint auf allen Geräten zuerst „The Last Dip“. Werklink, Sprachwechsel und 2D-Zugang funktionieren schon vor dem Laden der Anwendungssoftware. Direkte Werklinks und der 2D-Modus überspringen das Titelbild. Die Seite verwendet lokale Systemschriften.

Alle Grafikstufen bereiten zuerst die Shader im Blickfeld der Eingangskamera vor. Der Eintritt wird nach dem ersten gerenderten 3D-Bild freigegeben. Oberflächen, die detaillierte Landschaft, Reflexionen und Modelle können danach noch sichtbar nachladen. Während der Startseite ruht die Simulation. Bei aktivem Datensparmodus (`navigator.connection.saveData`) warten die zusätzlichen Landschafts- und Modellabrufe bis zum Eintritt.

```sh
pnpm build:vps
.venv/bin/python tools/profile_startup.py
```

Das Skript öffnet einen frischen Pixel-7-Kontext in Chromium mit 4 Mbit/s Download, 100 ms Latenz und gzip für Textdateien. `GALLERY_BUILD` und `BROWSER_CHANNEL` funktionieren wie bei der Streckenmessung. `previewMs` misst bis zum ersten Animationsframe nach dem Dekodieren der anklickbaren Vorschau. `ready3Dms` misst bis zum verfügbaren 3D-Eintrittsknopf. Die Bytewerte summieren HTML und abgeschlossene Abrufe vom selben Server. Laufende Downloads und externe Schriften sind ausgenommen. Die Messwerte beschreiben verschiedene Zeitpunkte und sind getrennt zu vergleichen.

### Kaltstart im Vergleich zu `c081ade`

Lokaler VPS-Build, Edge mit emuliertem Pixel 7 und den Netzbedingungen aus `tools/profile_startup.py`. Drei Kaltstarts je Version, abwechselnd auf demselben Rechner. Die Zeiten sind Mediane. Die Rechnerlast schwankte während der Messung.

| Messpunkt | Vorher | Nach dem Umbau |
|---|---:|---:|
| Anklickbare Vorschau | 410 ms | 337 ms |
| 3D-Eintritt | 6 088 ms | 4 368 ms |
| Spannweite des 3D-Eintritts | 3 985–6 751 ms | 3 917–7 262 ms |
| Bytes bis zum 3D-Eintritt | 797 671 | 754 638 |
| Abgeschlossene Ressourcen ohne HTML | 21 | 24 |

Die kleineren, parallel geladenen Module führen zu drei zusätzlichen Anfragen. Der Download bis zum Eintritt sank in diesen Läufen um 5,4 %. Die Messung umfasst das erste gezeichnete 3D-Bild. Das spätere Nachladen während des Besuchs und die Bildrate auf echten Mobilgeräten müssen separat beurteilt werden.

### Rundgang nach dem Umbau

Je ein Durchlauf von `tools/profile_gallery.py` pro Version in Edge. Die Werte zeigen die mittleren FPS je Abschnitt vor und nach dem Umbau. Der Server liefert die Dateien hier ohne Komprimierung und ohne künstliche Netzwerkdrosselung aus. Alle vier Profile liefen auf derselben Hardware mit wechselnder Auslastung.

| Profil | Eingang | Lichthof | Terrasse | Vorplatz |
|---|---:|---:|---:|---:|
| Pixel 7 | 47,9 → 59,9 | 48,3 → 47,9 | 60,6 → 60,1 | 10,8 → 60,4 |
| iPhone 13 | 54,8 → 39,7 | 50,5 → 49,1 | 60,1 → 60,0 | 60,0 → 59,9 |
| Laptop | 47,2 → 38,7 | 38,6 → 25,5 | 58,1 → 57,9 | 49,9 → 59,3 |
| Desktop | 24,4 → 25,3 | 21,5 → 21,8 | 41,9 → 37,3 | 29,6 → 35,9 |

Die Einzelmessungen belegen keinen durchgängigen Gewinn bei der Bildrate. Am meisten Arbeit bleibt im Lichthof. Dort sank die interne Auflösung beim Laptop im letzten Lauf von 920 320 auf 763 075 Pixel. Der Desktop blieb während der Messung auf High-End. Alle vier Profile luden die erwarteten Modelle für Lichthof und Vorplatz.

### Automatische Grafikqualität

Die Automatik wählt „Mobil“ auch für Intel HD/UHD, Software-Rendering und Geräte mit höchstens vier gemeldeten logischen Kernen und höchstens 4 GB gemeldetem Speicher. Die Bildschirmauflösung für Bedienelemente und die Werkansicht bleibt erhalten. Die 3D-Szene verwendet folgende Obergrenzen.

| Stufe | Pixel pro 3D-Bild | Gleichzeitige Bildabrufe | Voll aufgelöste Gemälde im Cache |
|---|---:|---:|---:|
| Mobil | 921 600 | 3 | 8 |
| Mittel | 1 500 000 | 5 | 28 |
| High-End | 8 294 400 | 8 | 120 |
| Ultra | 9 437 184 | 14 | 200 |

Bei der Suche, im Grundriss, im Katalog und in der Werkansicht pausiert die Szene. Laufende Textur-Uploads können abschliessen. Beim Wechsel des Tabs verwirft die Automatik die unterbrochene Messung.

- **Mobil** hält bei 30 FPS die Auflösung. Unter Last sinkt die interne Auflösung schrittweise bis auf 58 % je Achse. Unter 80 % entfallen die acht Zeichenaufrufe für Bloom. Die Schilder beider Flügel verwenden je 1024 × 1024 Pixel. Der Schieberegler in der Touch-Leiste öffnet die Qualitätsauswahl einschliesslich „Auto“.
- **Mittel und High-End** reduzieren bei anhaltend niedriger Bildrate zuerst die Auflösung. Reicht das nicht aus, kann die Automatik eine Stufe zurückschalten. Die Auflösung steigt nach zwei stabilen Messfenstern wieder an.
- **Ultra** wird auf Geräten mit High-End-Startprofil nach vier stabilen Messfenstern von je 2,5 Sekunden bei voller Auflösung aktiv. Jedes Fenster braucht mindestens 56 FPS und höchstens 4 % der Frames über 25 ms. Im Datensparmodus ist der automatische Aufstieg zu Ultra gesperrt. Ultra erhöht auf gewöhnlichen 1×-Displays die Abtastung auf 1,25× pro Achse und verwendet feinere Raumreflexionen, mehr Umgebungsverdeckung und höher aufgelöste Oberflächen. Bei zwei Fenstern unter 48 FPS kehrt die Automatik zu High-End zurück und wartet mindestens eine Minute mit dem nächsten Versuch.

Die manuelle Stufenwahl setzt die Automatik aus. Auf dem Desktop wechselt die Schaltfläche durch die vier Stufen. Auf Touch-Geräten schaltet „Auto“ die Automatik wieder ein. Ein Neuladen startet auf allen Geräten mit Automatik.

Für 3D-Modelle sind im Mobilprofil zwei gleichzeitige Ladevorgänge erlaubt, sonst drei. Sobald ein Platz frei wird, prüft die Warteschlange Position und Blickrichtung erneut. So kann sie auch zwischen zwei Bildern das nächste Modell anfordern und nach einem Ortswechsel die neue Umgebung bevorzugen.

### Mobile Dateien erneuern

`node tools/build_mobile.mjs` erzeugt aus den Originalen die in `lib/museum/mobile-assets.json` festgelegten Modell- und Texturvarianten. Das Werkzeug ruft die im Skript versionierten Programme über `pnpm dlx` ab. Die abgeleiteten Dateien sind eingecheckt und werden beim Website-Build direkt übernommen. Das Startprofil bestimmt die Modellvarianten. Beim Hochstufen lädt der Texturstream höher aufgelöste Oberflächen nach und tauscht sie nach dem Dekodieren aus. Beim Herunterstufen bleiben bereits geladene Karten erhalten. Neue Abrufe berücksichtigen die reduzierte Stufe.

Für die sechs Normalmaps beansprucht WebP bei 512 Pixeln Breite insgesamt 364 kB. Ein lokaler Vergleich mit Basis Universal 1.16.4 und den Optionen `-ktx2 -mipmap -linear -uastc` ergab 1,74 MB zuzüglich der Decoderdateien. WebP bleibt für diese Karten die kleinere Downloadvariante. Ein möglicher Vorteil komprimierter GPU-Texturen beim Grafikspeicher wurde nicht gemessen.

## Frühere Messungen vor dem Umbau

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

### Phase 6 im Vergleich zu `6abca0e`

Lokale Einzelmessung mit Edge auf demselben Rechner. Die FPS-Spanne zeigt den kleinsten und grössten Mittelwert der vier Streckenabschnitte. Die Pixelzahl wurde am Ende des Eingangsabschnitts abgelesen, nach der automatischen Anpassung.

| Profil | 3D-Pixel vorher → nachher | Daten bis Routenende | FPS vorher → nachher |
|---|---:|---:|---:|
| Pixel 7 | 629 392 → 496 964 | 14,88 → 14,26 MB | 58,5–60,0 → 57,6–60,0 |
| Laptop | 1 585 920 → 920 320 | 18,66 → 14,26 MB | 28,3–60,1 → 54,2–60,0 |
| Desktop | 762 420 → 762 420 | 22,36 → 22,36 MB | 40,8–60,6 → 38,5–60,1 |

Beim Laptop fiel das 95. Perzentil der Framezeiten im Lichthof von 65 auf 24 ms. Beim Pixel 7 blieb sie bei 21 ms. Der längste Frame direkt beim Wechsel in den Lichthof dauerte dort 66 statt 48 ms. Im zusätzlichen iPhone-13-Profil lagen die Mittelwerte bei 58,4–60,0 FPS. Rechnerlast, Nachladen und adaptive Auflösung beeinflussen die Messung. Tests auf echten Mobilgeräten und einem schwachen Laptop stehen aus.
