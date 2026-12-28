# 统一从本机插件目录加载已启用的插件

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/plugin`, `server`
- **PR:** [#2546](https://github.com/Prism-Shadow/penguin-harness/pull/2546)

[English](2026-12-25-plugins-lock.md)

Penguin 将必选插件和已启用的内置插件与用户安装的包统一放在 `<root>/plugins/`。重启时，Project 服务尚未就绪，Penguin 先从 `plugins.lock` 读取本机选用的可选插件名。包来源和版本沿用 npm 安装记录。
