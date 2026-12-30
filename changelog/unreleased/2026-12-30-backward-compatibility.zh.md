# 向后兼容

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `plugins/command-guard`, `library/plugin`, `library/project`, `server`
- **PR:** [#2363](https://github.com/Prism-Shadow/penguin-harness/pull/2363)

[English](2026-12-30-backward-compatibility.md)

升级后首次启动时，服务端为已有 Project 预装「项目安全策略」插件。如果配置缺少整个 `command_policy` 块，或块中只有未经修改的旧出厂规则列表，服务端会开启安全策略，只启用递归删除预检。用户无需操作。

明确设置过开关、自定义过规则或清空过规则列表的配置保持原样。写入失败时，服务端会在下次启动时重试。迁移完成后，重启不会覆盖后续修改，也不会重新启用管理员已停用的插件。

负责发布 1.0 的维护者届时会移除这项策略迁移和共用的一次性预装机制。
