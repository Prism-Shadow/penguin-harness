# Folding the sidebar in a just opened conversation keeps your line

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-30-fold-before-older-messages.zh.md)

If you folded and unfolded the sidebar while a conversation was still loading its earlier messages, it lost the line you were reading, by up to a few hundred pixels. It now comes back to it, as it already did once everything was loaded.
