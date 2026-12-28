# 飞书机器人支持带端口的 API 域名

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `messaging`
- **PR:** [#2581](https://github.com/Prism-Shadow/penguin-harness/pull/2581)

[English](2026-12-28-feishu-api-domain-port.md)

API 域名带端口（例如 `https://feishu.example.com:8443`）时，飞书机器人的每个调用都能到达该地址。此前这样的机器人能连上、能收到消息，但测试连接、读取图片和文件、发送任何回复都会失败，报 `request miss 8443 path argument`。
