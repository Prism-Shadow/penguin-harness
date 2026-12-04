# Plugin archive admission and market thumbnail fallback

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#1997](https://github.com/Prism-Shadow/penguin-harness/pull/1997)

[中文版](2026-12-01-plugin-archive-admission-and-market-thumbs.zh.md)

Plugin archive uploads now enforce shipped-module protection, serialize concurrent installs across hot swaps, and preserve library-only packages without misclassifying them as project server modules.

## Details

- Rejected uploaded archives whose package name matches a shipped server module with `409 plugin_shipped`.
- Tracked in-flight archive installs across router hot swaps so competing uploads for the same package return `409 plugin_busy`.
- Returned library-only plugin archives cleanly without adding them to project module tables, and fell back to the source cover image when a `-640.webp` market thumbnail is missing.
