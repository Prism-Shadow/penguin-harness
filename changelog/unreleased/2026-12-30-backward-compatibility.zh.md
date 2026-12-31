# 向后兼容

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `library/session`, `library/workspace`, `packages/web`
- **PR:** [#2606](https://github.com/Prism-Shadow/penguin-harness/pull/2606)

[English](2026-12-30-backward-compatibility.md)

[移除 A2UI](2026-12-30-remove-a2ui.zh.md) 之后对旧数据的处理。用户无需任何操作。相关代码都标有 `COMPAT(1.0.0)`，由 session 库与 Web App 的维护者在 1.0 删除。

## 带 A2UI 块的旧回复

对话中的 ` ```a2ui ` 块按原样保存。Web App、复制、朗读、命令行与消息平台都把它显示为文字，无论有没有插件绘制回复：`library/session/src/a2ui-text.ts` 只在显示时转换，不写回任何内容。无法读取的块按原样显示。1.0 之后，这些块显示为代码。

## 填到一半的 A2UI 表单

浏览器为尚未发送的表单保存的答案不再被读取。Web App 在登录时把它们从浏览器中删除，也不再发送到账号。更新前就打开着的页面仍可能发送这类答案，服务端会跳过它们，同一批里的其他草稿照常保存。账号里已有的记录留在数据库中，随所属对话一起删除。

## 已有 Agent 上的 `a2ui` Skill

它与对它做过的改动都保留，不会被移除。
