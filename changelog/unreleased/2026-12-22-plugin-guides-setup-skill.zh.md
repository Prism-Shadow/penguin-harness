# 每个内置插件都有写给 Agent 的指南，贡献者有了环境搭建 Skill

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `plugins`, `library/toolchain`, `skills`, `ci`
- **PR:** [#2362](https://github.com/Prism-Shadow/penguin-harness/pull/2362)

[English](2026-12-22-plugin-guides-setup-skill.md)

内置插件新增手写指南，告诉运行中的 Agent 何时使用该插件、怎么用、有哪些限制、如何扩展。贡献者和他们的编码 Agent 新增一个 Skill，从克隆一直带到能运行、测试通过的工作副本。

## 插件指南

- 22 个插件新增 `docs/guide.md`。服务端把每个已启用插件的指南连同 `penguin-kit docs` 生成的页面一起复制到 `<数据根目录>/docs/reference/plugins/<name>/`，生成的 `index.md` 首先链接这份指南。指南指向插件的 Skill，不重复其内容。
- `penguin-plugin` Skill 现在告诉 Agent 这些文档在哪里。已经装有这个 Skill 的 Agent，更新该 Skill 后才会看到这句话。
- `agent-state-gix` 与 `agent-state-gitcl` 开始随包发布并注册 `docs/` 目录；此前两者在运行时没有任何文档。
- `penguin-kit docs` 保留包里的 `docs/guide.md` 并链接它，包里没有指南时给出提示。
- `scripts/check-plugin-docs.mjs` 在 CI 中运行，列出指南缺失、不完整或没有随包发布的插件。Computer Use 列为待补。

## 环境搭建 Skill

- `.agents/skills/penguin-harness-setup` 涵盖 Linux、macOS、Windows 的前置条件、安装、构建、在临时数据根目录上试运行并检查是否有响应，以及最先要跑的测试。
- 其他面向贡献者的 Skill 与 `CONTRIBUTING.md` 改为链接到它。
