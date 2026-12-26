# Text no longer jumps when a conversation with wide tables opens

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-23-tables-stand-when-opened.zh.md)

A table too wide for its column was first drawn a line too tall and then shrank, which moved the text around it. It now has its final height from the start.
