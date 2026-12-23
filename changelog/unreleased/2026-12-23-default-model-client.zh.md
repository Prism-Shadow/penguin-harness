# 服务端只加载用到的模型客户端

- **Date:** 2026-12-23
- **Type:** refactor
- **Scope:** `server`, `project`
- **PR:** [#2418](https://github.com/Prism-Shadow/penguin-harness/pull/2418)

[English](2026-12-23-default-model-client.md)

Harness 要求 MMSP 0.6.2：该版本在首次使用某个客户端类型的模型时才加载对应厂商的客户端与 SDK，不再在每次启动时加载 OpenAI、Anthropic、Amazon Bedrock 与 Google 的 SDK。

- 服务端开始应答后，加载默认 Project 的默认模型的客户端，发往该模型的第一条消息因此无需等待。此过程不发送任何请求。
- 首次请求其他客户端类型的模型时加载对应客户端，耗时 20 至 70 毫秒，每次服务端启动只发生一次。
- 热推送之后，客户端随首次需要它的请求加载，默认模型的客户端也是如此。
