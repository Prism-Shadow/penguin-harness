# 插件索引地址有误时，用页面的语言说明

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/plugin`, `library/setting`, `web`

[English](2026-12-24-plugin-index-address-words.md)

插件索引里填了不是 http(s) 的地址时，中文页面上显示的也是一句英文。现在页面会指出是哪个地址，并用中文或英文说明正确的写法。

## 细节

- 遇到这样的地址，`PUT /api/admin/plugin-config` 返回 `400` `invalid_http_url`。
- 被拒的字段名现在写在错误的 `details.field` 中，不符合格式的值写在 `details.value` 中。
- 设置字段可以在 `patternErrorMessage` 之外再声明 `patternErrorCode`。
