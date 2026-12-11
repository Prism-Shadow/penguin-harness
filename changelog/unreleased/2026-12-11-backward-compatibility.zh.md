# 向后兼容：仍为上一版目录预置值的图片输入标记，一次性迁移

- **Date:** 2026-12-11
- **Type:** process
- **Scope:** `library/project`, `server`
- **PR:** [#2161](https://github.com/Prism-Shadow/penguin-harness/pull/2161)

[English](2026-12-11-backward-compatibility.md)

本批次迁移一种旧形态，来自[图像与视频生成支持参考图](2026-12-11-image-generation-references.zh.md)：上一版目录标为不支持图片输入的图像生成条目，一次性去掉这个标记。

## 1. 仍为上一版目录预置值的图片输入标记

### 迁移什么旧形态

内置条目在 `.project_config.toml` 中仍保存着上一版目录预置的 `vision = false`，限于目录现已标为支持图片输入的五个图像模型：OpenAI 的 GPT Image 2.5 Flare，以及 OpenRouter 的 Nano Banana 3、Nano Banana 2.1、Seedream 5.0 Flash 与 Seedream 5.5。保持原样时，它们会拒绝所有参考图。这类条目在 App 启动时按项目各迁移一次，去掉该标记（当前目录为支持图片输入的模型不写这个字段），条目的其余字段保持不变。保存 `vision = true` 或没有该字段的条目、自定义条目以及其他内置条目一律不动。迁移在 web.db 的 `project_data_migrations` 台账中记为 `2026-12-11-image-input-flags`，排在 [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105) 的预置价格迁移之后，且不会重复执行，因此用户此后再关闭图片输入会一直保留；本版本新建的项目在创建时即记为已迁移。无法解析的文件或写入失败的项目，会在下次启动时重试。

### 生效范围

服务端启动时（`ProjectConfigService.migrateStoredConfigs`、`image-input-migration.ts`），作用于数据根下的每个项目。只经 CLI 或 SDK 读取的文件，要等服务端下次启动才会迁移。

### 用户需不需要动手

不需要。若用户曾有意为这些条目设置 `vision = false`，迁移后再设置一次即可，之后会一直保留。

### 何时可以移除

1.0 时由负责发布准备的人移除：`library/project/src/image-input-migration.ts` 及其测试（`library/project/test/image-input-migration.test.ts`、`packages/server/test/image-input-migration.test.ts`），它在 `ProjectConfigService.migrateStoredConfigs` 中的条目，以及服务端 `ProjectServiceProvider` 中记录它的那一行。
