# 应用页面有未保存的修改时，关闭前会先询问

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `web`, `workbench`, `kit`

[English](2026-12-25-app-page-unsaved.md)

Agent 做的应用里可能有还没保存的表单。现在，关闭或重新加载这个应用、切换到其他 Project、关闭窗口或退出时，PenguinHarness 会先用自己的话问一句。选择“放弃修改”总能继续。只是去看别的页面则不会问，因为应用仍在运行。

## 细节

- 用 `@prismshadow/penguin-kit` 做的页面会通过 `useFormDraft` 或 `useUnsavedChanges` 自动告诉应用。
- 其他页面可以向外层窗口发送 `{ type: "penguin:unsaved", unsaved: true }`，全部保存后再发送 `false`。什么都不说的页面和以前一样直接关闭。
