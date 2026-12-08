# Every app icon shares one style: a monochrome glyph on the theme's tile

- **Date:** 2026-12-08
- **Type:** feat
- **Scope:** `ui`, `web`
- **PR:** [#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)

[中文版](2026-12-08-app-icon-style.zh.md)

App icons no longer come in many colours. Every place that draws one now uses the UI package's new `AppTileIcon`:

- the App Center's tiles and folder previews;
- the sidebar's app rows;
- a dock's start page, its tab strip and its "+" menu;
- the system Agent's app list;
- an Agent's workbench rows.

The icon is a rounded slab with one monochrome line glyph on it.

- **Dark modes:** a graphite slab with a white glyph.
- **Light modes:** a pale slab with a dark glyph.
- **The current app:** a selected dock tab or the app on screen in the sidebar wears the accent. No other app icon has colour.
- **An app's own icon:** it is the glyph only when it is a monochrome SVG. A coloured or raster icon gives way to a glyph:
  - a system app shows its page's glyph;
  - each workbench our plugins ship has its own glyph, chosen by the plugin that installed it and the workbench's id. AI Slides shows a monitor, Image Studio an image, Support a question mark in a circle and the Self-Evolution Workbench a gauge. Copies already installed show it too;
  - any other app shows the app window glyph (the anvil on an Agent's workbench rows).

The slab comes from five new theme tokens, `--ui-app-tile-top`, `-bottom`, `-ink`, `-shadow` and `-shadow-sm`. Each built-in theme sets them in both modes: Console's slab is flat and ruled, and Doodle's has an inked edge. A contrast test holds the glyph at 3:1 on both ends of the slab.

- **Dock tabs and "+" menu rows:** they lead with a 16px tile.
- **Sidebar app rows:** they lead with a 20px tile.
- **Pure actions such as close and collapse:** they stay flat icon buttons.

`GlyphAppIcon` is replaced by `AppTileIcon`. The gallery's Foundations › Icons page shows the tile at every size and state, and a twelve-app home screen.
