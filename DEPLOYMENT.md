# GitHub Pages und VPS

Quelle: <https://github.com/Trapanotto/gallery>

GitHub Pages wird über GitHub Actions aus `main` veröffentlicht. Der Workflow benötigt `contents: read` zum Bauen sowie `pages: write` und `id-token: write` für die Veröffentlichung. Die Pages-Einstellung des Repositorys lautet „GitHub Actions“.

Die Pages-Version liegt unter <https://trapanotto.github.io/gallery/>. Vite setzt ihren Basispfad auf `/gallery/`; `lib/assets.ts` wendet denselben Pfad auf Gemälde, Modelle und Texturen an.

Für die vorhandene eigene Domain <https://gallery.trapanotto.ch/> gilt weiterhin der separate VPS-Build (`pnpm build:vps`, Ausgabe `dist-vps/`). Ein Pages-Deployment verändert weder den VPS noch dessen DNS-Einträge.

Nach einem neuen Blender-Export die passenden Optimierungswerkzeuge aus `tools/` verwenden. Die bereits komprimierten GLBs in `public/models/` sind Teil dieses Repositorys und werden beim normalen Website-Build unverändert übernommen.

## Versionsvergleich

Beide Vite-Builds hinterlegen den Git-Commit als Meta-Tag `gallery-revision` in der jeweiligen `index.html`. Lokale Änderungen ergeben den Zusatz `-dirty`, fehlende Git-Informationen den Wert `unknown`. Für Releases aus einem sauberen Checkout bauen.

```sh
pnpm check:deployments
```

Der Befehl liest die Startseiten von GitHub Pages und VPS und gibt Commit und Einstiegsskript aus. Zwei optionale URL-Argumente ersetzen die Standardadressen in dieser Reihenfolge.

| Exitcode | Bedeutung |
|---|---|
| 0 | Beide Startseiten melden denselben vollständigen Commit. |
| 1 | Die gemeldeten Commits unterscheiden sich. |
| 2 | Mindestens eine Seite ist nicht erreichbar, hat keine eindeutige Revision oder kein erkennbares Einstiegsskript. |

Bei älteren Releases ohne Versionsangabe dienen die Skriptnamen als Hinweis. Wegen der unterschiedlichen Basispfade können die Dateinamen auch bei identischem Quellstand abweichen. Der Vergleich prüft die Angaben der Startseiten und keine einzelnen Bild- oder Modelldateien.

Für einen Abgleich des VPS mit Pages den gewünschten Commit auschecken, `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test` und `pnpm build:vps` ausführen. Vor dem Umschalten das bisherige Release für einen Rückwechsel aufbewahren. Nach der separaten Veröffentlichung von `dist-vps/` den Versionsvergleich und den Einstieg erneut prüfen.
