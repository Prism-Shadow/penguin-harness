# The themes live in the component kit

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `theme-pack`, `web`, `server`

[中文版](2026-12-25-themes-in-kit.zh.md)

Frost, Primer, Console and Doodle, their fonts, the script that sets a theme before the first paint, and the wallpaper are now parts of `@prismshadow/penguin-kit`. No theme looks different, and themes that people made or imported stay as they are.

## Details

- The kit exports `./theme.css`, `./themes`, `./themes/*`, `./theme-fonts.css`, `./boot` and `./credits`. `penguinThemes()` in `packages/kit/src/themes/vite-plugin.ts` writes the theme files and the fonts' licences into a build.
- The rules an imported theme is checked against moved to `@prismshadow/penguin-theme-pack`, so the server no longer reads them from `@prismshadow/penguin-ui`. The tests of the themes are there too.
- Rules for components that the app no longer draws were left behind in the old library. An installed plugin that draws with `@prismshadow/penguin-ui` keeps its look: the page loads those rules while such a plugin runs, and never otherwise.
- The credits page also names Geist and Geist Mono, the kit's own fonts. Sora, which only the public sites use, is gone from it.
