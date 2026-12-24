# Agents build apps from PenguinHarness's own components

- **Date:** 2026-12-25
- **Type:** improvement
- **Scope:** `agent-development`, `kit`

[中文版](2026-12-25-parts-as-they-are.zh.md)

The guide that Agents read before they build an app now says plainly to use the app's own buttons, fields, menus and cards as they are, so an app looks and works like the rest of PenguinHarness.

## Details

- The old guide advised native controls; that now holds only for pages in plain JavaScript.
- For the screens of PenguinHarness itself: a part that is missing goes into the component library first, never as a copy into one screen.
