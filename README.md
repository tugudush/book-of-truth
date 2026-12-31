# Book of Truth — local copy

A complete offline snapshot of the **Book of Truth Mission** website at <https://www.botmission.org/index.php>.

Captured 2026-12-14: 1510 pages (Introduction, Volumes I–V, Crusade Prayers, Litanies) plus 61 downloadable resources.

## Web app (Astro + Vite)

```sh
npm install
npm run dev      # start local Astro dev server (http://localhost:4321)
npm run build    # build static site to dist/
npm run preview  # preview the built dist/ site
npm run typecheck  # run Astro & TypeScript type-checks
npm run check      # alias for typecheck
npm run lint       # run ESLint
npm run format     # format files with Prettier
npm test           # run unit tests
```

Includes full-text client-side search (`/search`) with phrase matching, content/section filters, date-range filtering, and incremental results, local browser bookmarks (`/bookmarks`) stored in `localStorage`, all volumes/prayers/litanies, the Downloads & Resources section with converted text + original PDFs, and a Light / Dark / System colour-mode switch in the header.

## Where to read

- **Web app:** run `npm run dev` (or build with `npm run build` and serve `dist/`).
- **Markdown mirror:** [`book-of-truth/index.md`](book-of-truth/index.md) — one Markdown file per message, organised by volume and category, plus [`book-of-truth/resources/`](book-of-truth/resources/README.md) for the downloaded PDFs converted to Markdown.
- **Structured data:** [`data/messages.json`](data/messages.json) and [`data/resources.json`](data/resources.json) — all pages/resources with titles, dates, categories, HTML and text.
- **Original PDFs:** [`assets/resources/files/`](assets/resources/files/) — the 61 downloadable PDFs from the source site's Downloads section.

## Layout

- `src/` — Astro pages, layouts, components, styles, and TypeScript archive/markdown helpers.
- `scripts/sync-assets.mjs` — syncs PDFs from `assets/resources/files/` and extracted resource images into `public/resources/` before `dev`/`build`.
- `assets/resources/files/` — the original downloadable PDFs (tracked; the crawl tooling is no longer part of this repo, so `data/` and `book-of-truth/` are frozen snapshots).

## Notes

- All content is reproduced from the source site; copyright and all rights remain with the original publisher.
- This is an unofficial personal archive, provided as-is, and does not imply endorsement of the content.
- The source site's "Other Book of Truth Prayers" category is empty; it is included for completeness.
- The source site notes on resource downloads: "The file may be downloaded for your personal use. Modifications in any form are not permitted." The converted Markdown/HTML is a format conversion for personal offline reading only.
