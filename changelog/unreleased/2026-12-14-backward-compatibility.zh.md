# 向后兼容

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2207](https://github.com/Prism-Shadow/penguin-harness/pull/2207)
- **Issue:** [#2199](https://github.com/Prism-Shadow/penguin-harness/issues/2199)

[English](2026-12-14-backward-compatibility.md)

## 不支持逐 Session 用量读取的机器

对话头部的成本改从 `usage/sessions/:sessionId` 读取（见[打开对话](2026-12-14-conversation-open-usage.zh.md)），请求发往运行该 Session 的服务端。已连接的机器若运行的是早于该路由的服务端，会返回 404；此时 Web App 照旧从该 Agent 的逐 Session 用量表中取出这一行，头部仍显示该机器计算的成本。本服务端自己返回的 404 不走这条退路。

无需操作。机器的服务端更新后，这次额外请求随之消失。

#### 保留期限

保留到 1.0。准备 1.0 的人删除 `library/session/src/web/chat/session/session-usage-read.ts` 中的 404 分支及其后的 `getUsage` 调用，以及 `library/session/src/web/test/session-usage-read.test.ts` 中「predates the Session's own read」一例。
