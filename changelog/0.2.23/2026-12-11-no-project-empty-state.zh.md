# Web：没有 Project 时显示空状态，不再一直加载

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `web`, `project`, `session`
- **PR:** [#2157](https://github.com/Prism-Shadow/penguin-harness/pull/2157)
- **Issue:** [#2155](https://github.com/Prism-Shadow/penguin-harness/issues/2155)

[English](2026-12-11-no-project-empty-state.md)

- 用户一个 Project 都没有（服务端的 Project 列表答复为空）时，侧栏、Project 切换器与对话页不再永久停在骨架屏与「加载中…」。Agent 与 Session 列表按已加载、为空呈现，切换器显示「还没有 Project」并仍可新建，对话页显示空状态与「新建 Project」按钮，打开与切换器相同的创建弹窗（`?newProject=1`）。
- 列表为空期间页面在后台重读：1 秒起翻倍、至多 30 秒一次，约 5 分钟后停止，此后窗口重新可见或获得焦点时再读，稍后出现的 Project 无需刷新即被打开。重读不会让页面重新进入加载态。
- 失去唯一的 Project（被移除授权，或在别处被删除）时进入同一空状态。
- Agent 列表已读到且为空的 Project，Session 列表也不再一直加载。
