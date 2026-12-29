# A bad plugin index address is explained in the page's language

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/plugin`, `library/setting`, `web`

[中文版](2026-12-24-plugin-index-address-words.zh.md)

A plugin index address that is not an http(s) address was refused with an English sentence, on the Chinese page too. The page now names the address and says what it must look like, in Chinese or English.

## Details

- `PUT /api/admin/plugin-config` answers `400` `invalid_http_url` for such an address.
- Every refused field is now named in the error's `details.field`, and a value outside its pattern stands in `details.value`.
- A settings field can declare a `patternErrorCode` beside its `patternErrorMessage`.
