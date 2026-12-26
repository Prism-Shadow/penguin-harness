# 隔离 Core 构建元数据并保持发布版本注入

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `core`, `ci`, `tooling`
- **PR:** [#2284](https://github.com/Prism-Shadow/penguin-harness/pull/2284)

[English](2026-12-17-core-version-metadata-isolation.md)

将 `VERSION`、`BUILD_DATE`、`BUILD_COMMIT` 与 `userAgent()` 迁入无外部依赖的内部模块，同时保持 `@prismshadow/penguin-core` 的公共导出不变。

## 细节

- 在包根入口继续重新导出上述常量与 `userAgent()`，同时将内部 LLM 与 MCP 调用方改为直接导入该模块，不再经过包根入口。
- 更新 Docker、npm、桌面端与发布工作流以向新路径注入构建版本信息，并保留对历史 tag 中 `index.ts` 定义位置的回退检测；同时使打包与安装脚本的 CI 触发规则与新路径保持一致。
