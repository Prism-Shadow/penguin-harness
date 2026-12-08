# Every app icon shares one style: a white glyph on the app's own system colour

- **Date:** 2026-12-08
- **Type:** feat
- **Scope:** `ui`, `web`
- **PR:** [#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)

[中文版](2026-12-08-app-icon-style.zh.md)

Every place that draws an app entry now uses the UI package's new `AppTileIcon`:

- the App Center's tiles and folder previews;
- the sidebar's app rows;
- a dock's tab strip, its "+" menu and its start page;
- the floating launcher ball's fan of shortcuts;
- the system Agent's app list;
- an Agent's workbench rows.

The icon is one shared tile with a white line glyph on it, filled with the app's own colour, as on a desktop's system apps.

- **The tile:** every app gets the same shape, size scale and light: a soft vertical gradient, a top highlight and a soft shadow.
- **The colour:** each app gets one hue from a single palette of eleven (graphite, blue, indigo, purple, pink, red, orange, amber, green, teal, cyan). Hues follow what the app is, for example a graphite terminal, a blue browser and a red schedule. Apps that sit next to each other get different hues. An app the table does not name, such as a third party's, gets a stable hue picked from its id.
- **One table:** one table in the Web App (`lib/app-marks.ts`) maps each app to its colour and glyph, and every surface reads it. The launcher's fan, the dock's tabs, its "+" menu and its start page show an entry with the same glyph, colour and order.
- **The current app:** a selected dock tab or the app on screen in the sidebar keeps its colour and gains a halo in it. It no longer turns the accent colour.
- **An app's own icon:** it is the glyph only when it is a monochrome SVG. A coloured or raster icon gives way to a glyph:
  - a system app or a session tool shows its own glyph;
  - each workbench our plugins ship has its own glyph, chosen by the plugin that installed it and the workbench's id. AI Slides shows a monitor, Image Studio an image, Support a question mark in a circle and the Self-Evolution Workbench a gauge. Copies already installed show it too;
  - any other app shows the app window glyph (the anvil on an Agent's workbench rows).

The tile comes from new theme tokens:

- `--ui-app-tile-ink`, `-shadow` and `-shadow-sm`;
- a top and a bottom stop for each hue, `--ui-app-hue-<hue>-top` and `-bottom`.

Each built-in theme sets them in both modes. Console's tile is square and ruled, and Doodle's has an inked edge. A contrast test checks that the white glyph is at least 3:1 on each hue's bottom stop.

- **Dock tabs and "+" menu rows:** they lead with a 16px tile.
- **Sidebar app rows:** they lead with a 20px tile.
- **The launcher's fan:** each app entry holds a 28px tile.
- **Pure actions such as close, collapse and hiding the launcher:** they stay flat icons.

`GlyphAppIcon` is replaced by `AppTileIcon`. The gallery's Foundations › Icons page shows the tile at every size and state, and a twelve-app home screen in the palette.
