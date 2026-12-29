# 显式 `@Component` 名称与类名重复时发出警告

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `toolchain`
- **PR:** [#2542](https://github.com/Prism-Shadow/penguin-harness/pull/2542)

[English](2026-12-26-pek-redundant-component-name-warning.md)

`pek build`（`gen-ifaces`）现在会在显式 `@Component({ name })` 与类声明名称相同时向 stderr 输出非阻塞警告，指明文件路径与行号并提示仅省略 `name`。真实的组件别名和隐式 `@Component()` 声明保持静默，无效的 `meta.key` 覆盖仍只报错误，退出码和生成的 `ifaces.json` 保持不变。
