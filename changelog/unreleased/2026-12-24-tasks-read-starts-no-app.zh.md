# 打开任务页面时，不再启动所有应用

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `plugins/task-manager`, `library/workbench`, `library/agent`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2467](https://github.com/Prism-Shadow/penguin-harness/pull/2467), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[English](2026-12-24-tasks-read-starts-no-app.md)

以前启动后第一次打开任务页面要等好几秒，期间其他请求也得不到响应：服务器会把每个 Agent 的每个应用都编译并启动一遍，只为了知道它们的名字。现在任务页面会立即打开，服务器正忙着处理其他页面时也一样。

## 细节

- 列表直接使用服务器内存中已有的应用信息。服务器启动后还没有打开过的应用，不会有会话需要显示，因此列表不会缺少内容。
- 现在只读取 Agent 的名字。以前每次读取都要查看每个 Agent 的插件、Vault、记忆和定时任务，以及每个应用的全部源文件；只要有会话在运行，每 2.5 秒就重复一次。
- 面向插件作者：`Workbenches.known` 返回某个 Agent 的应用及其页面 ID，不加载任何应用；`AgentLifecycle.agentNames` 返回项目中各个 Agent 的名字。
