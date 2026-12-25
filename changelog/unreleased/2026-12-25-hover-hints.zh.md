# 悬停提示不再通过旧组件库读取页面

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`

[English](2026-12-25-hover-hints.md)

悬停提示写什么、何时显示，现在由应用自己的代码决定，不再依赖 `@prismshadow/penguin-ui`。提示本身和原来一样。

## 细节

- 规则在 `packages/web/src/lib/hint-text.ts`：`data-tooltip` 的请求、文字是否已经完整显示，以及页面截断的行。
