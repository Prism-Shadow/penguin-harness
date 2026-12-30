# The app takes nothing from the old component library for itself any more

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `library`, `plugins`

[中文版](2026-12-25-older-plugins.zh.md)

Every screen, notice and form of the app now comes from the kit. What is left of `@prismshadow/penguin-ui` in the app serves plugins built against it, and stands in one folder.

## Details

- `packages/web/src/older-plugins/` hands such a plugin the app's clipboard, code colours, words, problem reports, notices and unsaved-changes prompt, and loads the library's styles while one that draws something runs. With them come the utility classes a plugin could use on its own elements in 0.2.23. These plugins keep working as before.
- The folder goes when `@prismshadow/penguin-ui` leaves the import map.
- No package under `library/` or `plugins/` lists the old library as a dependency.
