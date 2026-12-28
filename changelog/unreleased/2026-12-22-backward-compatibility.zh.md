# 本批次的向后兼容

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `session`, `server`

[English](2026-12-22-backward-compatibility.md)

[子 Agent 的审批模式](2026-12-22-subagent-approval-mode.zh.md)和[只在一周中某几天运行的定时任务](2026-12-25-schedules-in-words.zh.md)的兼容处理集中记录在这里。

## 没有记录父 Session 的子 Agent Session

在 0.2.23 及更早版本中，`web.db` 把子 Agent 的 Session 存为 `allow-all`，也不记录是哪个 Session 派生了它。现在这张表多了一个可为空的 `parent_session_id` 列，已存的审批模式一概不改写。这样的 Session 第一次被打开、收到任务、被复制或设定模式时，`SessionManager.withParent` 会在同一 Project、同一 Workspace 的 Session 中，找到 Trace 里记有这次派生的那一个，并存下它的 id。此后子 Agent 的 Session 不会比这个父 Session 更宽松。在此之前不会去找：列出 Session 时不读取任何 Trace，这样的 Session 在列表里先显示为每次询问。

如果没有 Session 记录这次派生（例如父 Session 已随其 Agent 删除），父 Session 存为空值，该 Session 在每次工具调用前询问。为它设定模式后，就按该模式运行。

旧版本打开同一个 `web.db` 时会忽略这一列，照旧读取已存的 `allow-all`。

## 只在一周中某几天运行的定时任务

退回 0.2.23 或更早版本后，带有 `days` 的任务（例如只在工作日运行的）会每天运行：这些版本会忽略这个键。退回之前请先关闭这类任务。任务文件保持原样，换回当前版本后仍按 `days` 运行。

## 范围

服务端打开的每个数据根，包括每台机器自己的。

## 需要用户做什么

无需操作。

## 保留期限

保留到 1.0。准备 1.0 的人从 `library/platform/src/session-manager.ts` 删除 `withParent` 及其在 Session 路由中的调用，删除 `Traces.spawnerOf`、`SessionsRepo.possibleParents`，以及 `SessionService.toInfo` 为父 Session 未知的行显示的模式，并写一个迁移，把仍没有父 Session 的子 Agent 行设为空值。这一列保留。
