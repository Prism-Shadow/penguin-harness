# PRFC-0047 按需 MCP 发现与执行

[English](PRFC-0047-on-demand-mcp.md)

- Feature Name: `on-demand-mcp`
- Start Date: 2026-12-02
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.zh.md)「Agent Sandbox」、[PRFC-0018](./PRFC-0018-amsp.zh.md)「AMSP 与 Agent API」、[PRFC-0044](https://github.com/Prism-Shadow/penguin-harness/pull/2152)「用 CodeMode 编排会话工具」（提案中）、[PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049)「MCP OAuth 登录」（提案中）

## Summary

MCP Server 可以标记为 `exposure: on-demand`（按需）。它的工具 Schema 不再放进请求，打开模型上下文时也不再等它连接。模型通过两个固定工具使用这类 Server：`mcp_search` 查找工具并返回输入 Schema，`mcp_call` 执行工具，审批、Trace 和输出处理与其他工具走同一条路径。没有写 `exposure` 的条目是 `direct`（直接），行为与今天相同。

## Motivation

今天，每个已配置 MCP Server 的每个工具都会以 `mcp__<server>__<tool>` 的形式发给模型，而且上下文的第一个请求要等所有 Server 连接完。代价有三项：

- **上下文占用。** pi 的评测目录里，GitHub Server 有 91 个工具，每个请求因此多出大约 26,000 个 token，包括完全用不到 GitHub 的请求。
- **等待。** 一个慢的 Server 就会拖慢第一次回答，最长拖到它的连接超时。
- **无法变动。** 供应商按前缀缓存请求，而 `tools` 在最前面。对话中途改动一个工具，供应商就要按全价重新读取整段对话。

## Guide-level explanation

| | `direct`（省略时也是） | `on-demand` |
| --- | --- | --- |
| 模型一开始看到什么 | 每个工具及其 Schema | `mcp_search` 描述中的一行 |
| 何时连接 | 上下文的第一个请求之前 | 第一次使用时 |
| 如何调用工具 | `mcp__<server>__<tool>` | `mcp_call` |

`direct` 适合工具少、大多数轮次都会用到的 Server；`on-demand` 适合工具多或只是偶尔使用的 Server。

模型向 `mcp_search` 询问「list open pull requests」，得到匹配的工具及其 Schema，所以下一步就可以调用。用户看到的审批卡片与直接调用时相同，上面写明这次调用对应的 Server 和工具。

## Reference-level explanation

### 配置

`exposure` 取 `direct` 或 `on-demand`。`description` 是运维者写的一行说明，按字面使用。`disabledTools` 列出 Agent 既搜不到也调不了的工具，对直接 Server 同样有效。加载配置时绝不把字段写回文件。

### `mcp_search` 中的 Server 列表

`mcp_search` 的描述为每个按需 Server 写一行：名称和运维者写的 `description`，所有 Server 共用一个固定的空间。列表只含配置里写明的内容，在一个上下文的生命期内固定不变。它不放在系统提示词里，因为从 Trace 重新打开的 Session 沿用当时记录的提示词，工具却取自当前配置。

Server 自带的 `instructions` 绝不进入列表。它们是外来文本，放在那里的话，还没有人用到这个 Server，每个请求就已经在读它们了。

### 搜索

搜索按名称、描述和参数中的词对工具排序。答复还有空间时，最匹配的工具带有输入 Schema，过长的会缩短；其余只列出名称。只给 `server`、不给 `query` 时，列出该 Server 的工具。

搜索以各 Server 的实时列表为准，并连接它需要的 Server。对每个 Server 只等待有限的时间；没有应答的会在结果中点名，其余 Server 照常作答。

### 一次调用

1. **Hook** 在建立任何连接之前判断调用。它们收到的调用与直接调用相同：`mcp__<server>__<tool>` 加上该工具自己的参数。因此 Server 改为按需后，匹配工具名的 hook 仍然有效。
2. **审批**针对目标工具。权限取条目的 `permission`；没有设置时取已连接的 Server 对该工具的说明（`readOnlyHint`）；两者都没有说明时按 `rw` 处理。判为只读的调用，如果到发出时 Server 已把该工具改为可写，就会被拒绝。
3. **执行。** 工具不存在或已禁用时，拒绝调用。参数原样发给 Server，与直接 Server 相同：若由宿主检查，就要运行 Server 自己写的 `pattern` 表达式，其中一个就可能让宿主卡住几分钟。超时、取消、Trace、图片和输出上限都与其他工具相同。

`mcp_search` 本身是只读的。用直接名称调用按需工具时，会得到应当使用的 `mcp_call`。

### 连接中断

断开的 Server 在下一次用到时重新连接。已经发出的调用不会重发，唯一的例外是 Server 明确表示没有执行：`401` 之后换了新令牌，或会话已过期，这时重发一次。

### 兼容性

没有 `exposure` 的条目，工具名称、连接时机和在 `tools` 中的位置都不变。旧版本忽略新字段：把按需条目当作直接条目，并重新提供已禁用的工具。重新安装插件的 Server 时，保留已安装条目的 `exposure` 和禁用的工具；原有 `permission` 更严格时也予以保留。AMSP 没有新的记录类型。凭据由宿主附加（[PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049)），这两个工具都不会携带凭据。

## Invariants

### 按需 Server 不改动请求前缀

> Session 在一个打开的上下文中运行期间，任何按需 Server 的连接、重连或工具变化，都不改变[发给模型的工具](#mcp_search-中的-server-列表)。

只有供应商的提示词缓存有效，才谈得上节省。`tools` 只要变一个字节，整段对话就都用不上缓存。

### 打开上下文绝不等待按需 Server

> 打开上下文时，不连接、不列举、也不等待任何按需 Server。

否则，即使 Schema 藏了起来，每个装上的 Server 仍会耗费时间和内存。

### 调用按目标判断

> [禁用的工具、hook 和审批](#一次调用)针对 `mcp_call` 指明的 Server 和工具，依据发起调用的 Session 的配置，与直接调用该工具完全一样。

如果按网关自己的名称判断，一次批准就等于放行所有 Server 的所有工具。

### 结果不明的调用绝不重复

> 结果不明的工具调用按失败上报，宿主[绝不再次发送](#连接中断)。

连接断开之前，Server 可能已经执行。重发可能会把同一条消息发两次。

### 省略 exposure 即 direct

> 没有 [`exposure`](#配置) 的条目在任何版本、任何文件里都是直接的。

升级不能拿走 Agent 的工具，条目的含义也必须单看条目就能读懂。

## Drawbacks

- **多一步**，而且每个 Session 的首次搜索要等 Server 连接。
- **对参数的约束变弱。** 供应商只把 `arguments` 看作任意对象，错误的参数会到达 Server，由它的错误信息告诉模型。
- **弱模型上的效果未经证实。** 公开的收益数据针对供应商内建的搜索。
- **一次搜索或尚未答复的审批就可能启动 Server**，因为只有实时列表说明工具会做什么。今天的直接 Server 同样不经询问就启动。

## Rationale and alternatives

固定的一对工具适用于所有模型供应商，前缀保持稳定，而且每次 MCP 调用都成为 harness 本来就会审批、显示、取消和记录的工具调用。

| 备选方案 | 不采用的原因 |
| --- | --- |
| **给模型用的 CLI**，在 shell 中执行 | `exec_command` 是写入工具，所以每次搜索都要询问用户。shell 持有服务器的 API token，而这个 token 可以替用户批准它本应受限的调用。沙箱断网时连不上宿主。图片会丢失 |
| **供应商原生的延迟加载**，或基于它的 Codex `tool_search` | 只有部分供应商的部分模型支持。在别处模拟的话，每次搜索都会改动 `tools` 并丢掉缓存 |
| **pi 的 `codemode`**，由脚本调用工具 | 需要脚本沙箱，而我们的还只是提案（[PRFC-0044](https://github.com/Prism-Shadow/penguin-harness/pull/2152)） |
| **省略 `exposure` 表示按需** | 升级会悄悄拿走提示词、Skill 和 hook 中点名使用的工具 |

## Prior art

[pi](https://github.com/earendil-works/pi) 按 Server 设置暴露方式，并把参数名纳入排序。[Codex](https://github.com/openai/codex) 的搜索返回完整 Schema，并在调用时再次检查禁用的工具。这些做法我们全部采用。[Claude Code](https://code.claude.com/docs/en/mcp) 通过 Anthropic 的工具搜索延迟加载。[MCP 客户端最佳实践](https://modelcontextprotocol.io/docs/2026-07-28/develop/clients/client-best-practices)把「单一、稳定的调用工具」列为保住提示词缓存的办法之一。

## Unresolved questions

1. **新 Server 默认用哪种方式。** 在用弱模型比较过两种方式之前，新条目是 `direct`。无论结果如何，省略该字段的含义不变。
2. **远程 Server 的网络策略。** Session 的[沙箱](./PRFC-0009-sandbox.zh.md#约束什么)不适用于 `http` 和 `sse` 连接，它们由宿主建立。直接 Server 也是如此。

---

## Changes

### v1.0.0

- 初始版本：每个 Server 的 `exposure`（省略即 `direct`）、工具 `mcp_search` 与 `mcp_call`、在每个上下文内固定的 Server 列表、禁用的工具，以及五条不变量。
