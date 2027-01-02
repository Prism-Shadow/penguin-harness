# 插件市场支持同时下载多个插件

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/plugin`, `web`
- **PR:** [#2308](https://github.com/Prism-Shadow/penguin-harness/pull/2308)

[English](2026-12-18-parallel-batch-downloads.md)

插件市场批量下载时，本机最多能同时下载三个插件。每完成或取消一项，队列中的下一项就会开始下载。

下载面板显示每个插件的名称和传输量。鼠标悬停在名称上可查看完整包名。点击插件旁的停止按钮只会取消这一项下载。

点击「全部取消」会移除排队项，停止所有仍可取消的下载。已提交的安装会照常完成。重试失败项后，汇总仍会保留其他插件的结果。
