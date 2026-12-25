# The app's stylesheet no longer carries the old library's classes

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `web`, `ui-gallery`

[中文版](2026-12-25-older-utilities.zh.md)

The app's stylesheet is 42 KB smaller (6.3 KB of what is sent). Plugins built with `@prismshadow/penguin-ui` look as before: they load these classes with the rest of that library's styles.

## Details

- `packages/web/src/older-plugins/older-utilities.css` holds the old library's classes together with the app's, in one order, so that `sm:px-4` still wins over `px-2`. It is loaded only while such a plugin runs.
- The gallery's two framed pages now scan `packages/ui/src` themselves, which keeps them as they are.
