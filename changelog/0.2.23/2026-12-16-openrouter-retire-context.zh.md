# 模型目录：停用五个 OpenRouter 条目，修正八个上下文窗口

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `library/model`
- **PR:** [#2271](https://github.com/Prism-Shadow/penguin-harness/pull/2271)

[English](2026-12-16-openrouter-retire-context.md)

2026-12-16 读取 OpenRouter 的 models API 时，OpenRouter 分组有五个预置条目已不在其列表中，另有八个条目的上下文窗口与列表不再一致。

## 细节

- `qwen/qwen3.8-max`、`stepfun/step-5-preview`、`tencent/hy4-preview`、`tencent/hy3` 与 `xiaomi/mimo-v2.5` 标为停用（retired）：新 Project 不再带上它们，**同步新增模型**也不再添加；已有这些条目的 Project 原样保留，见[向后兼容](2026-12-16-backward-compatibility.zh.md)。
- 上下文窗口改为列表的 `context_length`：`deepseek/deepseek-v4-flash-0731`、`deepseek/deepseek-v4-flash`、`deepseek/deepseek-v4-pro`、`moonshotai/kimi-k3`、`stepfun/step-5`、`thinkingmachines/inkling` 与 `z-ai/glm-5.2` 改为 1,048,576，`qwen/qwen3.8-27b` 改为 1,024,000。Project 中已保存的条目保留其原有窗口。
