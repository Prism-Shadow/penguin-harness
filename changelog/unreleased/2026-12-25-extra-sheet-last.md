# A plugin built with the kit no longer takes the look from the app's buttons and fields

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-25-extra-sheet-last.zh.md)

While a plugin from elsewhere that is built with the component kit ran, buttons and fields in the whole app could lose their round corners, padding and border. They keep their look now.

## Details

- The kit styles that only plugins need are now loaded after the app's own stylesheet, also when the build links more than one.
