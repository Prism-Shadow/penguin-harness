# 会话大纲保留名称和路径里的下划线与星号

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2464](https://github.com/Prism-Shadow/penguin-harness/pull/2464)

[English](2026-12-23-outline-preview-names.md)

会话大纲预览回答时，完整显示 `max_turns` 这样的名称和 `src/**/*.ts` 这样的路径。

## 细节

- 代码原样保留，其余文字里只去掉成对表示粗体、斜体或删除线的 `*`、`_` 和 `~~`。以前 `max_turns` 显示成 `maxturns`，`src/**/*.ts` 显示成 `src//.ts`。
