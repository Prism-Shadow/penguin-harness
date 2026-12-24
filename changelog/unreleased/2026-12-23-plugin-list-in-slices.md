# Opening a page no longer holds the server up while it checks the plugin library

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `plugin`, `agent`, `server`
- **PR:** [#2382](https://github.com/Prism-Shadow/penguin-harness/pull/2382)

[中文版](2026-12-23-plugin-list-in-slices.zh.md)

Every page that lists plugins, a conversation's composer among them, had the server look at some 2,500 plugin files in one go, twice. Everything else that was asked in the meantime, the conversation's own messages included, waited for it. The server now checks a third of the files, once for a page, and a few milliseconds at a time with other requests answered in between.

## Details

- `GET /api/plugins` and the Agents list check the files on every request, so an edit is listed at once, as before. `GET /api/projects/:projectId/agents/:agentId/plugins` takes a check of the last two seconds.
- The check leaves out the top-level directories of a plugin that the library takes nothing from, such as bundled data and sources.
- `PluginLibrary` and `AgentPluginLibrary` have a new method, `current()`, and `@prismshadow/penguin-core` exports `currentLibraryPlugins()`.
