# Plugin downloads try npm and GitHub mirrors by default

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `plugin`, `server`
- **PR:** [#2267](https://github.com/Prism-Shadow/penguin-harness/pull/2267)

[中文版](2026-12-15-plugin-download-mirrors.zh.md)

The plugin market started trying a backup when a catalogue request failed or took too long. The official index used the project’s GitHub Pages copy before the GitHub download proxy. Public npm packages could use npmmirror when the official registry was unreachable.

Saved mirror lists kept their order. An empty list saved in an earlier version follows the new defaults. To use only the original sources, clear the mirrors in Settings → Plugins → Plugin Sources and save.
