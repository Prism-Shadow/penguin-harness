# 文档改称 `penguin-kit build` 为插件构建命令

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `docs`, `skills`, `plugins`, `core`, `server`
- **PR:** [#2096](https://github.com/Prism-Shadow/penguin-harness/pull/2096)

[English](2026-12-09-penguin-kit-build-docs.md)

文档、`penguin-plugin` 与 `penguin-testing-electron` 两个 Skill、插件库 README，以及说明如何构建插件包的提示信息，现在都写 `penguin-kit build`——`@prismshadow/penguin-core` 自带的、用于写出 `ifaces.json` 的命令。涉及插件包的 `build` 脚本、`penguin plugin build` 没有生成器时的替代做法，以及未构建的包被上传或链接时的拒绝提示。`penguin-gen-ifaces` 仍作为 `penguin-kit build` 的别名可用，已有的构建脚本无须改动。
