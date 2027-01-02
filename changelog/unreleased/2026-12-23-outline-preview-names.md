# The conversation outline keeps the underscores and asterisks of names and paths

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2464](https://github.com/Prism-Shadow/penguin-harness/pull/2464)

[中文版](2026-12-23-outline-preview-names.zh.md)

Showed names such as `max_turns` and paths such as `src/**/*.ts` in full where the conversation outline previews an answer.

## Details

- Kept code as it is, and dropped `*`, `_` and `~~` from the rest of the text only where a pair of them marks bold, italic or struck text. `max_turns` used to appear as `maxturns`, and `src/**/*.ts` as `src//.ts`.
