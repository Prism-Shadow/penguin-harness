# Plugins: the backup plugin is named Backup / 备份, and a shipped server module names itself

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `library/plugin`, `library/setting`, `plugins/backup`
- **PR:** [#2270](https://github.com/Prism-Shadow/penguin-harness/pull/2270)

[中文版](2026-12-16-backup-plugin-name.zh.md)

The backup plugin's server half showed as its package name, `backup`, on the Plugins page and on Settings › Plugins › Module requests. It was filed under Other, with the default glyph. The plugin library lists only plugins that carry Skills, hooks, MCP servers or workbenches. A shipped package of server modules alone had a name only if the embedded index had a row for it, and `backup` had none. Such a package now describes itself, and the plugin is named Backup (备份 in Chinese).

## Details

- The registry listing (`GET /api/plugins/registry`) also lists the server modules the build ships that neither the library nor an index lists. Each row is built from the package itself: its npm fields, the names and descriptions on its card in both languages, the card's category and its icon. A server module an admin installs from a link or a zip was already listed this way, and now also takes its card's category.
- The Plugins page shows such a package by its card. Backup appears as 「备份」 under Office Productivity, with its own icon, description and version, and its detail shows its card description.
- Module requests take a row's name and icon from the library, else from the registry listing, else from the package name. The list waits for both reads, so a name never shows as the package name first and then changes.
- The backup plugin's card is now titled Backup / 备份. The Settings page is still called Backup & move / 备份与迁移.
- Design: [penguin-harness-design #731](https://github.com/Prism-Shadow/penguin-harness-design/pull/731).
