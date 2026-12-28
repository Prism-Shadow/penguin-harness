# PRFC-0047 按需 MCP 发现与执行

[English](PRFC-0047-on-demand-mcp.md)

- Feature Name: `on-demand-mcp`
- Start Date: 2026-12-02
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.zh.md)「Agent Sandbox」、[PRFC-0018](./PRFC-0018-amsp.zh.md)「AMSP 与 Agent API」、[PRFC-0044](https://github.com/Prism-Shadow/penguin-harness/pull/2152)「用 CodeMode 编排会话工具」（提案中）、[PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049)「MCP OAuth 登录」（提案中）

## Summary
[summary]: #summary

MCP Server 可以标记为 `exposure: on-demand`（按需）。它的工具 Schema 不再放进请求，打开模型上下文时也不再等它连接。模型通过两个固定工具使用这类 Server：`mcp_search` 查找工具并返回输入 Schema，`mcp_call` 执行工具，审批、Trace 和输出处理与其他工具走同一条路径。没有写 `exposure` 的条目是 `direct`（直接），行为与今天相同。

## Motivation
[motivation]: #motivation

今天，每个已配置 MCP Server 的每个工具都会以 `mcp__<server>__<tool>` 的形式发给模型，而且上下文的第一个请求要等所有 Server 连接完。这带来三项代价：

- **上下文占用。** pi 的评测目录里，GitHub Server 有 91 个工具，名称、描述和输入 Schema 合计约 104,000 个字符，大约 26,000 个 token。每个请求都带着它们，包括完全用不到 GitHub 的请求。
- **等待。** 一个慢的 Server 就会拖慢第一次回答，最长拖到它的连接超时（默认 10 秒）。
- **无法变动。** 供应商按前缀缓存请求，而 `tools` 在最前面。对话中途增加或刷新一个工具，供应商就要按全价重新读取整段对话。

如果什么都不做，用户只能二选一：少装 Server，或者在每个请求里为所有 Server 付费。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 选择 Server 的暴露方式

```yaml
tools:
  mcpServers:
    - name: github
      config:
        url: https://api.githubcopilot.com/mcp/
        headers:
          Authorization: Bearer ${GITHUB_MCP_TOKEN}
        exposure: on-demand
        description: Issues, pull requests and repository contents
        disabledTools: [delete_file]
    - name: local-sqlite
      config:
        command: mcp-server-sqlite
        args: ["--db-path", "./app.db"]
```

`github` 是按需的。`local-sqlite` 没有写 `exposure`，所以是直接的。

| | `direct`（省略时也是） | `on-demand` |
| --- | --- | --- |
| 模型一开始看到什么 | 每个工具及其 Schema | `mcp_search` 描述中的一行 |
| 何时连接 | 上下文的第一个请求之前 | 第一次使用时 |
| 如何调用工具 | `mcp__<server>__<tool>` | `mcp_call` |
| 工具列表变化时 | 模型在下一个上下文拿到新列表；同一上下文内重新连接不会改变列表 | Server 已连接时，下一次搜索就能看到；未连接时见[工具目录](#搜索与工具目录) |

`direct` 适合工具少、大多数轮次都会用到的 Server；`on-demand` 适合工具多或只是偶尔使用的 Server。

### 模型怎么用

Agent 至少有一个按需 Server 时，会多出两个工具；没有按需 Server 的 Agent 看不到它们。

```text
mcp_search { "query": "list open pull requests" }
  → github  list_pull_requests  "List pull requests in a repository"  { owner, repo, state?, … }
    … up to 8 matches, each with its input schema while the answer has room

mcp_call { "server": "github", "tool": "list_pull_requests",
           "arguments": { "owner": "Prism-Shadow", "repo": "penguin-harness", "state": "open" } }
```

搜索结果自带 Schema，所以下一步就可以调用。`mcp_search` 只给 `server`、不给 `query` 时，列出该 Server 的工具；Server 较大时只列出名称和描述的开头，Schema 要再搜索才能看到。`mcp_call` 也接受完整名称 `mcp__github__list_pull_requests`，因此按这种名称书写的 Skill 仍然可用。

用户看到的审批卡片与直接调用时相同，上面写明这次调用对应的 Server 和工具。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 配置

- `exposure` 取 `direct` 或 `on-demand`。省略表示 `direct`，加载配置时绝不把这个字段写回文件。
- `description` 是运维者写的一行说明，按字面使用：其中的 `${KEY}` 不是 Vault 引用。
- `enabledTools` 和 `disabledTools` 把 Server 限制在部分工具上。过滤在发现工具时生效，每次调用时再检查一遍。两边都列出的工具视为禁用。
- 修改 `exposure`、`description`、`permission` 或过滤列表不会重启 Server；只有改变连接方式才会。

### `mcp_search` 中的 Server 列表

`mcp_search` 的描述为每个按需 Server 写一行：名称和运维者写的 `description`。没有描述的 Server 只显示名称。每行最多 250 个字符，整个列表最多 4,096 个字符。超长时所有描述均匀缩短，名称最后才舍弃。

列表在一个上下文的生命期内固定不变。它放在工具描述里而不放在系统提示词里，是因为从 Trace 重新打开的 Session 沿用当时记录的提示词，工具却取自当前配置；列表若在提示词里，就可能列出已经不存在的 Server。列表只含配置里写明的内容，所以只要配置没变，重新打开的 Session 得到的列表也不变。

Server 自带的 `instructions` 绝不进入列表。它们是外来文本，放在那里的话，还没有人用到这个 Server，每个请求就已经在读它们了。

### 搜索与工具目录

搜索用 BM25 对 Server 名、工具名、标题、描述以及参数的名称和描述排序，名称的权重更高。默认返回 8 条结果。过大的输入 Schema 先压缩再显示。一次答复最多 15,000 个字符：最匹配的工具带有 Schema，放不下的只列出名称。不带查询列出某个 Server 时，全部 Schema 不超过 6,000 个字符就完整显示，否则只显示各工具的名称和描述的开头。

宿主为每个 Server 保存一份工具目录，搜索从目录中作答，因此搜索已知的 Server 不必先启动它。第一次搜索未知的 Server 时会连接它。连接不上的 Server 会在结果中点名，其余 Server 照常作答。

一份目录只属于一种传输配置和一个凭据，用哈希标识。描述中出现的 Vault 值和 token 会被替换。Server 自己写进 `enum`、`const` 或名称里的 Vault 值则保留，否则调用无法与之匹配。有了 [PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049) 之后，在这些位置带有登录 token 的工具会被略去，直接 Server 也一样。配置改变或账号登出时，目录被丢弃；Server 连接或通知列表有变时，目录被刷新。

一份工具目录自读取起 30 分钟内有效；空目录从不保留，因为 Server 可能只是还没准备好。没有 Session 连接时，没有人会得知 Server 改变了工具，所以只凭记忆得出的答复需要核实：列出某个 Server 的工具，或搜索没有任何匹配时，会连接所涉及的、仅凭记忆的 Server 再查一次，每个上下文对每个 Server 最多一次。这时若连不上，答复会给出记住的内容并写明这一点。对已保存的条目测试连接，会丢弃它的目录。目录只保存在宿主的内存里，总大小有固定上限，因此重启的代价是每个 Server 重新连接一次。

### 一次调用

1. **Hook。** pre-tool hook 只凭调用本身判断目标工具，此时还没有建立任何连接。hook 放行或拒绝后，决定就此作出。
2. **审批。** hook 没有作决定时，宿主在必要时先连接，再到 Server 的实时列表中查找工具，绝不只凭目录，然后就目标工具请求审批。权限取条目的 `permission`；没有设置时取实时的 `readOnlyHint` 注解；两者都没有说明时按 `rw` 处理。卡片显示 Server 和工具。
3. **检查。** 审批之后、发出之前：工具不存在时，返回名称最接近的几个；参数不符合工具的 Schema 时，拒绝调用。校验器无法编译的 Schema 不能说明参数对错，这时参数原样发给 Server。
4. **执行。** 超时、取消、Trace、图片结果和输出上限都与普通工具相同。超出上限的输出会截断，全文存成模型可以读取的文件。

判断一次调用就会连接它的 Server：目录不说明工具会做什么，只有实时列表带有注解。因此 Server 可能在人作出答复之前就已启动，但工具不会运行。连不上 Server，或列表里没有该工具时，权限为 `rw`。判为 `r` 的调用受这个判断约束：如果到发出时 Server 已把该工具列为可写（包括在此期间新建的连接上），调用会在到达 Server 之前被拒绝；模型可以再次调用，重新判断。

Hook 收到的调用与直接调用相同：无论模型怎么写，名称都是 `mcp__<server>__<tool>`，参数都是该工具自己的参数。因此 Server 改为按需后，匹配工具名的 hook 仍然有效；匹配 `mcp_call` 的 hook 只会看到没有指明目标的调用。Trace 里保留模型写下的 `mcp_call`。

`mcp_search` 的权限是 `r`，只读模式不会为它询问用户。用直接名称调用按需工具会失败，错误信息给出应当使用的 `mcp_call`。

### 连接中断

断开的 Server 在下一次用到时重新连接，直接 Server 在下一个上下文也会重新连接。读取工具列表（`tools/list`）可以重试一次。已经发出的工具调用不会重发，唯一的例外是对方明确表示没有执行：`401` 之后换了新令牌，或会话已过期，这时重发一次。如果 Server 在调用中途要求用户输入，本版本不支持，调用会失败并说明原因。

### MCP provider 的前置修复

上述部分行为依赖一些修复，它们对直接 Server 同样有益，会先于本设计发布：每个 Server 只有一次进行中的连接并能从断连中恢复、审批上下文携带目标工具的权限、所有结果都对 Vault 值脱敏、支持只会 MCP 2026-07-28 的 Server。它们是前提，本文不作规定。

### 兼容性

- **已有的 Agent。** 没有 `exposure` 的条目，工具名称、连接时机和在 `tools` 中的位置都不变。没有任何迁移。
- **旧版本。** 旧版本忽略新字段，把按需条目当作直接条目。它们也忽略 `enabledTools` 和 `disabledTools`，因此关掉的工具会重新提供给模型。
- **插件。** 重新安装插件的 Server 时，保留已安装条目的 `exposure` 和 `enabledTools`；原有 `permission` 更严格时也予以保留。已安装条目和插件各自禁用的工具全部保持禁用。插件没有自带 `description` 时，沿用已安装条目的描述。
- **AMSP。** `mcp_search` 和 `mcp_call` 是普通的工具调用。没有新的记录类型，`mcp_connect_begin` 和 `mcp_connect_end` 仍然只描述直接 Server。
- **OAuth。** 凭据由宿主在连接时附加（[PRFC-0048](https://github.com/Prism-Shadow/penguin-harness/pull/2049)），这两个工具都不会携带凭据。

### 测试必须证明什么

- 有一个永不应答的按需 Server 时，第一个请求不受延迟，也没有尝试连接。
- 按需 Server 连接、重连、改变工具列表的前后，`tools` 逐字节相同。
- 没有 `exposure` 的配置产生与以前相同的 `tools`，文件不被改写。
- 只读模式放行搜索和只读工具，对写入工具和未知工具则询问用户。子 Agent 的 Server 与父 Agent 的同名时，按子 Agent 自己的条目判断。
- Server 在调用途中被杀掉时，只收到过一次该调用；下一次调用会重新连接。
- 被禁用的工具既搜不到也调不了。只要校验器能读懂 Schema，不符合它的参数绝不到达 Server。图片结果以图片形式返回。

## Invariants
[invariants]: #invariants

### 按需 Server 不改动请求前缀

> Session 在一个打开的上下文中运行期间，任何按需 Server 的连接、重连或工具变化，都不改变[发给模型的工具](#mcp_search-中的-server-列表)。

只有供应商的提示词缓存有效，才谈得上节省。`tools` 只要变一个字节，整段对话就都用不上缓存。

### 打开上下文绝不等待按需 Server

> 打开上下文时，不连接、不列举、也不等待任何[按需 Server](#选择-server-的暴露方式)。

否则，即使 Schema 藏了起来，每个装上的 Server 仍会耗费时间和内存。

### 调用按目标判断

> [过滤、hook 和审批](#一次调用)针对 `mcp_call` 指明的 Server 和工具，依据发起调用的 Session 的配置，与直接调用该工具完全一样。

如果按网关自己的名称判断，一次批准就等于放行所有 Server 的所有工具。

### 结果不明的调用绝不重复

> 结果不明的工具调用按失败上报，宿主[绝不再次发送](#连接中断)。

连接断开之前，Server 可能已经执行。重发可能会把同一个 issue 建两次，或把同一条消息发两次。

### 省略 exposure 即 direct

> 没有 [`exposure`](#配置) 的条目在任何版本、任何文件里都是直接的；只有写在条目里的值才能使它变为按需。

升级不能拿走 Agent 的工具，条目的含义也必须单看条目就能读懂。

## Drawbacks
[drawbacks]: #drawbacks

- **多一步。** 模型第一次调用前必须先搜索。对大多数轮次都会用到的小型 Server，`direct` 更省。
- **供应商对参数的约束变弱。** 供应商只把 `arguments` 看作任意对象，无法强制执行工具的 Schema。校验改由宿主完成，出错要多花一轮；Schema 无法编译时，错误的参数会到达 Server。
- **弱模型上的效果未经证实。** 公开的收益数据针对供应商内建的搜索。小模型使用网关的效果需要实测。
- **结果未经过滤就到达模型。** 与 shell 管道或脚本不同，模型无法在看到结果之前先做精简。输出上限和存盘的全文能缓解这一点。
- **一次搜索或尚未答复的审批就可能启动 Server。** 只读模式下 `mcp_search` 不需要审批，但首次搜索 `stdio` Server 会启动它的进程；「每次询问」模式（`always-ask`）对每个工具都会询问，包括它。`mcp_call` 为了得知目标的权限会启动 Server，即使人随后拒绝。今天的直接 Server 同样不经询问就启动。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

固定的一对工具适用于所有模型供应商，前缀保持稳定，而且每次 MCP 调用都成为 harness 本来就会审批、显示、取消和记录的工具调用。

| 备选方案 | 不采用的原因 |
| --- | --- |
| **给模型用的 CLI**（在 shell 中执行 `penguin mcp call …`），即本 RFC 的上一版 | `exec_command` 是写入工具，所以在只读模式下每次搜索都要询问用户，在无人值守的 Session 中则会被拒绝。shell 持有服务器的 API token，而这个 token 可以替用户批准它本应受限的调用。沙箱断网时 CLI 连不上宿主。图片会丢失。它的长处是可以用 `jq` 过滤结果；以后仍可为此补充一个 CLI |
| **供应商原生的延迟加载**（`defer_loading` 加工具搜索） | Anthropic 和 OpenAI 只在部分模型上提供，我们的模型层（`@prismshadow/mmsp` 0.6.1）也不支持。用户的其他模型反正需要另一套机制 |
| **Codex 的 `tool_search`**，搜到之后再声明工具 | 它依赖同样的原生支持；模型不支持时，Codex 直接发送全部工具。在别处模拟的话，每次搜索都会改动 `tools` 并丢掉缓存 |
| **pi 的 `codemode`**，由脚本调用工具 | 擅长过滤和组合结果，但需要脚本沙箱。我们的脚本沙箱还只是提案（[PRFC-0044](https://github.com/Prism-Shadow/penguin-harness/pull/2152)），默认关闭，首版也不包含 MCP 工具。以后若纳入，将使用同一份目录和同一条审批路径 |
| **省略 `exposure` 表示按需** | 升级会悄悄拿走提示词、Skill 和 hook 中点名使用的工具 |
| **什么都不做** | 「Motivation」中的代价依旧，并随着装上的 Server 增多而增长 |

## Prior art
[prior-art]: #prior-art

截至 2026 年 12 月：

- **[pi](https://github.com/earendil-works/pi)** 曾拒绝支持 MCP，2026-09-29 起将其纳入核心（[公告](https://earendil.com/posts/you-said-no-mcp/)）。每个 Server 或工具可设为 `codemode`（默认）、`deferred`、`direct` 或 `hidden`。它的 shell 命令用来管理 Server，模型并不通过这些命令调用工具。我们从 pi 借鉴了按 Server 设置暴露方式、均匀缩短描述，以及把参数名纳入排序。
- **[Codex](https://github.com/openai/codex)** 只要模型支持 `tool_search` 就延迟加载 MCP 工具，不设阈值；不支持时直接发送。它的搜索返回完整 Schema，因此可以紧接着调用。我们采用同样的做法，并借鉴了它在调用时再次检查的工具过滤。
- **[Claude Code](https://code.claude.com/docs/en/mcp)** 默认通过 Anthropic 的工具搜索延迟加载 MCP 工具，开始时显示工具名称和 Server 的 instructions。它另有可选的阈值模式和 `alwaysLoad` 例外。
- **[MCP 客户端最佳实践](https://modelcontextprotocol.io/docs/2026-07-28/develop/clients/client-best-practices)** 把「单一、稳定的调用工具」列为保住提示词缓存的办法之一。它还建议按大小设置阈值；我们显示实测大小，由运维者自己选择。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **新 Server 默认用哪种方式。** 在实测之前，新条目是 `direct`；对话框提供选择，并显示该 Server 的 Schema 实测有多大。我们会用一个弱模型，在一个查询任务和一个较长的任务上比较两种方式，再决定产品是否为新条目写入 `on-demand`。无论结果如何，省略该字段的含义不变。
2. **远程 Server 的网络策略。** Session 的[沙箱](./PRFC-0009-sandbox.zh.md#约束什么)约束 `stdio` Server，但 `http` 和 `sse` 连接由宿主建立，不受网络档位限制。直接 Server 也是如此，需要另行决定。

## Future possibilities
[future-possibilities]: #future-possibilities

- 用同样的两步方式提供 MCP resources；把 MCP prompts 做成输入框中的命令。
- 停止空闲的 `stdio` Server，下一次调用时再启动。
- 模型层支持原生延迟加载之后，在同一个 `exposure` 设置背后使用它。

---

## Changes

### v1.0.0

- 初始版本：每个 Server 的 `exposure`（省略即 `direct`）、工具 `mcp_search` 与 `mcp_call`、在每个上下文内固定的 Server 列表、宿主侧的工具目录、工具过滤，以及五条不变量。
