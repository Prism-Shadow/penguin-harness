# Hover hints no longer read the page through the old library

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`

[中文版](2026-12-25-hover-hints.zh.md)

What a hover hint says and when it may show are now decided by the app's own code, not by `@prismshadow/penguin-ui`. The hints stay as they were.

## Details

- `packages/web/src/lib/hint-text.ts` holds the rules: the `data-tooltip` request, whether the words are already on screen, and the lines a page cut off.
