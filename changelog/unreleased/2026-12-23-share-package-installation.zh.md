# 插件安装器与 bootstrap 共用 npm 包检查

- **Date:** 2026-12-23
- **Type:** refactor
- **Scope:** `library/bootstrap`, `library/plugin`
- **PR:** [#2424](https://github.com/Prism-Shadow/penguin-harness/pull/2424)

[English](2026-12-23-share-package-installation.md)

将 npm 归档解包和包检查移入 `library/bootstrap`。插件安装器在不借助 npm 安装插件前，仍会检查整个包。

对于已固定版本的 library，bootstrap 检查包的根入口及其导入的文件。包可以保留其他导出，不必为了启动而安装这些导出所需的依赖。
