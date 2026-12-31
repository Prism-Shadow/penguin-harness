# AI Slides lets other apps' keys pass

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `use-bento-slides`

[中文版](2026-12-23-slides-host-keys.zh.md)

While AI Slides was open, each key pressed in an app's page raised an error in it. It now lets such a key pass, and still saves on ⌘S or Ctrl+S from its own window.
