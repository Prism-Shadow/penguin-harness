# 飞书凭据测试只对已存域名使用已存 App Secret

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `messaging`
- **PR:** [#2221](https://github.com/Prism-Shadow/penguin-harness/pull/2221)

[English](2026-12-11-feishu-test-saved-secret-domain.md)

`POST /api/sessions/:sessionId/messaging/feishu/test` 仍逐字段回落已存绑定，但已存的 App Secret 只在测试发往已存 API 域名时使用。草稿填了别的域名，就须自带 App Secret；否则测试答 `400 feishu_secret_required`，不访问任何主机。在绑定编辑器里改了域名之后，点「测试」前要重新填写 App Secret。
