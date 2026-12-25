# 项目、机器人、机器、账号和资源限制改用组件库的提示和表单草稿

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `project`, `sandbox`, `machine`, `auth`, `messaging`

[English](2026-12-25-project-messaging-kit-notices.md)

这五处的短提示，以及表单里未保存的修改，现在都直接来自组件库，不再需要旧的组件库。

## 细节

- 这里的短提示都停留 5 秒。以前「已保存」2.5 秒后消失，出错提示 6 秒后消失。
