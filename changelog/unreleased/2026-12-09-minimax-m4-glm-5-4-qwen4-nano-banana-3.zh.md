# 新增 MiniMax M4、GLM-5.4、Qwen 4 35B A3B 与 Gemini Nano Banana 3

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `model-catalog`, `docs`
- **PR:** [#2095](https://github.com/Prism-Shadow/penguin-harness/pull/2095)

[English](2026-12-09-minimax-m4-glm-5-4-qwen4-nano-banana-3.md)

新增八个预置模型。新 Project 自带它们；已有 Project 可在模型库中选择**同步新增模型**补上，现有连接保持不变。

## 新增预置模型

- MiniMax M4：MiniMax 分组的 `MiniMax-M4`、OpenRouter 的 `minimax/minimax-m4` 与 TokenDance 的 `minimax-m4`，上下文窗口为 1,000,000 Token，支持图像输入。TokenDance 条目在网关的 base URL 上使用 MiniMax 官方客户端。
- GLM-5.4：Z.AI 分组的 `glm-5.4` 与 OpenRouter 的 `z-ai/glm-5.4`，支持图像输入；TokenDance 条目此前已经加入。
- Qwen 4 35B A3B：OpenRouter 的 `qwen/qwen4-35b-a3b`，上下文窗口为 1,048,576 Token，支持图像输入。
- Gemini Nano Banana 3：图像模型，Google 分组的 `gemini-nano-banana-3` 与 OpenRouter 的 `google/gemini-nano-banana-3`，价格与 Nano Banana 2.1 相同。

## 快速模式

MiniMax M3.1 Flash 与 M4 在 MiniMax 官方客户端上不再提供**快速模式**开关：二者都没有优先级档位，MMSP 会拒绝为它们开启快速模式。

## 文档

模型页列出了新的预置模型，并说明了 MiniMax M3.1 Flash、M4、GLM-5.3 与 GLM-5.4 接受的思考档位。
