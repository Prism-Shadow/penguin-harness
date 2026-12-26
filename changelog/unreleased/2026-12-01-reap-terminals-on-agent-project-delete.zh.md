# 删除 Session、Agent 或 Project 时自动回收其 Dock 终端

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2007](https://github.com/Prism-Shadow/penguin-harness/pull/2007)

[English](2026-12-01-reap-terminals-on-agent-project-delete.md)

删除 Session（直接删除或归档页批量删除，含子代理会话）、删除 Agent（含通过 `deleteAgents=1` 删除组织一并移除员工 Agent）或删除 Project 时，此前仅删除了数据库中的会话记录，未关闭绑定到这些会话的 Dock PTY 终端，导致孤儿终端进程残留在 `GET /api/terminals` 中。

## 细节

- 在 `TerminalManager` / `Terminals` 新增 `disposeBySession(sessionId)`，立即销毁并注销绑定到已删除会话的全部终端，在释放模拟器前排空尾部输出并向附着中的终端流下发一次真实 `Exit` 通知。
- 将 `disposeBySession` 接入 `deleteSessionTree`（直接删除 Session 与归档批量删除）、Agent 删除（`removeOne`）与 Project 删除（`ProjectService.destroyProject`），并在 `resolveCwd` 之后同步复核会话仍存在，防止并发打开终端与删除会话竞争时残留孤儿 PTY。
