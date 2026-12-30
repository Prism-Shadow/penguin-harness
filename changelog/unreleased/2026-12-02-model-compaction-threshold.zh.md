# 自动压缩阈值

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `agent`, `session`, `web`, `docs`
- **PR:** [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031), [#2001](https://github.com/Prism-Shadow/penguin-harness/pull/2001)
- **Issue:** [#1999](https://github.com/Prism-Shadow/penguin-harness/issues/1999)

[English](2026-12-02-model-compaction-threshold.md)

新建 Agent 不再存储压缩阈值，设置页也就不再把 `256000` 显示成所有者选的数。所有 Session 的触发点都不变：缺省值此前就按 256,000 计算，并受模型窗口限制。

## 细节

- 新建或重置 Agent 时不再向 `system_config.yaml` 写入 `compaction.max_context_length`。**更新内核**会从仍与内置默认一致的运行参数页中删除旧默认值。改动过的页保留原数值；创建时写入的思考等级不是 `medium` 的 Agent（部分默认模型会这样设置）也保留原数值，压缩位置不变，清空该字段即可改为自动。
- Agent 的运行参数页允许清空上下文阈值，并显示为**自动**。
- 输入框的上下文面板显示**自动阈值**；Agent 有自己的数值时，改为提供**恢复自动**。
- 「模型窗口小于压缩阈值」的提示只针对所有者自己设置的阈值。
- `PUT /api/projects/:projectId/agents/:agentId/config` 接受 `compaction.maxContextLength: null`：删除存着的值，文件中的注释保留。
- 对于已连接机器上的对话，输入框读取和修改的是那台机器上 Agent 的阈值，而不是本服务器上同 id 的 Agent。
