# Claude 拒绝先前的思考时，对话可以继续

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2598](https://github.com/Prism-Shadow/penguin-harness/pull/2598), [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031)

[English](2026-12-30-resend-without-thinking.md)

Claude 把思考与它之前的全部内容绑定，其中任何一处有改动，就以 HTTP 400 拒绝整个对话。现在 Agent 会去掉先前的思考，把同一请求再发一次，对话得以完整继续；此前则会缩减为一份交接说明，或以报错结束。
