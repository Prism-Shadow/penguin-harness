# 数据兼容

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `library/project`, `server`
- **PR:** [#2132](https://github.com/Prism-Shadow/penguin-harness/pull/2132)
- **Issue:** [#2122](https://github.com/Prism-Shadow/penguin-harness/issues/2122)

[English](2026-12-11-backward-compatibility.md)

## 缺少模型自身输出上限的模型条目

模型条目新增了 `max_output_tokens`，即模型自身的输出上限，每次请求都不会超过它（见[输出上限提高到 128000](2026-12-10-max-output-128k.zh.md)）。此版本之前创建的 Project 中，内置条目没有这个字段。App 启动时，每个 Project 执行一次：与内置模型目录中某个条目匹配、缺少该字段、且目录条目写明了上限的模型条目，会补上目录中的值。条目上已有的值，以及目录未列出的条目（你自己添加的模型）都保持不变。服务端的 `project_data_migrations` 记录表会把该 Project 记为已完成（`2026-12-11-max-output-tokens`），此后不再对它执行，你之后删除的值也不会被写回。写入失败时，下次启动会重试。此版本创建的 Project 在创建时即记为已完成。只经 CLI 或 SDK 读取的文件，会在下一次有服务端在其数据根上启动时迁移。

无需任何操作。

#### 保留期限

保留到 1.0。准备 1.0 的人负责删除 `library/project/src/max-output-tokens-migration.ts`、它在 `ProjectConfigService.migrateStoredConfigs` 中的调用与 `dataMigrations` 字段、服务端 `ProjectServiceProvider` 中 `MAX_OUTPUT_TOKENS_MIGRATION` 那一行，以及 `library/project/test/max-output-tokens-migration.test.ts`。
