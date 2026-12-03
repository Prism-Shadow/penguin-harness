# 数据兼容

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `server`, `core`, `model-catalog`
- **PR:** [#2035](https://github.com/Prism-Shadow/penguin-harness/pull/2035)
- **Issue:** [#1959](https://github.com/Prism-Shadow/penguin-harness/issues/1959)

[English](2026-12-03-backward-compatibility.md)

## 兼容性

### PRFC-0040 之前的 `.project_config.toml` 上的 `thinking_levels`

通用或中转协议上未存 `thinking_levels` 的模型现在默认为 `[]`，这会让该字段出现前保存的模型行关掉思考。服务端对这样的文件做一次回填：在第一次读取时（以及应用启动时对每个 Project 的那遍读取），在其他读取打开它之前完成：

- 仍走目录路由的内置预设，写入目录声明的档位，与**恢复默认**写入的一致。
- 其他行若其客户端以往会发送思考档位，则保持原有行为：`openai-responses`、`ant-messages`、`google-genai`、`mmsp` 与 vLLM 适配器写入全部五个正向档位，指向自定义 `base_url` 的官方客户端写入该客户端自身的档位集合。
- `openai-chat` 行、非对话行以及已存有 `thinking_levels` 的行保持原样。

回填后文件带上 `thinking_levels_backfilled = true` 标记，core 的类型化加载器会原样保留它，服务端从本版本起写入的每个文件（包括新建的 Project）也都带有该标记，因此之后无论经服务端还是 CLI 新增或清空的行，都保持按需开启的默认值。以往会拒绝 `xhigh` 或 `max` 的中转站仍会拒绝，直到在**模型 → 详细配置**中收窄该行的 `thinking_levels`。只经 CLI 或 SDK 读取的文件，在服务端第一次读取时回填。

#### 保留期限

在 0.3.0 发布准备时，由负责发布准备的人与 [0.2.17 的记录](../0.2.17/2026-10-15-backward-compatibility.zh.md)中的迁移一并移除：`migrateThinkingLevels` 及其在 `ProjectConfigService.readTable` 中的调用、`ProjectConfigService.writeRaw` 中写入的标记、core 的 `THINKING_LEVELS_BACKFILLED_KEY` 及其在 `projectConfigFromTable` 中的透传，以及服务端 `thinking-levels-backfill.test.ts`。移除后文件里残留的标记不产生影响。
