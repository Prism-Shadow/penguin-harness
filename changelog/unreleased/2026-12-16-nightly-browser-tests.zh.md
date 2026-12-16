# 更新 Session 和 Workspace 的夜间浏览器测试

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `web`, `ci`
- **PR:** [#2282](https://github.com/Prism-Shadow/penguin-harness/pull/2282)
- **Issue:** [#2145](https://github.com/Prism-Shadow/penguin-harness/issues/2145)

[English](2026-12-16-nightly-browser-tests.md)

浏览器测试更新了应用中心、Workspace 菜单、Session 侧栏和下载面板的操作步骤。文件预览测试在创建 Session 前先配置默认模型。

## 流式响应与重试

测试模拟了 API 连接不再返回数据的情况，检查 Session 能否从最后收到的事件继续接收回复。浏览器测量滚动位置时，模拟模型会持续输出。重试测试分别检查了 HTTP 403 后结束本轮请求、HTTP 429 后允许重试，以及 HTTP 401 后更正凭据并用原消息重试。
