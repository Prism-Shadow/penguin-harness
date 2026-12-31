# 表单保存期间输入的文字不再丢失

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2488](https://github.com/Prism-Shadow/penguin-harness/pull/2488)

[English](2026-12-25-typed-while-saving.md)

在设置表单中，点击「保存」后继续输入的文字，此前会在服务器返回时被覆盖。现在它会留在表单里，等待再次保存。涉及 Agent 的设置和提示词、项目名称和新对话默认设置，以及上传限制和代理地址。

工单的进展说明、新成员的 ID 和浏览器页面的地址，如果发送期间又输入了内容，就不再清空输入框。编辑工单的某一部分时，这一部分也会保持打开。
