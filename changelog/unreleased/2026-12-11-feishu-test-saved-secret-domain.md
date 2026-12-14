# Feishu credential test uses the saved App Secret only for the saved domain

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `messaging`
- **PR:** [#2221](https://github.com/Prism-Shadow/penguin-harness/pull/2221)

[中文版](2026-12-11-feishu-test-saved-secret-domain.zh.md)

`POST /api/sessions/:sessionId/messaging/feishu/test` still falls back to the saved binding field by field, but the saved App Secret is used only when the test goes to the saved API domain. A draft that names another domain must include its own App Secret. Without one, the test answers `400 feishu_secret_required` and contacts no host. In the binding editor, after you change the domain, type the App Secret again before you click Test.
