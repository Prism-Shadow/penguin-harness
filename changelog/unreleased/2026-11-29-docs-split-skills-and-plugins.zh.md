# 拆分重叠的 Skill 与插件文档页面

- **Date:** 2026-11-29
- **Type:** process
- **Scope:** `docs`

[English](2026-11-29-docs-split-skills-and-plugins.md)

重新组织 `/docs/skills` 与 `/docs/plugins` 的职责边界，消除两页之间关于插件的内容重复与来回跳转。

## 细节

- 将 `/docs/skills`（`skills.{en,zh}.md`）更名为**技能与钩子**（Skills & Hooks），聚焦 Agent State 侧的能力单元（`agent_state/skills/` 与 `agent_state/hooks/`）：对话中使用 Skill、管理与导入 Skill 和钩子包、编写与持续改进 Skill，以及对应的文件格式、渐进加载与存储机制。
- 将所有插件相关内容统一收拢到 `/docs/plugins`（`plugins.{en,zh}.md`）：浏览、安装、更新、导入与导出插件、服务端插件、内置插件库、插件文件格式、插件中的 MCP Server、命名与版本规则、Workbench 插件、服务端模块宿主接口、应用窗口协议、格式校验、插件来源（明确 `library/`、`plugins/` 与插件索引的界限）及分享流程。
- 按「贡献安装后生效的位置」（Agent State 与宿主模块树，同一个包可以两者兼有）统一区分插件形态。
- 更新 `packages/docs/content/`、`plugins/README.md` 与核心代码文档注释中的跨页链接。
