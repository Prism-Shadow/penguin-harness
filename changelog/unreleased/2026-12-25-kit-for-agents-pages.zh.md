# Agent 知道什么场景用什么组件，并从现成的应用开始做

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `agent-development`, `software-development`, `kit`, `web`

[English](2026-12-25-kit-for-agents-pages.md)

Agent 做应用时，指南里现在有一份索引：遇到表单、删除、图表等每种情况，该用哪个组件、该读哪一页。它从四个现成应用中的一个开始改，不再从空白页面写起。

## 细节

- 索引共 75 行，每个组件、每种流程各有一个简短的文件。全部内容都在本地，不需要联网，由组件库自己的文档生成。
- 四个起步应用：带表单的列表、数据面板、单项详情、可打印的文档。
- 新的应用页面用 Penguin Kit 编写。已有的应用照常运行。
- 一条命令就能用起步应用生成整个插件包，并填好名称和中英文标题。
- Agent 写第一个文件之前要读的内容从 64 KB 减到一页 13 KB，其余章节各自成文，用到时再读。
- 起始页的应用示例和应用中心的「用 AI 创建」只引用 `penguin-plugin` Skill，Agent 不再为一个页面读两份指南。
- `web-design` Skill 开头就把 PenguinHarness 内的页面交给 `penguin-plugin`，也不再自带另一套颜色和控件。
