# Faster byte comparison in the image input test

- **Date:** 2026-12-16
- **Type:** process
- **Scope:** `core`
- **PR:** [#2276](https://github.com/Prism-Shadow/penguin-harness/pull/2276)
- **Issue:** [#2145](https://github.com/Prism-Shadow/penguin-harness/issues/2145)

[中文版](2026-12-16-core-input-image-comparison.zh.md)

The core test for pasted images switched to `Buffer.equals` to check every byte saved to the Session scratchpad and returned to the default timeout. It still checks that the Trace stores only a file reference.
