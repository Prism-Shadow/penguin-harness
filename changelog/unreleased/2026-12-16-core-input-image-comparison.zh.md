# 加快图片输入测试中的字节比对

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `core`
- **PR:** [#2276](https://github.com/Prism-Shadow/penguin-harness/pull/2276)
- **Issue:** [#2145](https://github.com/Prism-Shadow/penguin-harness/issues/2145)

[English](2026-12-16-core-input-image-comparison.md)

core 的图片粘贴测试改用 `Buffer.equals` 逐字节校验写入 Session scratchpad 的图片，并恢复了默认超时。测试仍会检查 Trace 是否只记录了文件引用。
