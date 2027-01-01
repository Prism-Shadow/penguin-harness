# 发布前试装插件

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `packages/cli`, `packages/server`, `library/plugin`
- **PR:** [#2558](https://github.com/Prism-Shadow/penguin-harness/pull/2558)

[English](2026-12-27-plugin-try.md)

用 `penguin plugin try ./plugin.tgz` 在临时 Home 中加载可信的 npm 包。如果缺少服务端依赖或浏览器入口，请补齐文件后重新打包，再发布。
