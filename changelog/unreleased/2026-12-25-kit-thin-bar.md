# A bar lower than its controls names their size, and the kit's controls follow

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`

[中文版](2026-12-25-kit-thin-bar.zh.md)

A row of the window sets `--bar-control`, `--bar-field` and `--bar-inset`, and the buttons, fields, selects and tabs in it take their size from them. The app's top row uses this in place of rules of its own over the kit's parts. Nothing looks different.
