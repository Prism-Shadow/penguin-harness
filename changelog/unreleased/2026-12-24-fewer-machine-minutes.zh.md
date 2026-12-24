# Kit Checks 占用更少的机器

- **Date:** 2026-12-24
- **Type:** process
- **Scope:** `scripts`, `web`

[English](2026-12-24-fewer-machine-minutes.md)

以前，Gallery 的浏览器测试和页面截图对比是两个任务，各自构建同一份 Gallery。现在合并为一个任务 “Gallery and pictures”；其中一半失败时，另一半照常运行。

在主题分支上，这个任务和 “What the owner sees” 一样，只对标明定稿的提交运行：在提交信息里写 `Final: yes`，或在该分支上手动启动工作流。其他运行会在摘要中写明这两部分没有运行。类型检查、Web 测试、组件库及其文档仍在每次推送时检查；`ui-rewrite` 和 `kit/next` 始终全部运行。

如果之前的运行已经用同样的文件构建过各个包或 Web App，任务就直接取用，不再重新构建。构建结果保留三天，名称由参与构建的全部内容算出；任务日志会用一行写明它取自哪次运行，或是由本任务自行构建。只使用推送到同一仓库的运行产生的构建，绝不使用 pull request 的。没有可用的构建时，任务照旧自行构建。

## 细节

- 两个 “What the owner sees” 任务中，只有分到需要 WebKit 的测试的那个才会安装它。
