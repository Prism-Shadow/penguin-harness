# Kit Checks 占用更少的机器

- **Date:** 2026-12-24
- **Type:** process
- **Scope:** `scripts`, `web`

[English](2026-12-24-fewer-machine-minutes.md)

以前，Gallery 的浏览器测试和页面截图对比是两个任务，各自构建同一份 Gallery。现在合并为一个任务 “Gallery and pictures”；其中一半失败时，另一半照常运行。

在主题分支上，这个任务和 “What the owner sees” 一样，只对标明定稿的提交运行：在提交信息里写 `Final: yes`，或在该分支上手动启动工作流。其他运行会在摘要中写明这两部分没有运行。类型检查、Web 测试、组件库及其文档仍在每次推送时检查；`ui-rewrite` 和 `kit/next` 始终全部运行。

## 细节

- 两个 “What the owner sees” 任务中，只有分到需要 WebKit 的测试的那个才会安装它。
