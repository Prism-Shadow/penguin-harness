# 任务管理器只在真正复制成功后才提示已复制

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `task-manager`
- **PR:** [#2462](https://github.com/Prism-Shadow/penguin-harness/pull/2462)

[English](2026-12-23-task-manager-copy-result.md)

通过普通 HTTP 打开页面时，任务管理器里的**复制会话 ID**、**复制命令**和**复制 PID** 也能用了。

## 细节

- 改用 Web App 其他复制按钮的同一套做法，浏览器不提供剪贴板时有后备方案。以前这种页面会提示已复制，剪贴板里却什么也没有。
- 复制成功后才显示「已复制」。
