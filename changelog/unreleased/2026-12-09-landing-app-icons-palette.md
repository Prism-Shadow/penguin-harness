# The home page's App Center mock draws its apps as the product now does

- **Date:** 2026-12-09
- **Type:** fix
- **Scope:** `landing`

[中文版](2026-12-09-landing-app-icons-palette.zh.md)

The App Center scene on the home page, and the app marks the Harness OS and RSI sections reuse from it, now draw every app with the product's app icons from [#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076) instead of the old two-colour glyph tiles.

- The apps the product ships (Models, Plugins, Machines, Cost Center, Terminal, Browser, the Self-Evolution Workbench, AI Slides, Image Studio and Support) wear their crafted drawing on the calm tactile tile (`AppTileIcon`).
- The demo's agent-built apps wear their line icon on the default white tile in the default ink, as the product draws a third party's monochrome icon.
- The scene declares the app tile tokens of the default theme for light and dark, since the public site does not load the app's themes.
