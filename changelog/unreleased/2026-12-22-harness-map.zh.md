# 站点上以 Harness Map 取代 API 参考

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `docs`, `landing`, `ui`, `ci`
- **PR:** [#2347](https://github.com/Prism-Shadow/penguin-harness/pull/2347)

[English](2026-12-22-harness-map.md)

站点新增一级页面 [Harness Map](https://penguin.ooo/map/)：在一页上看清整个 PenguinHarness，从它的用途一直到代码行。入口在主导航栏与文档侧栏，即原先 API 参考的位置。

## 细节

- 包、依赖、分层、插件、CLI 命令、路由、默认值与各项数量在构建站点时从代码读出（`packages/docs/map/src`）。手写内容（`packages/docs/map/content`）只写代码说不出的，并写明它说的是哪一处；所指的路径、符号、键或路由不存在时，构建失败并指出是哪个文件写的。
- 每一处都有自己的地址 `/map/<位置>/`。生成的代码页从 `/docs/reference/` 移到 `/map/code/`，沿用站点的明暗设置，并链回它在地图上的位置。旧地址全部转发到新地址，锚点保留。
- CI 在每个 PR 上检查：每个库、包、插件、CLI 命令与带标题的 Web App 页面都在地图上有位置；库、包、命令与外部依赖的数量不超过 `packages/docs/map/budgets.json` 的上限。超过上限时，并入已有的一项，或在该文件里提高上限并写明理由。
- 另有四棵树从代码读出：CLI 命令、仓库的文件夹与其中的包和库、数据文件夹，以及 Skill。每一项都连到它所服务的能力。新增的 Skill、根目录文件夹或数据文件夹里的文件若没有放上地图，检查同样失败。
- 19 个组件各由什么构成，在构建时逐一数出：归它所有的路径下的代码行数、CLI 命令、Skill 占用上下文的字符数，以及数据文件夹里的条目。每个组件要有三份说明：给人看的短文、给修改它的编程 Agent 的、给使用它的 Agent 的。说明缺少或过长、所指的路径不存在、一个路径归了两个组件时，构建失败。
- 设计原则、每个组件的目标和五个场景与 Skill `design-principles`、`project-goals` 一一对应；任何一边多出或缺少，或场景所指的测试不存在，构建失败。
- 整张地图另有一份 Markdown 全文，中英文各一份（`/harness-map.zh.md`、`/harness-map.md`），由同一份数据生成，供 Agent 直接读取。
- 安装后位于 `$PENGUIN_HOME/docs` 的文档包不变。
- 主题包页面的主导航栏随所选语言显示；此前选英文时仍是中文。
