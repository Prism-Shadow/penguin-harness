# 发布、桌面端与开发构建同样按依赖环的顺序构建

- **Date:** 2026-12-15
- **Type:** process
- **Scope:** `ci`, `tooling`
- **PR:** [#2258](https://github.com/Prism-Shadow/penguin-harness/pull/2258)

[English](2026-12-15-ci-build-everywhere.md)

此前仍沿用 pnpm 自身排序的构建，现在也都经由 `scripts/ci-build.mjs`：每个依赖环只在它所依赖的环构建完成后才构建（见 [2026-12-15-ci-build-dependency-order.zh.md](2026-12-15-ci-build-dependency-order.zh.md)）。

- 根目录的 `build` 脚本（发布工作流的 `Build (tsup + vite)` 步骤运行的就是它）选择整个工作区（`*`，即 `pnpm -r build` 构建的那些包），之后照旧链接 CLI 并暂存开发插件；
- 发布工作流 npm 任务的 `Build and test` 步骤与桌面端构建工作流的构建步骤以同样方式构建整个工作区；早于该脚本的 tag 或 ref 仍运行 `pnpm -r build`；
- `scripts/dev-prebuild.mjs`（`pnpm dev`、`pnpm dev:server` 与 `pnpm dev:web` 的前置步骤）所选的包不变（server 与 CLI 的依赖闭包加内容插件），改为经由该脚本构建。

各构建所选的包及其产物均不变。
