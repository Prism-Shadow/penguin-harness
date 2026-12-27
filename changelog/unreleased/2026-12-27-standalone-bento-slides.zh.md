# 独立启动 Bento 幻灯片

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `packages/server`, `plugins/use-bento-slides`
- **PR:** [#2559](https://github.com/Prism-Shadow/penguin-harness/pull/2559)

[English](2026-12-27-standalone-bento-slides.md)

新增了 `pnpm slides <目录>`，在构建后的仓库中通过 `Workbench.open()` 打开预编译的 Bento 幻灯片工作台。使用同一目录重新启动后，可以继续编辑已保存的文稿。
