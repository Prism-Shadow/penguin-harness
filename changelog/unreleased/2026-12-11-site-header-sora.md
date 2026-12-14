# Site header: the product name in Sora SemiBold, navy on light

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `ui`, `landing`, `docs`
- **PR:** [#2156](https://github.com/Prism-Shadow/penguin-harness/pull/2156)

[中文版](2026-12-11-site-header-sora.zh.md)

The header of the landing page, the docs and the gallery now sets "PenguinHarness" as the logo kit does.

- The name is set in **Sora SemiBold (600)** with −0.02em tracking, in navy `#0b2963` on the light theme; the dark theme keeps the site's ink `#f0f0f0`. The icon, the rest of the header and the rest of the sites are unchanged and keep the system font stack.
- The face is self-hosted in `@prismshadow/penguin-ui` (`src/fonts/sora/`): a 1,720-byte WOFF2 holding only the letters of the name, cut by `scripts/build-sora-brand.py` from Sora's variable font at a pinned google/fonts commit, from the same weight-600 instance as the logo kit. It ships with Sora's SIL OFL 1.1 text beside it, and the Web App's Credits page lists it. The landing page and the docs carry it inside their stylesheet; nothing is fetched from a third-party host.
- The name keeps its width while the face loads, so the links beside it never move.
