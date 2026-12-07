# 删除 Agent 或 Project 时自动回收其会话的 Dock 终端

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2007](https://github.com/Prism-Shadow/penguin-harness/pull/2007)

[English](2026-12-01-reap-terminals-on-agent-project-delete.md)

删除 Agent（含通过 `deleteAgents=1` 删除组织一并移除员工 Agent）或删除 Project 时，此前仅删除了数据库中的会话记录，未关闭绑定到这些会话的 Dock PTY 终端，导致孤儿终端进程残留在 `GET /api/terminals` 中。

## 细节

- 在 `TerminalManager` / `Terminals` 新增 `disposeBySession(sessionId)`，立即销毁并注销绑定到已删除会话的全部终端。
- Agent 删除（`removeOne`）与 Project 删除（`ProjectService.destroyProject`）在删除会话索引行前收集受影响的会话 ID，并在行删除后统一释放对应的 Dock 终端，不影响独立终端或其他 Project 的终端。
