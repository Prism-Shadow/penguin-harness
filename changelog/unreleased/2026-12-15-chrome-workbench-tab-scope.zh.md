# 浏览器：远程 Chrome 工作台在所属 Session 中打开标签页

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `browser-automation`
- **PR:** [#2233](https://github.com/Prism-Shadow/penguin-harness/pull/2233)
- **Issue:** [#2040](https://github.com/Prism-Shadow/penguin-harness/issues/2040)

[English](2026-12-15-chrome-workbench-tab-scope.md)

远程 Session 的 Chrome 工作台在没有打开标签页时，通过**新建标签**按钮或地址栏打开的页面现在归属该工作台的 Project、Session 与机器。按钮与地址栏会把工作台的 scope 与 machine 传给服务端，因此即使焦点在另一个对话上，新页面也会加入该远程 Session，并能被它的 Agent 看到。
