# 任务管理器 Skill 有了新版本号，Kit Checks 也会检查版本号

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `plugins/task-manager`, `ci`

[English](2026-12-25-plugin-versions-on-our-line.md)

任务管理器 Skill 的文字改过，版本号却没有变，已安装它的 Agent 因此收不到更新提示。现在它有了新版本号。

Kit Checks 会把改动过的插件与 main 比较，缺少新版本号时失败。以前只有提交到 main 的 PR 才会检查。
