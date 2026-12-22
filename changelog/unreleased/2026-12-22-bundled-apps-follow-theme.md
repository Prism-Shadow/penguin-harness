# Image Studio, AI Slides and PenguinHarness Support follow your theme and text size

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `multimodal-tools`, `use-bento-slides`, `penguin-support`, `web`, `workbench`

[中文版](2026-12-22-bundled-apps-follow-theme.zh.md)

Image Studio had colours and a font of its own, so in dark mode it stayed light and its headings could not be read. It now takes its colours, font and text size from the app, and the wallpaper shows behind it.

## Details

- AI Slides: text grew with the chosen text size, the smallest labels went from 11px to 12px, and the backdrop behind a dialog followed the theme.
- Support and Image Studio showed a sentence instead of the browser's own error text, such as “Failed to fetch”.
- Support and AI Slides: at the largest text size in a narrow panel, the button beside the title wrapped to its own line instead of being cut off. Support's waiting dot stopped blinking when the system asked for less motion.
- Apps opened as a full page, and the page that lists them, let the wallpaper through.
- The subagent map showed its focus ring when it was reached with the keyboard, and jumping to a line in a trace file no longer animated under reduced motion.
