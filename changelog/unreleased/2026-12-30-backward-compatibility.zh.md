# 向后兼容

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `plugins/command-guard`, `library/plugin`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[English](2026-12-30-backward-compatibility.md)

项目安全策略插件沿用了现有的一次性预装机制。升级后首次启动时，服务端将插件列入已有 Project 的本机插件表，用户无需修改配置。管理员停用后，重启不会自动恢复。

负责发布 1.0 的维护者届时会移除共用的一次性预装机制。本次改动没有新增专用迁移代码。
