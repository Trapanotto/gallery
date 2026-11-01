# GitHub Pages und VPS

Quelle: <https://github.com/Trapanotto/gallery>

GitHub Pages wird über GitHub Actions aus `main` veröffentlicht. Der Workflow benötigt `contents: read` zum Bauen sowie `pages: write` und `id-token: write` für die Veröffentlichung. Die Pages-Einstellung des Repositorys lautet „GitHub Actions“.

Die Pages-Version liegt unter <https://trapanotto.github.io/gallery/>. Vite setzt ihren Basispfad auf `/gallery/`; `lib/assets.ts` wendet denselben Pfad auf Gemälde, Modelle und Texturen an.

Für die vorhandene eigene Domain <https://gallery.trapanotto.ch/> gilt weiterhin der separate VPS-Build (`pnpm build:vps`, Ausgabe `dist-vps/`). Ein Pages-Deployment verändert weder den VPS noch dessen DNS-Einträge.

Nach einem neuen Blender-Export die passenden Optimierungswerkzeuge aus `tools/` verwenden. Die bereits komprimierten GLBs in `public/models/` sind Teil dieses Repositorys und werden beim normalen Website-Build unverändert übernommen.
