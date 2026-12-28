# 用户自己的 Chrome 不再转发网络事件，并拒绝拖放文件

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `browser-automation`, `browser-extension`
- **PR:** [#2225](https://github.com/Prism-Shadow/penguin-harness/pull/2225)

[English](2026-12-11-chrome-relay-no-network-events.md)

PenguinHarness Browser 扩展与服务端现在对用户自己的 Chrome 采用同一条事件规则：被驱动标签页的 `Network` 与 `Audits` 事件一律不转发，无论命令要求哪些事件。扩展把这类事件名从标签页的转发列表中去掉，收到也直接丢弃；服务端在接收时同样丢弃，因此此前发布的扩展也受这条规则约束。机器中继此前已丢弃 `Network` 事件，现在也丢弃 `Audits` 事件。

两端拒绝的原始 CDP 命令也已对齐，对用户的 Chrome 与经机器中继的命令同样适用：

- 拒绝 `Network.loadNetworkResource`。
- 拒绝拖放数据中带文件的 `Input.dispatchDragEvent`，与此前拒绝 `DOM.setFileInputFiles` 同理。不带文件的拖放照常执行。
- 扩展现在也拒绝 `Network.clearBrowserCache`，服务端此前已拒绝。

内置浏览器不受影响。
