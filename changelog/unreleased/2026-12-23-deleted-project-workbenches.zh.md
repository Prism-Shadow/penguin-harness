# 用已删除 Project 的 id 重新创建的 Project，会使用自己的工作台

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`、`library/project`、`library/workbench`
- **PR:** [#2411](https://github.com/Prism-Shadow/penguin-harness/pull/2411)

[English](2026-12-23-deleted-project-workbenches.md)

删除 Project 时，现在会一并释放其各 Agent 已加载的工作台和目录监听，与删除 Agent 时一致。此前，用同一 id 重新创建的 Project 会沿用已删除 Project 仍在运行的工作台：自进化工作台一直显示「还没有 Benchmark」，直到服务端重启。

## 细节

- `Workbenches.releaseProject(projectId)` 释放该 Project 的所有 Agent；`ProjectService.destroyProject` 在清除 Project 的记录之后、删除其目录之前调用它。
- 磁盘上的数据没有变化。已出现此问题的 Project，在服务端下次启动后就会有 Benchmark。
