# Book of Truth — local copy

A complete offline snapshot of the **Book of Truth Mission** website at <https://www.botmission.org/index.php>.

Captured 2026-12-14: 1510 pages (Introduction, Volumes I–V, Crusade Prayers, Litanies).

## Where to read

- **Browsable offline site:** open [`site/index.html`](site/index.html) in any browser (works from `file://`, includes full-text search, the Downloads section, and a Light / Dark / System colour-mode switch in the header).
- **Markdown mirror:** [`book-of-truth/index.md`](book-of-truth/index.md) — one Markdown file per message, organised by volume and category, plus [`book-of-truth/resources/`](book-of-truth/resources/README.md) for the downloaded PDFs converted to Markdown.
- **Structured data:** [`data/messages.json`](data/messages.json) and [`data/resources.json`](data/resources.json) — all pages/resources with titles, dates, categories, HTML and text.
- **Original files:** [`raw/`](raw/) — raw source HTML for every page and category listing, plus the original PDFs in `raw/resources/files/`.

## Layout

- `scripts/crawl-listings.mjs` — downloads the index and category listings, builds `data/catalog.json`.
- `scripts/crawl-pages.mjs` — downloads every page to `raw/pages/<slug>.html` (resumable).
- `scripts/crawl-resources.mjs` — downloads the Downloads/Resources section (`raw/resources/`, `data/resources.json`; resumable).
- `scripts/build.mjs` — parses raw pages and generates `book-of-truth/`, `site/`, and `data/messages.json`; then runs the resources build if `data/resources.json` exists.
- `scripts/build-resources.mjs` — converts the resource PDFs (already converted with the PDF-to-Markdown skill) into `book-of-truth/resources/`, `site/resources/`, and updates search.

## Notes

- All content is reproduced from the source site; copyright and all rights remain with the original publisher.
- This is an unofficial personal archive, provided as-is, and does not imply endorsement of the content.
- The source site's "Other Book of Truth Prayers" category is empty; it is included for completeness.
- The source site notes on resource downloads: "The file may be downloaded for your personal use. Modifications in any form are not permitted." The converted Markdown/HTML is a format conversion for personal offline reading only.
