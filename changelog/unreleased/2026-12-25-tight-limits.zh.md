# 合并包不再给新的手写样式留余量

- **Date:** 2026-12-25
- **Type:** process
- **Scope:** `ui-rules`, `scripts`

[English](2026-12-25-tight-limits.md)

`node scripts/check-ui-rules.mjs --tight` 发现上限高于实际数量时会失败。以前只要没超过旧的上限，新增的手写样式不会有任何提示。

## 细节

- 它会列出 `library/ui-rules/hand-limits.json` 和 `old-library-limits.json` 里每个偏高的上限，以及实际找到的数量。用 `--update-baseline` 调低。
- 这个选项用于合并包的收尾检查。不加它时，检查不会提示上限偏高，所以单个分支可以把调低上限留给合并包。
