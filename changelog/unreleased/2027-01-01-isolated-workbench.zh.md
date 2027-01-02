# 在独立站点运行 Workbench 页面

- **Date:** 2027-01-01
- **Type:** feature
- **Scope:** `library/workbench`
- **PR:** [#2628](https://github.com/Prism-Shadow/penguin-harness/pull/2628)

[English](2027-01-01-isolated-workbench.md)

Workbench 作者可以在 `WebModule.sessionTabs` 中为静态页面设置 `isolated: true`。从应用中心打开时，页面不能访问已登录的 Harness API，也不需要安装 SDK。独立站点不可用时，Harness 不会改用自己的源运行该页面。
