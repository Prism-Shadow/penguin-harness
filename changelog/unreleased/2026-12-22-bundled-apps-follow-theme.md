# Image Studio, AI Slides and PenguinHarness Support follow your theme and text size

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `multimodal-tools`, `use-bento-slides`, `penguin-support`, `web`, `workbench`, `kit`

[中文版](2026-12-22-bundled-apps-follow-theme.zh.md)

Image Studio had a purple-grey palette of its own and some text that kept one size. It now takes its colours, corners, font and text size from the app, and the wallpaper shows behind it.

## Details

- AI Slides: text grew with the chosen text size, the smallest labels went from 11px to 12px, and the backdrop behind a dialog followed the theme. Dialogs opened in the middle of the page, and the box for a new deck grew with what is typed.
- Image Studio's “Generate image” kept its label readable under the pointer.
- Support, Image Studio, the plugin pages and the harness history showed a sentence instead of the runtime's own error text, such as “Failed to fetch”. A harness history that could not be read stopped showing the bars of a list still loading.
- Support and AI Slides: at the largest text size in a narrow panel, the button beside the title wrapped to its own line instead of being cut off. Support's waiting dot stopped blinking when the system asked for less motion.
- Apps opened as a full page, and the page that lists them, let the wallpaper through. Quiet text over a wallpaper took a stronger colour.
- The exit ball of a full page stayed whole inside the page at the largest text size.
- The colour for “needs attention” was readable in light mode, in the app and in its apps.
- The subagent map and the compaction slider showed their focus ring when reached with the keyboard, an enlarged picture could be switched to its own size with Enter, and jumping to a line in a trace file no longer animated under reduced motion.
