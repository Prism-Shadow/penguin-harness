# Every app and plugin gets a full-colour, phone-style icon, and a plugin without a screenshot wears its icon as its cover

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `ui`, `web`, `landing`
- **PR:** [#2097](https://github.com/Prism-Shadow/penguin-harness/pull/2097)

[中文版](2026-12-09-app-icons-ios.zh.md)

The app icons are redrawn after a phone's home screen. Each app now has its own designed, full-colour icon instead of a coloured line drawing on a mostly white or silver tile.

- **The style:** each icon is one crafted object, large and centred, in two or three tones of one or two hues, plus at most one small accent. The light comes from the top. The object casts one soft shadow in the tile's own shade. Nothing is thinner than two grid units, so every icon still reads at 20 px.
- **The tiles:** about half the icons sit on a saturated tile with a white object; the other half sit on the white tile with a vivid object.
  - Saturated: Agents blue, the plugin market green, memory and the model library purple, the cost centre yellow, AI Slides orange, messaging sky, traces teal, and the terminal graphite.
  - White: the App Center, Files, Schedules, the browser, machines, the task manager, storage, the image studio, the support desk and the Self-Evolution Workbench.
  - There are ten tiles in all: white, graphite and eight saturated hues.
- **Fixed colours:** an icon's colours are now its own, the same in every theme and mode, like a phone app's icon. They come from one palette in the UI package (`app-art-palette.ts`), with ten pigment ramps of six tones each and the ten tiles. The theme still gives the icon its corner and the shadow it casts on the page. The themed `--ui-app-tile-ink`, `--ui-app-hue-*` and `--ui-app-ink-*` tokens are removed; only `--ui-app-tile-shadow` and `-shadow-sm` remain.
- **The drawings:** every system app, every plugin we ship and the default app icon are redrawn. A layer now names its paint directly: one colour, a top-to-bottom pair, or a radial pair for a sphere. A layer may also bleed to the tile's edge. The sidebar's round mark and the bare line glyph come from the same registry as before. The RSI toolkits share one toolbox, each in its own colour, as the four sandbox backends share one shield. The model library is an isometric box rather than a chip, and its nav entry draws the same box (new `cube` glyph). The default app icon is the blank icon's template, a pale grey square with its guide circle, corner lines and a blue dot (new `appTemplate` glyph), so it no longer looks like the App Center's four tiles. The model development plugin is a small neural network, so it does not collide with the model library's box.
- **Third-party marks:** an app or plugin we do not ship that brings a monochrome SVG icon is now drawn as that mark in white on a saturated tile. Before, every such icon was masked in blue on the white tile. The tile comes from the app's id (or the icon's address) by a stable hash over eight hues, so an App Center full of agent-built apps looks as varied as ours, and one app keeps its tile on every surface. If the mark fails to load, the default app glyph stands in on that tile.
- **Covers:** a plugin without a screenshot cover now wears its app icon, large in the middle of a field tinted with the icon's own hue. This replaces the monochrome glyph on a plain field, in both the in-app plugin market's cards and the landing site's plugin pages. Our plugins show their full-colour drawing; another scope's plugin never takes ours, even if its short name matches. A third party's picture icon fills the tile on the untinted field, its monochrome SVG is its mark on its hashed tile, and with no icon it shows the default app icon. The four screenshot covers stay.
- **Site entry:** the UI package's site entry now exports `AppTileIcon`, `appArtOf`, `pluginArtOf` and `DEFAULT_APP_ART`, so a public page can draw an app as the product does. `site.css` sets the tile shadow.
