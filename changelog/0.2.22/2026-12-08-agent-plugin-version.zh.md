# Agent 上的插件副本记录插件版本

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `core`, `server`, `web`
- **PR:** [#2087](https://github.com/Prism-Shadow/penguin-harness/pull/2087)

[English](2026-12-08-agent-plugin-version.md)

把插件装到 Agent 上时，它写下的每个部件都会记录插件的 npm 版本：Skill 的 `SKILL.md` frontmatter 与钩子包的 `hooks.json` 写 `plugin_version`，Workbench 的安装回执 `.plugin.json` 与 `system_config.yaml` 中的每个 MCP Server 条目写 `pluginVersion`。更新与**改用插件库版本**同样记录，无论经 Web App、`penguin agent plugin add`、批量安装、创建 Agent，还是机器上的 Agent。更新检测仍比较各部件的日期版本。Agent 的插件清单在技能、钩子、MCP Server 与工作台各项上以 `pluginVersion` 返回这一字段。

在 Agent 的插件页，副本记录了版本的行显示该版本，例如 `v0.3.0`。比插件库新的副本，其悬停说明与**改用插件库版本**的确认写明重装带来的变化：`0.3.0 → 0.2.0`。此前装下的副本在重新安装之前，显示与原来相同，见[向后兼容](2026-12-08-backward-compatibility.zh.md)。
