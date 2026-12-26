# A conversation with a draft opens in one go

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `kit`, `web`

[中文版](2026-12-24-draft-opens-once.zh.md)

When a conversation opened with a draft in its message box, the box was drawn a second time in the same frame only to make Send available, which made that frame longer. It now opens with Send available. New for `PromptInput` in the component library: `defaultHasText`.
