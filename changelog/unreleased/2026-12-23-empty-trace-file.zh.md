# Trace 文件没有任何记录时，对话仍可继续

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `trace`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2439](https://github.com/Prism-Shadow/penguin-harness/pull/2439)

[English](2026-12-23-empty-trace-file.md)

服务端如果在创建 Trace 文件之后、写入第一条记录之前结束，这个对话就无法再用：每条消息都会被拒绝，返回 409 `session_unrecoverable`。现在会跳过这样的文件，以及第一行没有写完整的文件：对话从前一个文件继续；没有前一个文件时，以原来的 id 重新开始。已经带有这种文件的对话可以恢复使用。当时未结束的 Task 会在它最后写入的那个 Trace 文件里收尾。
