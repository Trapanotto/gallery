# Kunsthalle Trapanotto

Eine begehbare Kunsthalle am Alpensee: 200 Gemälde in 20 Sälen, ein Lichthof mit Baum und Wasserbecken, eine Seeterrasse. Läuft im Browser auf Telefon, Tablet und Desktop.

**<https://trapanotto.github.io/gallery/>**

## Bedienung

| | Touch | Maus und Tastatur |
|---|---|---|
| Gehen | links ziehen oder Boden antippen | WASD, Pfeil auf/ab oder Boden anklicken, Umschalt zum Rennen |
| Umsehen | rechts ziehen | ziehen, Pfeil links/rechts |
| Bild ansehen | antippen, wischen zum Blättern | anklicken oder Enter, Pfeile zum Blättern |
| Sammlung | Knopf oben rechts | M |

Links: `?work=5-8` öffnet ein Werk im Saal, `?mode=2d` die Sammlung ohne 3D, `?lang=en` die englische Fassung, `?q=0|1|2` erzwingt eine Grafikstufe. Ohne WebGL 2 erscheint automatisch die Sammlung.

## Wie es schnell bleibt

- **Vorberechnetes Licht.** `tools/light.ts` verfolgt Licht mit allen Rückwürfen einmalig offline. Zur Laufzeit ist es ein Texturzugriff; ein schwaches Telefon zeigt dasselbe Licht wie ein Gaming-PC. Nur die Sonne in Lichthof und Terrasse wird live schattiert, aus einer einmal gezeichneten Schattenkarte.
- **Eigene kleine WebGL-2-Engine** ohne Bibliotheken. Jeder Saal ist ein Zeichenaufruf, gezeichnet wird nur, was durch die Türen sichtbar ist.
- **Bilder in drei Grössen.** Kontaktbogen pro Saal, 512 px beim Betreten, volle Auflösung in der Nahansicht. Pro Frame wird höchstens ein Bild auf die GPU geladen.
- **Ruhe.** Steht der Besucher in einem Saal still, wird nichts gezeichnet.

| Stufe | Geräte | Umfang |
|---|---|---|
| einfach | ältere Telefone, Intel UHD | vorberechnetes Licht, einfache Spiegelungen |
| mittel | aktuelle Telefone, Iris Xe | dazu Oberflächenrelief, echte Bodenspiegelung, Firnisglanz |
| hoch | Apple M, GeForce, Radeon | dazu HDR mit 4× MSAA, Bloom, Lichtstrahlen, weiche Schatten, 2K-Pixeldichte |

`src/quality.ts` wählt die Stufe nach der Grafikkarte und passt danach laufend zuerst die Auflösung, zuletzt die Stufe an.

## Entwickeln

```sh
npm install
npm run dev
npm test                 # Hängung, Wege, Kollision, Lightmap
npm run build            # dist/, läuft unter jedem Pfad
npm run test:browser     # Rundgang durch den gebauten Stand
```

`src/world.ts` beschreibt das ganze Gebäude und `src/rooms.ts` die Säle. Beide speisen Darstellung, Kollision und Lichtberechnung. Nach einer Änderung an Wänden, Farben oder Decken das Licht neu berechnen:

```sh
npm run bake:light       # public/light/ und das Licht der Skulpturen
```

| Werkzeug | Quelle | Ergebnis |
|---|---|---|
| `tools/art.ts` | `sources/art/`, `sources/works.json` | `public/art/`, `public/works.json` |
| `tools/surfaces.ts` | `sources/surfaces/` | `public/surface-*.webp`, `public/detail-*.webp` |
| `tools/models.ts` | `sources/models/` | `public/models/` (danach `bake:light`) |
| `tools/panorama.ts` | Shader | `public/pano*.webp` |

Die Blender-Dateien der Skulpturen liegen in `sources/blender/`.

## Veröffentlichen

Jeder Push auf `main` läuft durch `.github/workflows/pages.yml`: Tests, Build, Rundgang in Chromium, dann GitHub Pages. Die frühere Fassung mit Three.js und React ist Commit `163d17b`.
