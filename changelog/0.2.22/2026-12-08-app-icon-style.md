# Every app and plugin of ours gets its own crafted icon, drawn on a calm tactile tile in the App Center and the sidebar and as a line glyph elsewhere

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `ui`, `web`
- **PR:** [#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)

[中文版](2026-12-08-app-icon-style.zh.md)

Each app now has one drawing, designed on its own, and every surface shows that drawing in its own form.

- **The drawings:** each app and each of our plugins has a layered drawing (`AppArt`) on a 48-unit grid, its subject inside a 4–44 safe area and lit from above. A drawing has two to five layers, and each layer's role picks its paint:
  - body: the ink's two-tone gradient;
  - tint: its light tone;
  - face: a near-white plane;
  - detail: its deep tone, kept small;
  - accent: at most one, in blue, green, amber or red.

  Shapes are chunky, never hairlines, and each drawing carries one metaphor: a robot head for the Agents, a brain for memory, a chip for the model library, a puzzle piece for the plugin market. Amber drawings take the amber tile's clean stops for their large planes, so they never read brown. Silhouettes stay distinct at 16–20 px and in greyscale. Every colour is derived from the app tokens; no token is added.
- **App Center** (the grid, folder previews, the new-folder dialog), the settings rows that list an Agent's apps, and the plugin market's cards and rows for our plugins use `AppTileIcon`: the drawing on one shared tactile tile.
  - **The tile:** every app gets the same shape, size scale and material: a soft top-to-bottom light falloff, a faint top highlight and a soft contact shadow. The material stays on the tile and is never part of a drawing.
  - **The palette:** mostly neutral. There are six tiles: white, silver and graphite, plus blue, green and amber as accents. Most apps sit on white or silver. The terminal and the model library sit on graphite. Only the browser, the plugin market and memory wear an accent tile, each with a white drawing. Red is only ever a small accent.
- **Sidebar app rows** use `AppFaviconIcon`: a compact version of the same drawing on a small disc of the same material, on the row's text line, the way a browser tab shows a favicon. The small layers drop out at this size, and a drawing that would still blur at 14 px has its own bolder mark of the same metaphor (`mark`).
- **A dock's tabs, "+" menu and start page, the floating launcher's fan, and the page workspace's menu of an Agent's apps** draw the line glyph of the same metaphor (`AppGlyphIcon`), bare, at the ordinary icon sizes.
- **One registry:** the drawings live in the UI package's `app-art-registry`. `APP_ART` is looked up by app id and `PLUGIN_ART` by our plugin's short name. `lib/app-marks.ts` in the Web App only maps an entry to its app id. Two cases share a drawing with something else:
  - a plugin that ships a single app, such as AI Slides or the Self-Evolution Workbench, shares that app's drawing;
  - the four sandbox backends share one shield, each in its own ink, with a different mark inside it.
- **Third-party apps and plugins** get no drawing. A monochrome SVG icon is masked in the default ink on the default white tile, filling the artwork's box so it reads at the same size as our drawings. A coloured, raster or broken icon falls back to the default app icon.
- **Default app icon:** building blocks with one block lifted off (`DEFAULT_APP_ART`; its line glyph is `DEFAULT_APP_GLYPH`). It sits on the white tile in blue, is the same for every such app, and appears in each surface's form; it replaces the anvil on an Agent's workbench rows. No surface draws a letter monogram.

The tile comes from new theme tokens: `--ui-app-tile-ink`, `-shadow` and `-shadow-sm`; `--ui-app-hue-<tile>-top` and `-bottom`; and `--ui-app-ink-<ink>`. Each built-in theme sets them in both modes. In dark mode the white and silver tiles are toned down to the surface. Console's tile is square and ruled, and Doodle's has an inked edge.

`GlyphAppIcon` is replaced by `AppTileIcon`, `AppFaviconIcon` and `AppGlyphIcon`. The gallery's Foundations › Icons page shows a home screen and a contact sheet with every drawing at 128, 64, 32, 20 and 16 px in all three forms, plus a greyscale row.
