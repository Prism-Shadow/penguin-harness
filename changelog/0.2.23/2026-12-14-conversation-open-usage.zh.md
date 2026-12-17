# 打开对话不再读取全部对话的用量

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `server`, `library/observability`
- **PR:** [#2207](https://github.com/Prism-Shadow/penguin-harness/pull/2207)
- **Issue:** [#2199](https://github.com/Prism-Shadow/penguin-harness/issues/2199)

[English](2026-12-14-conversation-open-usage.md)

对话头部的成本读数与详情弹层，此前从所属 Agent 的整张逐 Session 用量表（即成本中心的仪表盘查询）里挑出当前对话那一行。每次打开对话都要请求一次这张表，冷启动加载页面时还会请求两次。在 6,000 个对话、41.4 万条用量记录的数据根上，单次应答 590 KB，并使服务端阻塞约 450 ms，同时在途的该对话历史请求也随之被拖慢。

## 细节

- `GET /api/projects/:projectId/usage/sessions/:sessionId` 返回 `{ usage }`：该 Session 的累计用量行，与逐 Session 用量表中它那一行相同（含子会话的用量），首个请求之前为 `null`。它经 session 索引读取，在上述规模下 3 ms 即可应答，而整张表约需 500 ms。
- 限定到指定 Session 的用量查询改走 `idx_usage_session_ts`，不再走 Project 的日期索引，公司模式按 Session 计算成本的查询同样受益。
- 头部只在进入对话、运行回到空闲与打开详情弹层时读取自己这一行；列表刷新或标题、活跃时间变化不再触发重读。
- 在 6,000 个对话的数据根上，切换对话的首屏时间从 643 ms 降到 124 ms，API 载荷从 822 KB 降到 229 KB；在 20 Mbps / 40 ms 链路下从 1,241 ms 降到 204 ms。刷新页面的首屏时间从 1,050 ms 降到 344 ms，冷启动加载页面的 API 载荷从 1.52 MB 降到 0.34 MB。
- 运行较旧服务端的机器上的 Session 仍显示该机器计算的成本，见[向后兼容](2026-12-14-backward-compatibility.zh.md)。
