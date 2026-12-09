# App icons sit on a calm, tactile tile in the App Center and the sidebar; other surfaces draw the same glyph bare

- **Date:** 2026-12-08
- **Type:** feat
- **Scope:** `ui`, `web`
- **PR:** [#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)

[中文版](2026-12-08-app-icon-style.zh.md)

An app entry now has one glyph and one tile on every surface. The App Center draws it on a tile and the sidebar on a small disc of the same material.

- **App Center** (the grid, folder previews, the new-folder dialog) and the settings rows that list an Agent's apps: the UI package's new `AppTileIcon`, one shared tactile tile with the app's line glyph, after a phone launcher's icons.
  - **The tile:** every app gets the same shape, size scale and material: a soft top-to-bottom light falloff, a faint top highlight and a soft contact shadow.
  - **The palette:** mostly neutral. Six tiles: white, silver and graphite, and three accents, blue, green and amber. Most apps sit on a white or silver tile with the glyph in colour (one ink each: blue, green, amber, graphite, or red, which is only ever an ink). The terminal and the model library sit on graphite. Only three of the most used apps wear an accent tile with a white glyph: the browser blue, the plugin market green and memory amber. An app the table does not name, such as a third party's, wears the default app icon's tile.
- **Sidebar app rows:** the app's glyph on a small round disc, on the row's text line, the way a browser tab shows a favicon (`AppFaviconIcon`). The disc is the tile's material at a row's size: the same tile, glyph colour and a tight shadow, so an app looks the same in the sidebar as on its App Center tile. The selected row keeps its ordinary fill, and a row that does not open fades.
- **A dock's tabs, "+" menu and start page, the floating launcher's fan, and the page workspace's menu of an Agent's apps:** the bare glyph (`AppGlyphIcon`), with no tile, background or colour, at the ordinary icon sizes. The start page loses its neutral tiles (`LaunchGlyph`).
- **One table:** one table in the Web App (`lib/app-marks.ts`) maps each app to its tile, glyph colour and glyph, and every surface reads it. `appGlyphOf` picks the glyph: a system app's page glyph, else the mapped glyph, else the default app icon.
- **An app's own icon:** it is the glyph only when it is a monochrome SVG. A coloured or raster icon gives way to a glyph:
  - a system app or a session tool shows its own glyph;
  - each workbench our plugins ship has its own glyph, chosen by the plugin that installed it and the workbench's id. AI Slides shows a monitor, Image Studio an image, Support a question mark in a circle and the Self-Evolution Workbench a gauge. Copies already installed show it too;
  - any other app shows the default app icon (the anvil on an Agent's workbench settings rows).

The tile comes from new theme tokens:

- `--ui-app-tile-ink` (the white glyph), `-shadow` and `-shadow-sm`;
- a top and a bottom stop for each tile, `--ui-app-hue-<tile>-top` and `-bottom`;
- the glyph colours on a light tile, `--ui-app-ink-<ink>`.

Each built-in theme sets them in both modes; in dark mode the white and silver tiles are toned down to the surface so they never glare. Console's tile is square and ruled, and Doodle's has an inked edge. A contrast test checks that every glyph is at least 3:1 on its tile's bottom stop. The tile's light falloff is the one gradient outside data the product draws, kept to the app icon.

- **Default app icon:** an app with no glyph of its own — a third party's or an Agent's workbench, or a plugin app whose own icon is a coloured picture — wears one generic app glyph, three blocks fitted into an L and a fourth lifted off (`ICONS.blocks`, exported as `DEFAULT_APP_GLYPH`), in each surface's form, the way a phone's launcher draws an app without an icon. It sits on the white tile with the glyph in the accent blue (`DEFAULT_APP_HUE`, `DEFAULT_APP_INK`), the same for every such app. `AppTileIcon`, `AppFaviconIcon` and `AppGlyphIcon` draw it when no glyph is given. The conversation start page's app menu draws each app's bare glyph too.

`GlyphAppIcon` is replaced by `AppTileIcon`, `AppFaviconIcon` and `AppGlyphIcon`. The gallery's Foundations › Icons page shows the three forms at their sizes, a twelve-app home screen in the palette over the same apps' sidebar marks, and the default app icon in each form.
