# 模型配置单操作增量更新与核心配置加锁单表写入

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `core`, `library/model`, `library/project`, `server`, `web`
- **PR:** [#2543](https://github.com/Prism-Shadow/penguin-harness/pull/2543)

[English](2026-12-27-models-concurrent-save.md)

修复了 CLI、SDK 与 Web 并发编辑 `.project_config.toml` 时相互覆盖无关模型行、同行其他字段、指针、`[tools]` 绑定与未知扩展键的问题：将核心层的离线修改函数统一到加锁单表更新，并将 Web 模型配置保存与视觉模型切换迁移到按操作互斥的 `PATCH /api/projects/:projectId/models`，同时在 0.2.x 中保持旧全量 `PUT /api/projects/:projectId/models` 契约不变。

## 细节

- 将 `@prismshadow/penguin-core` 中的 `addModel`、`setProviderConnection`、`setDefaultModel`、`setVisionModel`、`removeModel` 统一到基于 `TomlConfigFile.updateTable` 的加锁单表 `mutateProjectConfig`，保留 `[tools]`、`account_note`、未知键、多模态价格子表以及显式清空凭据；更新 `renderProjectConfigToml` 以保留指针与 `[tools]` 条目的扩展字段并跳过 `null` 值。
- 新增 `PATCH /api/projects/:projectId/models`（`ModelsPatchRequest` 互斥联合操作：`setVisionModel`、`update`、`add`、`remove`、`removeGroup`、`createGroup`，由 `ProjectConfigService.patchModels` 实现），每次请求仅在锁内修改目标字段与对应分组 sidecar，并提供 `409 model_conflict` 冲突保护，保留旧全量 `PUT /api/projects/:projectId/models` 不变并标记 `COMPAT(0.3.0)` 与 `COMPAT(0.4.0)` 演进计划。
- 将 `ModelsPage` 与 `putVisionModel` 迁移至单操作 `PATCH /models`，在 `ModelDialog` 中通过显式脏字段追踪（`buildModelFieldPatch`）仅提交用户实际修改的字段，避免 Web 保存覆盖并发修改。
