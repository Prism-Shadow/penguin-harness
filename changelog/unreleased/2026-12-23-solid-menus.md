# Menus on Agent-built pages are solid

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `ui`, `desktop`, `server`

[中文版](2026-12-23-solid-menus.zh.md)

A menu, picker or popover on a page built with the shared UI components, such as the thinking level in Slides, no longer lets the words behind it shimmer through a blur. It is solid in every built-in theme.

An installed theme that blurs its menus or fills them with a see-through colour keeps working. Its colour is laid over the theme's page colour and the blur is left out, in the app's own menus too. The theme itself is not changed, and exports as its author wrote it.
