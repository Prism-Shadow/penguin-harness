# Track each step of a plugin installation

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `plugin`, `web`, `ui`
- **PR:** [#2304](https://github.com/Prism-Shadow/penguin-harness/pull/2304)

[中文版](2026-12-18-plugin-install-progress.zh.md)

The install guide fills a disc clockwise from twelve o'clock as the package downloads. When the server reports the total size, the download step shows the percentage. Other steps and downloads of unknown size show activity on the icon. The guide highlights the current step and shows its position in the list.

Moved **Cancel** to the left of the footer and added a stop icon. **Continue in background** stays on the right and closes the guide while installation continues. During cancellation it changes to **Close** and cleanup continues after the guide closes. Reopening the guide during an install also shows the result when the server finishes.
