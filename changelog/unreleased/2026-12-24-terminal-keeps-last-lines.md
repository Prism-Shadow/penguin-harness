# A terminal keeps its last lines when its panel comes back

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `terminal`

[中文版](2026-12-24-terminal-keeps-last-lines.zh.md)

When the right panel came back while the sidebar made room for it, a terminal in it could lose the last line or two a command had printed, above its prompt. They now stay.
