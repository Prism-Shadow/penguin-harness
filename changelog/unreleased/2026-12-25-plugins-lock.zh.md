# 统一从本机插件目录加载已启用的插件

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/plugin`, `server`
- **PR:** [#2546](https://github.com/Prism-Shadow/penguin-harness/pull/2546)

[English](2026-12-25-plugins-lock.md)

Penguin 将必选插件和已启用的内置插件与用户安装的包统一放在 `<root>/plugins/`。启动清单 `plugins.lock` 沿用 `version = 1` 和 `[[plugins]]`，列出必选插件和本机启用的可选插件。启动只读取插件名；版本和摘要沿用已有安装记录，不再遍历包目录计算摘要。
