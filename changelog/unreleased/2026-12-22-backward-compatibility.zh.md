# 向后兼容

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `amsp`, `library/trace`, `web`
- **PR:** [#2368](https://github.com/Prism-Shadow/penguin-harness/pull/2368)

[English](2026-12-22-backward-compatibility.md)

## 审批仍会拖住回复时写下的 Trace

此前，回复中的某个调用等待审批时，引擎会停止读取这条回复，因此当时的 Trace 把等待时间记在请求之内。`packages/amsp/src/records/reply-timing.ts` 依据记录识别这类请求（等待期间回复没有写出任何内容），并照旧从生成时长中扣除等待；回复未曾停顿的请求按完整时长计算。有一种旧情形不再能区分：等待的调用之后还有文本的回复，现在会连同等待一起计时，其输出速度因此偏低。Trace 格式不变，不改写任何文件，用户无需操作；Session 的窗口缓存值会在下次读取时重新计算一次。

该文件中的 `heldBackMs` 以及它读取的 `waits` 与 `produced` 可在下一个大版本移除，届时不再需要为 2026-12-22 之前的 Trace 给出准确的输出速度。
