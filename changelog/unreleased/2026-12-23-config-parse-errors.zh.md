# 解析错误只指出位置，不引用原文

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `library/plugin`
- **PR:** [#2433](https://github.com/Prism-Shadow/penguin-harness/pull/2433)

[English](2026-12-23-config-parse-errors.md)

当 Project 的 `.project_config.toml` 或 Agent 的 `.vault.toml` 不是有效的 TOML 时，错误信息为 `not valid TOML (line 12, column 3)`，不引用文件中的任何内容。

## 细节

- 两个文件都由 `packages/core/src/state/key-file-toml.ts` 的 `parseKeyFileToml` 解析。服务器、CLI、插件加载器、预装插件检查和备份恢复都经由它读取。
- 该错误不带 cause，整个对象写入日志也不会多出内容。
