# 新组件库有了表单草稿和离开前的询问

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `kit`, `web`

[English](2026-12-25-kit-unsaved-changes.md)

`@prismshadow/penguin-kit` 有了 `useFormDraft`、`useGuardedClose`、`useSaving` 和 `UnsavedChangesPrompt`：新表单不再需要旧组件库，Agent 生成的页面也能在丢失输入内容之前先询问。

## 细节

- 「保存」和「重置」按钮可以用 `Button` 的 `unchanged`：表单有修改之前不能点，与 `disabled` 互不影响。
- 在全部表单换完之前，应用里两个组件库的表单共用一份记录（`packages/web/src/lib/unsaved/join-forms.ts`）；同时有两种表单的对话框只问一次。
- 只有这个文件可以从旧组件库取用 `markUnsaved`、`clearUnsaved`、`markSaving`、`clearSaving` 和 `isSaving`，所以上限表里新增了这五个名字。
