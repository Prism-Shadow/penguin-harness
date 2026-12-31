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
- 框图下方有四棵树，每棵只有一个数字：本仓库的文件夹按代码行数，数据文件夹按一份新安装占用的磁盘空间，CLI 按每条 `--help` 输出的字符数，Skill 按每份 `SKILL.md` 的字符数，默认系统提示词、它的各部分和每个 Skill 所占的一行也列在其中。每个组件点亮归它所有的部分。新增的 Skill、根目录文件夹或数据文件夹里的文件若没有放上地图，检查同样失败。
- 其中两项数字存在文件里：`packages/docs/map/cli-help.json` 由 CLI 包的一项测试保证准确；`packages/docs/map/data-folder.json` 由人对一份只聊过一次的新安装运行 `map:measure-data` 写入。
- 七个公开仓库单独画成一张关系图：各自该放什么，彼此之间是什么关系。
- 26 个组件各由什么构成，在构建时逐一数出：归它所有的路径下的代码行数、CLI 命令、Skill 占用上下文的字符数，以及数据文件夹里的条目。每个组件要有三份说明：地图上给人看的短文、给修改它的编程 Agent 的、给使用它的 Agent 的。说明缺少或过长、所指的路径不存在、一个路径归了两个组件时，构建失败。另有一张清单列出每个组件在文档站有没有对应的页面或小节，缺的会写明。
- PenguinHarness 的每项外部下载都登记在 `packages/docs/map/content/downloads.ts`，写明哪一行代码默认带国内镜像、哪一行代码在原始地址不可用时自动切换；没有的照实显示为缺。出现未登记的下载，检查不通过。
- 随安装提供的插件从代码读出，按生效的位置分组：装在默认 Agent 上、属于系统 Agent（它的应用，以及系统自带的插件），或按需启用。读不出位置的插件会让构建失败。
- 设计原则、每个组件的原则和各个场景与 Skill `penguin-harness-dev` 一一对应；任何一边多出或缺少，或场景所指的测试不存在，构建失败。
- 场景写成界面上的步骤：做什么（按钮的原文）与应当看到什么；交给 Agent 的 Prompt 由步骤生成。质量、成本与速度按版本逐次存在 `packages/docs/map/content/scenario-results.json`，每次发版追加一个版本。
- 地图另有一份 Markdown 全文，中英文各一份（`/harness-map.zh.md`、`/harness-map.md`），由同一份数据生成，供 Agent 向用户讲解如何维护这些仓库。
- 安装后位于 `$PENGUIN_HOME/docs` 的文档包不变。
- 主题包页面的主导航栏随所选语言显示；此前选英文时仍是中文。
