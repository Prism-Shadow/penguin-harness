# Track each step of a plugin installation

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `plugin`, `web`
- **PR:** [#2304](https://github.com/Prism-Shadow/penguin-harness/pull/2304)

[中文版](2026-12-18-plugin-install-progress.zh.md)

Replaced the spinning ring around the plugin icon with a progress bar in the install guide. Each segment follows one step. Downloads show a percentage when the server reports the total size. Other steps show activity until they finish.

Moved **Cancel** to the left of the footer and added a stop icon. **Continue in background** stays on the right and closes the guide while installation continues. Reopening the guide during an install also shows the result when the server finishes.
