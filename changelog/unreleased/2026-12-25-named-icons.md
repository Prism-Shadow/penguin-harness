# The app's icons no longer come from the old component library

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `web-plugin`, `kit`

[中文版](2026-12-25-named-icons.zh.md)

An icon that a page or a plugin asks for by name is drawn with Lucide or the sidebar's own set. Every name that worked before still works.

## Details

- The names are in `packages/web/src/lib/named-icons.ts`.
- A row that a plugin adds to the menu of a link names its icon (`LinkRow.icon`). Path data in `glyph` still works.
- `AgentAvatar` takes a size in rem, `size="1rem"`, which follows the text size.
- Icon tables that nothing drew any more are gone.
