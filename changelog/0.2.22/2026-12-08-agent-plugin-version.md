# An agent's copy of a plugin records the plugin's version

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `core`, `server`, `web`
- **PR:** [#2087](https://github.com/Prism-Shadow/penguin-harness/pull/2087)

[中文版](2026-12-08-agent-plugin-version.zh.md)

Installing a plugin on an agent now records the plugin's npm version in every part it writes: a Skill's `SKILL.md` frontmatter and a hook package's `hooks.json` carry `plugin_version`, and a workbench's install receipt `.plugin.json` and each MCP server entry in `system_config.yaml` carry `pluginVersion`. Updates and **Use library version** record it too, from the web app, `penguin agent plugin add`, a batch install, agent creation and an agent on a machine. Update checks still compare the parts' dated versions. The agent's plugin listing returns the field as `pluginVersion` on its skills, hooks, MCP servers and workbenches.

On the agent's Plugins tab, a row whose copy recorded its version shows that version, for example `v0.3.0`. A copy newer than the library's then reads as the change a reinstall makes, `0.3.0 → 0.2.0`, in its hint and in the **Use library version** confirmation. A copy installed before this change shows what it showed before until it is installed again; see [backward compatibility](2026-12-08-backward-compatibility.md).
