# App Center icons wear each app's system colour; every other surface draws the same glyph without it

- **Date:** 2026-12-08
- **Type:** feat
- **Scope:** `ui`, `web`
- **PR:** [#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)

[中文版](2026-12-08-app-icon-style.zh.md)

An app entry now has one glyph on every surface. Only the App Center draws it on a coloured tile.

- **App Center** (the grid, folder previews, the new-folder dialog) and the settings rows that list an Agent's apps: the UI package's new `AppTileIcon`. It is one shared tile with a white line glyph, filled with the app's own colour, as on a desktop's system apps.
  - **The tile:** every app gets the same shape, size scale and light: a soft vertical gradient, a top highlight and a soft shadow.
  - **The colour:** each app gets one hue from a single palette of eleven (graphite, blue, indigo, purple, pink, red, orange, amber, green, teal, cyan). Hues follow what the app is, for example a graphite terminal, a blue browser and a red schedule. Apps that sit next to each other get different hues. An app the table does not name, such as a third party's, gets a stable hue picked from its id.
- **Sidebar app rows:** the app's glyph in a small, quiet circle on the row's text line, the way a browser tab shows a favicon (`AppFaviconIcon`). The circle is a faint wash of the row's text colour and carries no app colour. The selected row's fill marks the app on screen.
- **A dock's tabs, "+" menu and start page, the floating launcher's fan, and the page workspace's menu of an Agent's apps:** the bare glyph (`AppGlyphIcon`), with no tile, background or colour, at the ordinary icon sizes. The start page loses its neutral tiles (`LaunchGlyph`).
- **One table:** one table in the Web App (`lib/app-marks.ts`) maps each app to its colour and glyph, and every surface reads it. `appGlyphOf` picks the glyph: a system app's page glyph, else the mapped glyph, else the app window glyph.
- **An app's own icon:** it is the glyph only when it is a monochrome SVG. A coloured or raster icon gives way to a glyph:
  - a system app or a session tool shows its own glyph;
  - each workbench our plugins ship has its own glyph, chosen by the plugin that installed it and the workbench's id. AI Slides shows a monitor, Image Studio an image, Support a question mark in a circle and the Self-Evolution Workbench a gauge. Copies already installed show it too;
  - any other app shows the app window glyph (the anvil on an Agent's workbench settings rows).

The tile comes from new theme tokens:

- `--ui-app-tile-ink`, `-shadow` and `-shadow-sm`;
- a top and a bottom stop for each hue, `--ui-app-hue-<hue>-top` and `-bottom`.

Each built-in theme sets them in both modes. Console's tile is square and ruled, and Doodle's has an inked edge. A contrast test checks that the white glyph is at least 3:1 on each hue's bottom stop.

`GlyphAppIcon` is replaced by `AppTileIcon`, `AppFaviconIcon` and `AppGlyphIcon`. The gallery's Foundations › Icons page shows the three forms at their sizes, and a twelve-app home screen in the palette over the same apps' sidebar marks.
