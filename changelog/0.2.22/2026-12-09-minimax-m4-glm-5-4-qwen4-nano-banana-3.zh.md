# 新增 GPT-6.2、MiniMax M4、GLM-5.4、Step 5、Qwen 4 35B A3B 与 Gemini Nano Banana 3

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `model-catalog`, `docs`
- **PR:** [#2095](https://github.com/Prism-Shadow/penguin-harness/pull/2095)

[English](2026-12-09-minimax-m4-glm-5-4-qwen4-nano-banana-3.md)

新增十六个预置模型。新 Project 自带它们；已有 Project 可在模型库中选择**同步新增模型**补上，现有连接保持不变。

## 新增预置模型

- GPT-6.2 Astra 与 GPT-6.2 Sol：OpenAI 分组的 `gpt-6.2-astra` 与 `gpt-6.2-sol`，以及 OpenRouter 的 `openai/gpt-6.2-astra` 与 `openai/gpt-6.2-sol`，上下文窗口为 1,050,000 Token，支持图像输入，按 OpenAI 牌价计价。
- MiniMax M4：MiniMax 分组的 `MiniMax-M4`、OpenRouter 的 `minimax/minimax-m4` 与 TokenDance 的 `minimax-m4`，上下文窗口为 1,000,000 Token，支持图像输入。TokenDance 条目在网关的 base URL 上使用 MiniMax 官方客户端。
- GLM-5.4：Z.AI 分组的 `glm-5.4` 与 OpenRouter 的 `z-ai/glm-5.4`，支持图像输入；TokenDance 条目此前已经加入。
- Qwen 按量付费：`glm-5.4`、`MiniMax/MiniMax-M4` 与 `stepfun/step-5`，上下文窗口均为 1,000,000 Token，支持图像输入，使用该分组的 Chat Completions 客户端。
- Step 5：OpenRouter 的 `stepfun/step-5`，上下文窗口为 1,000,000 Token，支持图像输入，使用 Responses 客户端。
- Qwen 4 35B A3B：OpenRouter 的 `qwen/qwen4-35b-a3b`，上下文窗口为 1,048,576 Token，支持图像输入。
- Gemini Nano Banana 3：图像模型，Google 分组的 `gemini-nano-banana-3` 与 OpenRouter 的 `google/gemini-nano-banana-3`，价格与 Nano Banana 2.1 相同。

## TokenDance 协议

网关还以能携带思考等级的协议提供的 TokenDance 预置模型，现在与 MMSP 注册表一致，在网关的 base URL 上固定使用该客户端：

- `zai-official`：`glm-5.2`、`glm-5.3`、`glm-5.3-flash`、`glm-5.3-flashx`、`glm-5.4`。
- `moonshot-official`：`kimi-k3`、`kimi-k3.1-pro`。
- `deepseek-official`：`deepseek-v4.1-flash`、`deepseek-v4-flash-0731`。
- `openai-responses`：`qwen4-max`、`qwen3.8-max`、`qwen3.8-flash`、`mimo-v2.6-pro`、`mimo-v2.6-flash`、`mimo-v2.6-ultraspeed`、`seed-2.1-pro`、`seed-2.1-turbo`、`step-5-preview`、`hy4-flash`、`hy4-preview`。
- `ant-messages`：`deepseek-v4.1-flash-1017`、`ling-3.1-flash`。

`deepseek-v4-pro-0813`、`ling-3.0-flash`、`dots-3-note-preview` 与 `seed-evolving` 仍使用 Chat Completions，手动添加的模型也是如此。已有 Project 保留其中存储的连接；**恢复默认**会应用新的固定客户端。

## 快速模式

MiniMax M3.1 Flash 与 M4 在 MiniMax 官方客户端上不再提供**快速模式**开关：二者都没有优先级档位，MMSP 会拒绝为它们开启快速模式。

## MMSP 0.5.13

`@prismshadow/mmsp` 升级到 ^0.5.13，它支持这些新模型：Gemini Nano Banana 3 为图像工具报告图像输出，Z.AI 的 `glm-5.4` 接受图像，MiniMax M4 拒绝快速模式与 `tool_choice: "none"`。

## 文档

模型页列出了新的预置模型，并说明了 GPT-6 Astra、GPT-6.1 Sol、GPT-6.2 Astra 与 Sol、MiniMax M3.1 Flash、M4、GLM-5.3 与 GLM-5.4 接受的思考档位。
