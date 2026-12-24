# 问题报告改用新组件库

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `web-plugin`

[English](2026-12-25-report-on-kit.md)

「报告问题」打开的对话框，以及消息和通知里的这个操作，现在都用 `@prismshadow/penguin-kit` 的组件。

## 细节

- 生成、隐藏敏感信息和打开报告的代码，从 `@prismshadow/penguin-ui` 移到 `packages/web/src/lib/report`；业务库从 `@prismshadow/penguin-web/internal` 导入。
- 这个操作仍是红色：`Link` 新增 `tone="destructive"`，用于出错后的下一步。
- 插件从 `@prismshadow/penguin-web-plugin` 导入类型和 `failureWords`。
- 用 `@prismshadow/penguin-ui` 构建的旧插件里的「报告问题」也打开同一个对话框：应用会接过这类插件在旧组件库里打开的报告。
