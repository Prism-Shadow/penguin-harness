# 浏览器测试走通聊天机器人与网页代办

- **Date:** 2026-12-28
- **Type:** process
- **Scope:** `web`, `landing`, `tooling`
- **PR:** [#2581](https://github.com/Prism-Shadow/penguin-harness/pull/2581)

[English](2026-12-28-scenario-journeys.md)

新增两个端到端浏览器测试，中英文各走一遍，从第一次点击走到重复执行它的定时任务。

## 细节

- `journey-chat-robot.spec.mjs` 把飞书机器人接入会话，发给它一张图片和一个请求，检查聊天里收到了文字、画好的图和文件；随后每日任务让机器人主动发消息。飞书由一个使用平台真实传输格式的本地服务扮演。
- `journey-web-operations.spec.mjs` 在独立的 Chromium 里配对 PenguinHarness Browser 扩展，登录练习商店，让 Agent 数订单并提交日报；加一笔订单后，每日任务再做一遍。
- 两条路径的步骤都在 `packages/web/e2e/walks`，人操作的一步对应一个函数，所以也能用真实模型来走。
- 供照着步骤操作的人使用的两个练习页面：小商店 `penguin.ooo/practice/shop/`，数据只存在访问者自己的浏览器里；图片 `penguin.ooo/practice/house.png`。
- 浏览器测试的模拟模型也能回答 OpenAI Images API；运行脚本会构建扩展和 CLI，`SKIP_BUILD=1` 时也一样。
