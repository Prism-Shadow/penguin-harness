# 历史：单个 Task 内与大子会话下，分页仍受字节预算约束

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `trace`, `web`, `session`, `amsp`, `docs`
- **PR:** [#2209](https://github.com/Prism-Shadow/penguin-harness/pull/2209)
- **Issue:** [#2197](https://github.com/Prism-Shadow/penguin-harness/issues/2197)

[English](2026-12-14-history-page-budget.md)

只有一次 Prompt、Task 跑得很长并派生了大子会话的对话无法打开：整段历史是一个单元，每个子会话都展开进同一页，序列化时抛出 `RangeError: Invalid string length`，显示为「历史消息加载失败：Internal server error.」。现在无论对话形态如何，历史页都有界。

## 细节

- **单个 Task 按步切开。** 一页中最新的 Task 单独就超出字节预算时，这一页改为只含它最新的若干步：步以带着上一次请求的工具输出发出的 `request_begin` 为界，工具调用与其输出从不分开，压缩区间也不会被切开。页的游标从该步续读，`page` 信封新增 `taskStartedAt`，即该 Task 开始的时刻；`units` 只计页内开始的 Task，`prior.apiMs` / `prior.toolMs` 含该 Task 在切点之前的时间。
- **子会话计入页的大小。** `subagent` 指针只在其整棵子树仍放得进 4 MiB 页上限时才展开，否则保留指针记录，并把该子会话的 Token 用量计入 `prior.subagentTokens`。Web App 把这样的指针绑定到它的 `run_subagent` 卡片，卡片照常显示子会话快捷行，点开后在智能体面板中分页读取该子会话自己的历史。
- **Web App 跨页接续被切开的 Task。** 从某个 Task 中途开始的页按 `taskStartedAt` 打开该 Task，耗时按整个 Task 计；它之前的那一页不收口该 Task，不再多出一行统计。
- **所有历史应答都有硬上限。** 完整读取（不带参数的 `GET /messages`，或 `history` 流的完整形态）超过 256 MiB 即停止，应答 `413` `history_too_large`（流的 `error` 事件带同一错误码）；Web App 为它显示可读的说明。
- **重复读取跳过大子会话。** 每棵子会话子树的汇总（Token 用量与展开后的大小）在其 Trace 文件大小不变时保留，之后的分页不再重读这些 Trace。
- 服务端 API 与 AMSP 文档写明了新规则；页预算可在 trace 服务上设置，供测试使用。
