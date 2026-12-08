# Every plugin wears one calm cover; the site's plugin directory is cards with category tabs

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `ui`, `web`, `landing`, `server`
- **PR:** [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073)

[中文版](2026-12-08-calm-covers.zh.md)

Plugin covers in the Web App's market and on the public site are now one unified cover drawn by the page: the theme's calm field (a pale neutral in light, a deep neutral in dark, in every theme) with the plugin's icon on a rounded tile in the middle. The per-plugin hue, the motifs, the corner logo and the authored cover pictures are gone, so a row of covers differs only by its icons, and a third-party plugin looks the same as a built-in one. A line icon is drawn in the surrounding ink, a picture icon fills the tile, and a plugin with no icon shows the plugin glyph. Screenshots still show in a plugin's detail.

The build no longer ships the built-in plugins' cover pictures: `library/plugin/src/market-covers/`, the module that served them and their copy steps in the server, desktop and hot-push builds are removed, and `scripts/sync-market-assets.mjs` now copies only the market document. The server no longer answers a `cover` from `/api/plugins/market`, the embedded `builtin-market.json` no longer carries one, and a market document that still does is accepted as before (see [the backward-compatibility note](2026-12-08-backward-compatibility.md)).

The public site's plugin directory is in card mode only. It has one row of category tabs and a search box; the facets, the sort control and the card/list switch are removed. Each card shows the cover inset at the top, then the name, one line of description, at most two tags, and a quiet line with the author and the version.
