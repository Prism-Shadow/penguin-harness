# 长 Session 每轮的开销更小

- **Date:** 2026-12-22
- **Type:** performance
- **Scope:** `core`, `plugins/goal`
- **PR:** [#2368](https://github.com/Prism-Shadow/penguin-harness/pull/2368)

[English](2026-12-22-long-session-cost.md)

三项随 Session 或回复长度增长的开销不再增长。发给模型的内容与 Trace 的内容不变。

## 细节

- 模型请求不再先复制整段对话。这份副本原本用于把被截断的回复从历史中撤回；现在只在回复被截断时才查找要移除的那一轮。
- 流式回复的每个事件在读取后即释放。此前一条回复的全部事件会留在内存中，直到回复结束。
- Goal 插件的 stop 钩子在每个 Task 结束时运行；Session 没有目标时，它只读取 Trace 的第一条记录，此前会解析整个文件。
