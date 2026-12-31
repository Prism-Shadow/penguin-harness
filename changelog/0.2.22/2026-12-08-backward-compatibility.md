# Backward compatibility: market documents that still carry `cover`; agent plugin copies that record no plugin version; compactions recorded without `handoff`

- **Date:** 2026-12-08
- **Type:** process
- **Scope:** `core`, `server`, `web`, `landing`, `trace`
- **PR:** [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073), [#2087](https://github.com/Prism-Shadow/penguin-harness/pull/2087), [#1950](https://github.com/Prism-Shadow/penguin-harness/pull/1950)

[中文版](2026-12-08-backward-compatibility.zh.md)

This batch tolerates three old shapes. Each has its own scope and its own removal condition.

## 1. Market documents that still carry `cover` ([#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073))

### What old shape is tolerated

A plugin market document (schema 1) whose plugin entries still carry `cover { src, thumb?, tone? }`. The community repository's published `assets/plugins/market.json` carries it today. Since [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073) a cover is drawn by the page, or is one of the plugin's own screenshots named by the new `coverShot`, so the server and the public site's build ignore the field without a word: it is not checked, not kept and not answered (`/api/plugins/market` no longer names any cover, and the picture route no longer serves a cover's path). A document is never refused because of its `cover`, whatever shape it has. The embedded copy, `library/plugin/src/builtin-market.json`, no longer carries `cover`, and `scripts/sync-market-assets.mjs` drops it when it refreshes that copy.

### Scope

The server's market document reader (`library/plugin/src/market.ts`) and the public site's build-time reader (`packages/landing/scripts/hub/market.mjs`), for the published document, a local `PENGUIN_MARKET_DOC` and the embedded copy.

### Do users need to do anything

No.

### When it can be removed

Once the community market document no longer carries `cover`, and at the latest by 1.0 (compatibility code lives until the next major version). Removing it means making `cover` an unknown key like any other, which the readers already ignore; only the notes at the two code sites go.

## 2. Agent plugin copies that record no plugin version ([#2087](https://github.com/Prism-Shadow/penguin-harness/pull/2087))

### What old shape is tolerated

An agent's copy of a plugin installed before an install recorded the plugin's npm version: a Skill's `SKILL.md` without `plugin_version`, a `hooks.json` without `plugin_version`, a workbench receipt `.plugin.json` without `pluginVersion`, an MCP server entry without `pluginVersion`. Such a copy loads, runs and updates as before. The listing returns no `pluginVersion` for it, and its row and **Use library version** confirmation read exactly as they did before. Nothing is migrated. Installing the plugin again writes the field. An older build that meets a copy with the field ignores it. Parts of one plugin that record different versions read as no version.

### Scope

The readers of installed parts in `@prismshadow/penguin-core` (Skill frontmatter, hook manifest, workbench receipt, MCP entries), the agent plugin listing, and the agent Plugins tab (`library/plugin/src/web/agent-plugin-groups.ts`, `library/agent/src/web/agents/agent-plugin-version.ts`).

### Do users need to do anything

No. Reinstalling a plugin on an agent makes its row show the version, but nothing requires it.

### When it can be removed

There is nothing to remove. The field is additive, and an absent field is a normal, permanent form: a hand-written Skill or hook package never has one. No compatibility branch needs cleaning up later.

## 3. Compactions recorded without `handoff` ([#1950](https://github.com/Prism-Shadow/penguin-harness/pull/1950))

### What old shape is tolerated

A Trace whose `compaction_end` records were written before `compaction_end.handoff` existed. The error pair still decides which way a compaction completed, so such a record reads as before. The Web App's 「交接说明」 section of a compaction row that has no `handoff` is derived, as before, from the text the next context opened with. Replay never reads `handoff`: when a pending context is opened again, its opening is rebuilt the way it was before this batch, for old and new Traces alike, so there is one replay path and nothing to migrate.

### Scope

The Web App's stream model (`packages/web/src/lib/amsp/stream-model.ts`) for compaction rows. The engine and replay need no compatibility code.

### Do users need to do anything

No.

### When it can be removed

At 1.0 (compatibility code lives until the next major version). Removing it means the compaction row reads its hand-over from `handoff` only; Traces older than this batch then show the row without the 「交接说明」 section. Reading `handoff` on replay is a separate, later decision and is not part of this removal.
