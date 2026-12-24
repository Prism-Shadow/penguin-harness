# Settings lists keep to one kind of icon, and Save stands where the edit is

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/setting`, `web`

[中文版](2026-12-24-settings-lists-one-kind-of-icon.zh.md)

- Settings › Plugins: a page a plugin adds on its own has a card of its own below the plugins, so line icons no longer stand among the plugins' colored ones. A new check finds any settings list that has both kinds.
- Settings › Plugins › Plugin sources: Reset and Save open in the card that was edited (the npm registry, the plugin index or the mirrors) and save that card. Before, they opened under the first card, wherever the edit was, and saved all three.
