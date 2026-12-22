# A compact header for plugin details

- **Date:** 2026-12-16
- **Type:** feature
- **Scope:** `web`, `ui`, `plugin`
- **PR:** [#2280](https://github.com/Prism-Shadow/penguin-harness/pull/2280)

[中文版](2026-12-16-plugin-detail-header.zh.md)

Grouped the plugin icon, name and summary above the main actions. Moved the selection label beside the name and kept the package name in the details column with its copy button.

Only plugins with a designated screenshot show a cover. It takes up less space on wide screens and follows the actions on phones. The other screenshots and captions wrap into a grid beside the package details on wide screens. Each preview shows the plugin icon until the picture loads. If a preview fails, it tries the other image size once. Opening an unavailable original shows the plugin icon and a message in the viewer.
