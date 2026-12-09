# Agent 浏览器不在页面里留下可避免的自动化痕迹

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `browser-automation`
- **PR:** [#2107](https://github.com/Prism-Shadow/penguin-harness/pull/2107)

[English](2026-12-09-browser-footprint.md)

`penguin browser` 背后的页面脚本（`scan`、变化监视、点击与输入辅助）改在标签页主框架的隔离世界里运行：隔离世界由 `Page.createIsolatedWorld` 建立，导航后重新建立。它与页面共用 DOM，但不共用任何 JavaScript 全局量，因此页面里不再出现 `window.__penguinTm`、`window.__penguinSnap` 与 `scan` 留下的 `window._lci`，监视在两次调用之间保存的状态页面也看不到。只有 Agent 自己的 `exec` 脚本仍在页面的主世界运行，以便看见页面状态；它的辅助函数以及脚本自身的 `var` 与函数声明都留在脚本内部。

- `scan` 不再给没有 id 的列表容器写入 `id="_ljq<n>"`：`[FAKE ELEMENT] … selector: "…"` 提示改以从最近一个带 id 的祖先起的路径指代这类容器（例如 `#main > section:nth-child(3) > ul:nth-child(1) > li.row`），在 `exec` 里照样能找到全部条目。
- 我们自己的页面读取（`scan`、监视、等待加载、测量视口）不再以用户手势运行，因而不再赋予页面用户激活状态。`exec` 仍以用户手势运行，弹窗与写剪贴板照常可用。
- 任何后端都不开启页面的 `Runtime`、`Console` 或 `Log` 域。原始 `penguin browser cdp` 在所有后端拒绝 `Runtime.enable`、`Runtime.addBinding`、`Console.enable`、`Log.enable` 与 `Debugger.enable`（403 `cdp_refused`），主服务端也替其机器拒绝这些方法。
- 真实 Chromium 的页面脚本测试改以 `--password-store=basic` 启动 Chromium。此前在会话总线上没有可应答的密钥环的机器上，第一个 HTTP 请求会一直等待 Cookie 密钥，其后的每条 CDP 命令都超时。
- 新增一项真实 Chromium 测试，从页面自己的 JavaScript 检查：`scan`、输入、点击与 `exec` 不新增全局量、不写入属性、不触发控制台序列化，`scan` 也不赋予用户激活状态。
- Skill：跨源 iframe 的做法补充说明 `contextId` 的来源，以及上述三个域会被拒绝。
