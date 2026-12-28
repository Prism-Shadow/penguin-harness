# 连接时一并设置 DeepSeek 对话、语音和网页工具

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/model`, `library/project`, `server`, `web`
- **PR:** [#2320](https://github.com/Prism-Shadow/penguin-harness/pull/2320)

[English](2026-12-18-deepseek-connect.md)

Project 没有默认对话模型时，首次连接 Penguin Go 会选用 `deepseek-flash`，首次连接 TokenDance 会选用 `deepseek-flash-latest`。已有同组默认模型时保留原选择，从其他分组切换时会先询问。

确认更换分组后，语音识别、语音合成、网页搜索和网页读取也会切换到新分组可用的 DeepSeek 模型。首次连接时若没有默认模型或默认模型已在同组，则只补齐未指定的工具。
