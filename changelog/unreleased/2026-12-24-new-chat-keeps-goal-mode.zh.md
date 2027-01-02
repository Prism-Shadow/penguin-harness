# “新建对话”会记住目标模式和 token 预算

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/session`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2455](https://github.com/Prism-Shadow/penguin-harness/pull/2455)

[English](2026-12-24-new-chat-keeps-goal-mode.md)

以前，在“新建对话”里打开目标模式后，只要去看一眼别的对话再返回，目标模式就关掉了，token 预算也没了。现在这两项会留在草稿里，重新加载页面后或草稿收进侧边栏后也还在，直到目标发送出去或你自己关掉目标模式。点击“新建对话”按钮时不带目标。
