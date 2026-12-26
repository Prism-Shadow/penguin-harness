# An open browser page no longer keeps the app busy

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`, `browser-automation`

[中文版](2026-12-23-browser-page-at-rest-costs-no-frames.zh.md)

With a page open in the built-in browser's panel, the app no longer works in every frame while nothing moves.

## Details

- The page lies over its panel by coordinates, and the app looked for the panel's place in every frame for as long as the panel was on screen. It now does so only while something moves: the panel or the window changes its size, a box around the panel scrolls, slides or gets a cover, or the panel turns up in another place.
- A change of the panel's size places the page in the same frame.
