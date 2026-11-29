# Split overlapping Skills and Plugins documentation pages

- **Date:** 2026-11-29
- **Type:** process
- **Scope:** `docs`

[中文版](2026-11-29-docs-split-skills-and-plugins.zh.md)

Reorganize `/docs/skills` and `/docs/plugins` so each page owns a clear, non-overlapping scope.

## Details

- Retitle `/docs/skills` (`skills.{en,zh}.md`) to **Skills & Hooks** / **技能与钩子**, focused on Agent State primitives (`agent_state/skills/` and `agent_state/hooks/`): using Skills in chat, managing and importing Skills and hook packages, writing and improving Skills, and their file formats, progressive loading, and storage.
- Consolidate all plugin documentation into `/docs/plugins` (`plugins.{en,zh}.md`): browsing, installing, updating, importing, and exporting plugins, server plugins, the built-in library, plugin file format, MCP servers in plugins, naming and versioning, workbench plugins, server module host interfaces, App Center window protocol, format validation, plugin sources (with clear contribution boundaries for `library/`, `plugins/`, and the plugin index), and sharing.
- Distinguish plugin contributions by where they take effect (Agent State vs host module tree; one package can contribute to both).
- Update cross-page links across `packages/docs/content/`, `plugins/README.md`, and core doc comments.
