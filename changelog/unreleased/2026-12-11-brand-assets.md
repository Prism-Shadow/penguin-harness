# Brand assets with the PenguinHarness logo files

- **Date:** 2026-12-11
- **Type:** process
- **Scope:** `assets`
- **PR:** [#2150](https://github.com/Prism-Shadow/penguin-harness/pull/2150)

[中文版](2026-12-11-brand-assets.zh.md)

The root `assets/` folder gained the official logo files, modelled on vLLM's media kit. They cover the icon and the horizontal lockup from the penguin.ooo header (icon on the left, "PenguinHarness" on the right). The icon's colours are fixed. On light backgrounds the icon and lockup have a transparent background; on dark backgrounds the icon keeps its white tile and the name turns off-white. All come as SVG and transparent PNG (icon at 256/512/1024 px, lockup at 600/1200/2400 px wide). The name is set in Sora SemiBold (SIL OFL 1.1), a static weight-600 instance of Sora's variable font, and drawn as outlines, so no SVG depends on a font. On light backgrounds the name is Penguin Navy `#0b2963`, the deep stop of the icon's swoosh gradient; on dark backgrounds the name is `#f0f0f0`. `assets/README.md` and `README.zh.md` give a preview table, usage, clear space and minimum size, colours, do and don't, and the font; the root READMEs link to it.

## Details

- `assets/scripts/build.mjs` regenerates every file from `packages/landing/public/penguin-logo.svg` and the Sora SemiBold instance, whose source commit, instancing command and sha256 `assets/README.md` records. Playwright's Chromium lays the name out with the header's metrics (28 px icon, 8 px gap, 15 px name, weight 600, −0.02 em) and rasterises the PNGs. The glyph outlines are read straight from the font file.
- `assets/scripts/png-alpha-bleed.mjs` stores the nearest edge colour under every fully transparent PNG pixel, leaving alpha unchanged. Tools that resize or export without premultiplied alpha, such as LibreOffice's PDF export, therefore draw no dark fringe.
