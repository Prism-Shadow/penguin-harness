# 浏览器测试走通聊天机器人与网页代办

- **Date:** 2026-12-28
- **Type:** process
- **Scope:** `web`, `tooling`
- **PR:** [#2581](https://github.com/Prism-Shadow/penguin-harness/pull/2581)

[English](2026-12-28-scenario-journeys.md)

新增两个端到端浏览器测试，各从第一次点击走到重复执行它的定时任务。

## 细节

- `journey-chat-robot.spec.mjs` 把飞书机器人接入会话，发给它一张图片和一个请求，检查聊天里收到了文字、画好的图和文件；随后每日任务让机器人主动发消息。飞书由一个使用平台真实传输格式的本地服务扮演。
- `journey-web-operations.spec.mjs` 在独立的 Chromium 里配对 PenguinHarness Browser 扩展，登录一个本地小网站，让 Agent 从一个页面读取数字、在另一个页面提交报告；每日任务带着新数字再做一遍。
- 浏览器测试的模拟模型也能回答 OpenAI Images API；运行脚本会构建扩展和 CLI，`SKIP_BUILD=1` 时也一样。
