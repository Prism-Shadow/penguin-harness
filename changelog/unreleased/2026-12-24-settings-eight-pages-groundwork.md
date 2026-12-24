# The groundwork for a Settings with eight pages

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `web`, `library/setting`

[中文版](2026-12-24-settings-eight-pages-groundwork.zh.md)

- Added the eight pages of the next Settings, one folder each in `library/setting/src/web/pages`. They stay hidden behind the build-time constant `VITE_NEW_SETTINGS`; Settings looks and works as before.
- Added one table, `packages/web/src/lib/settings-map.ts`, that says where each present Settings address leads in the eight pages. Links, the search and the browser's history all read it.
- A search result or a link to a row inside nested folds now opens every fold around it.
