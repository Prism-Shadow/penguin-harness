# 长回复占用更少内存，Task 结束时不再读取整个 Trace

- **Date:** 2026-12-22
- **Type:** performance
- **Scope:** `core`, `plugins/goal`
- **PR:** [#2368](https://github.com/Prism-Shadow/penguin-harness/pull/2368)

[English](2026-12-22-long-reply-memory.md)

两项随回复或 Session 长度增长的开销不再增长。发给模型的内容与 Trace 的内容不变。

## 细节

- 流式回复的每个事件在读取后即释放。此前一条回复的全部事件会留在内存中，直到回复结束：一条由 100,000 个片段组成的回复，临近结束时占用 54 MB，现在为 3 MB。
- Goal 插件的 stop 钩子在每个 Task 结束时运行；Session 没有目标时，它只读取 Trace 的第一条记录。此前会解析整个文件，20 MB 的 Trace 要多花 0.12 秒。已安装该钩子的 Agent 会收到新版本 `2026.12.22.1` 的更新提示。
