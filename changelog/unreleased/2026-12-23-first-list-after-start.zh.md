# 无论有多少对话，启动后对话列表都能立即显示

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `trace`
- **PR:** [#2382](https://github.com/Prism-Shadow/penguin-harness/pull/2382)

[English](2026-12-23-first-list-after-start.md)

服务器每次启动后，都会把对话索引与磁盘上的文件核对一遍。此前它逐个查看文件，并且不论有没有变化都把每条记录重写一次，对话有几千个时要花很多秒。现在只写入有变化的记录，并分成很短的几段来查看文件，中间会先回应其他请求。
