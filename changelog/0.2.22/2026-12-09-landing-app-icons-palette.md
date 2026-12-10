# The home page's App Center mock draws its apps as the product now does

- **Date:** 2026-12-09
- **Type:** fix
- **Scope:** `landing`
- **PR:** [#2092](https://github.com/Prism-Shadow/penguin-harness/pull/2092)

[中文版](2026-12-09-landing-app-icons-palette.zh.md)

The App Center scene on the home page, and the app marks the Harness OS and RSI sections reuse from it, now draw every app with the product's full-colour app icons from [#2097](https://github.com/Prism-Shadow/penguin-harness/pull/2097) instead of the old two-colour glyph tiles.

- The apps the product ships (Models, Plugins, Machines, Cost Center, Terminal, Browser, the Self-Evolution Workbench, AI Slides, Image Studio and Support) wear their own full-colour icon (`AppTileIcon`).
- The demo's agent-built apps wear their line icon in white on a saturated tile picked from its name, as the product draws a third party's monochrome icon.
- The scene declares the shadow an icon casts, as the default theme sets it in light and dark, since the public site does not load the app's themes; an icon's colours are its own.
