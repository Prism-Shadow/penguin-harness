# 在后台同时安装多个插件

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/plugin`, `web`
- **PR:** [#2307](https://github.com/Prism-Shadow/penguin-harness/pull/2307)

[English](2026-12-18-parallel-plugin-installs.md)

在插件市场把安装转入后台后，可以继续安装其他插件。搜索、切换分类或更换布局时，后台任务仍会继续，直至把插件装到指定的 Agent 上。

每个插件独立显示进度和日志，可以单独取消。点击批量下载中正在安装的插件可以重新展开下载面板。同一台机器上的同一个包不会重复安装。
