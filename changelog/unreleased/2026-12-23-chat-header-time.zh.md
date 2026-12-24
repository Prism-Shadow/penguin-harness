# 对话页顶部的用时计入子智能体的工作

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `web`, `server`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-23-chat-header-time.md)

对话顶部的用时现在与旁边的 Token 覆盖同一批工作，包括子智能体。回复结束后若后台子智能体仍在工作，用时会继续累计；并行的子智能体只计一次，没有任何工作在进行的时间不计。子智能体单独工作过的对话，在会话详情里「用时」的「?」中另列一项**仅后台子智能体**。每条回复下方仍显示该回复自己的用时。

此前的对话按已有的时间戳以同一方式计算，因此含后台子智能体的旧对话显示的用时会比过去长，无需迁移。

`GET /api/sessions/:sessionId/messages` 新增可选的 `page.prior.work`，给出历史窗口之前的同一项时间。
