# 数据兼容

- **Date:** 2026-12-14
- **Type:** feat
- **Scope:** `server`, `core`
- **PR:** [#2187](https://github.com/Prism-Shadow/penguin-harness/pull/2187)

[English](2026-12-14-backward-compatibility.md)

## 未设置的思考等级

现在每一处保存的思考设置都是一个明确的等级（见[逐模型思考等级](2026-12-13-per-model-thinking-levels.zh.md)）。此版本之前，思考设置可以不设，请求随后落到内置的 `medium`。App 启动时，每个 Project 执行一次，把每处未设置的等级写成它此前实际运行的等级：

- 没有 `model.thinking_level` 的 Agent（包括员工）：写入 Project 已保存的新对话等级，没有则写 `medium`。
- 没有等级的对话，以及 Agent 的 API 设置：写入其 Agent 的等级在所用模型上实际生效的那一档。
- 没有新对话思考等级的 Project：写入 `medium`。

模型不列出该等级时，写入它在该模型上实际生效的那一档，例如 DeepSeek V4 Pro 上的 `high`。无法确定模型时，按原等级写入。已保存的等级一律不变。服务端的 `project_data_migrations` 记录表会把该 Project 记为已完成（`2026-12-14-thinking-levels`），此后不再对它执行，你之后改动的等级也保持你的设置。写入失败时，下次启动会重试。此版本创建的 Project 在创建时即记为已完成。

界面显示与实际发送的内容都与之前相同，选择器现在显示的就是一直在生效的等级。

无需任何操作。

#### 保留期限

保留到 1.0。准备 1.0 的人负责删除 `packages/server/src/services/thinking-level-migration.ts`、它在服务端 `Startup`（`platform.ts`）中的调用、`ProjectServiceProvider` 中 `THINKING_LEVEL_MIGRATION` 那一行，以及 `packages/server/test/thinking-level-migration.test.ts`。
