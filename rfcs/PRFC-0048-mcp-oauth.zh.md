# PRFC-0048 MCP OAuth 登录

[English](PRFC-0048-mcp-oauth.md)

- Feature Name: `mcp-oauth`
- Start Date: 2026-12-04
- Category: Harness / Agent
- Related: [PRFC-0015](./PRFC-0015-agent-state.zh.md)「Agent State」、[PRFC-0018](./PRFC-0018-amsp.zh.md)「AMSP 与 Agent API」、[PRFC-0026](https://github.com/Prism-Shadow/penguin-harness/pull/1875)「Authorization」（提案中）、[PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034)「按需 MCP 发现与执行」（提案中）

## Summary

Project 所有者可以在 Web App 中，让 Agent 登录需要 OAuth 的远程 MCP Server。流程由 PenguinHarness 服务器执行，令牌存在服务器自己的数据库里，由它附加到请求上；Agent 永远拿不到令牌。凭据只对签发时的那个 Server 地址有效。凭据失效时，只有这一个 Server 要求重新登录，Session 继续运行。

## Motivation

许多托管的 MCP Server 只接受 OAuth，而今天的条目只能携带静态请求头或环境变量。唯一的办法是在别处取得令牌，粘贴进 Vault，过期一次就重来一次。

Vault 也不适合存放这类令牌。它的值会作为环境变量交给 Agent 执行的命令。对所有者自己选择粘贴的密钥来说，这可以接受；对刷新令牌则不行，因为它是长期授权，而且会随着使用不断更换。

## Guide-level explanation

所有者用 URL 添加一个 Server。保存时先存下条目，无论 Server 如何回答；然后检查连接。Server 回答 `401` 时，同一个对话框转到登录；中途离开的话，它的行上有**登录**。登录前先写明将在哪个主机上请所有者授权，再在浏览器中打开那个页面。之后该行显示**已登录**，从这里可以看到用的是谁的登录，也可以退出。不需要登录的 Server 什么都不显示。

有时浏览器回不来：局域网中的纯 HTTP 地址、远程机器。这时所有者把浏览器最后停留的地址粘贴到对话框里。PenguinHarness 服务器自己没有浏览器时也是如此，所以 CLI 不提供登录。

如果某个工具需要的权限超出已授予的范围，只有那次调用失败，所有者会看到**授予更多权限**。

所有使用这个 Agent 的人，都以所有者登录时的身份行事，与今天的 Vault 相同。成员能看到用的是谁的登录，但不能更改。

## Reference-level explanation

### 哪些 Server 可以登录

凡是没有自带 `Authorization` 请求头的 `http` 或 `sse` 条目都可以；自带的条目用那个请求头连接。是否需要登录由 Server 的 `401` 决定，因为粘贴 URL 的人并不知道。条目的 `oauth` 配置块可有可无，只用来覆盖：client id 与 secret、scope，以及 issuer。

### 凭据存在哪里

凭据存在 PenguinHarness 服务器的数据库里，文件只有服务器的账户可读。每份凭据绑定 Project、Agent、条目名称、条目的 URL 和 issuer。条目改用别的 URL、写明别的 issuer 或被移除，或者 Agent、Project 被删除时，凭据随之删除；此后把条目改回来也不会恢复。手工改动配置文件时，要到下次保存 Server 或列出登录状态时才会发现。

### 流程

协议是 [MCP 授权规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)，使用官方 SDK 的函数执行。外围流程由我们自己实现，因为无人值守的 Session 绝不能发起登录：

1. **开始。** 待完成的登录含有 PKCE verifier 和随机的 `state`，有效期十分钟，只接受一次答复。同一 Server 的新登录会取代它。
2. **返回。** 浏览器到达唯一的固定地址，那里只寄存答复。它不要求登录 PenguinHarness，因为浏览器在那里可能没有登录状态；所以它本身不能产生任何作用。页面写明 Project、Agent 和 Server，供只收到链接的人辨认。
3. **完成。** 发起登录的所有者询问结果时，或粘贴的地址与预期地址及其 `state` 相符时，才换取令牌。

安装实例在每次登录时向授权服务器注册自己。不接受注册的授权服务器，需要在条目中写明 client id。

### 信任之前的检查

授权服务器由 MCP Server 自己指明，两者给出的地址都会由本机去访问。

| 对象 | 规则 |
| --- | --- |
| 答复中的 `iss`（[RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)） | 必须是记录下来的 issuer；声明支持却没有给出时拒绝。在此之前不读取答复的其他内容 |
| PKCE | 元数据没有列出 `S256` 就拒绝 |
| `resource`（[RFC 8707](https://www.rfc-editor.org/rfc/rfc8707)） | 元数据必须针对条目的 URL。没有元数据时发送条目的 URL，在第一个 Vault 引用之前截断 |
| Server 自己的 URL | `https`，或字面写出的回环、内网地址上的 `http`：在别处，令牌可能在途中被读取 |
| 其他所有 URL | `https`，并且不在内网，条目自己写明的主机（它的 URL 和 issuer）除外。条目写的是字面的本地地址时，登录服务可以在它旁边。登录页和令牌只有在两者都在本机时才能用 `http`，自己充当登录服务的内网 Server 也不例外。不重定向到其他源 |
| 条目中的 client secret | 只发往条目写明的 issuer。没有写明时登录不会开始，因为 MCP Server 可以指明一个专门收集密钥的 issuer |
| 条目的请求头 | 只发往 MCP Server |

### 权限范围

条目写明的 scope 优先，因为那是人写的；其次是 Server 质询中的，再次是其元数据列出的。被拒绝的调用所要求的 scope 有数量和长度上限。**授予更多权限**会同时请求已授予的和那次调用缺少的，因此不会丢失任何权限。

### 使用与刷新令牌

Session 在每次请求之前向宿主索取令牌，并报告被拒绝的情况；随后用新令牌把请求再发一次。对宿主而言：

- 无论多少个 Session 索取，一份凭据同一时间只刷新一次。许多服务器只接受刷新令牌一次，再次见到就终止整个授权。出于同样的原因，刷新不会取消。
- 刷新被明确拒绝（`invalid_grant`、`invalid_client`、`unauthorized_client`），新令牌立刻被拒绝，或没有可用来刷新的令牌时，登录结束。其他失败都是暂时的，凭据保留。
- Session 持有的只对应一次登录。退出或重新登录之后，它拿不到令牌，Server 会重新连接：按需 Server（[PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034)）在下一次搜索或调用时，直接 Server 在下一次调用或下一个上下文。前一个账户的工具不会显示给后一个账户。

退出登录会立即删除凭据，然后请授权服务器撤销它；移除条目或 Agent 时也是如此。已经结束的登录也可以退出。被新登录取代的令牌只会删除。

另一台机器上的 Session 使用那台机器的服务器及其凭据，凭据不会复制。导入的 Agent 没有凭据。等待登录的 Server 报告既有的 `mcp_sign_in_required`。

## Invariants

### Agent 永远拿不到凭据

> PenguinHarness 提供给 Agent 的任何接口，无论是提示词、工具结果、环境变量、文件工具、导出还是 API，都不携带[凭据存储](#凭据存在哪里)中的令牌。

Agent 会受它读到的文本左右。从未得到的东西，它就无法泄露。

### 凭据只对签发它的 Server 使用

> 只有当条目的 URL 仍是[登录时记录的](#凭据存在哪里)那一个，并且条目写明 issuer 时也与记录相同，才会发送已存储的凭据。

成员、插件和 Agent 自己都能修改条目。没有这种绑定，改一个 URL 就足以收走令牌。

### 登录是人的行为

> [开始和完成登录](#流程)要求 Project 所有者本人，绝不接受 Agent、Session、插件或本地 API token。

登录决定 Agent 以谁的身份行事。这个选择不能落到 Agent 手里。结束登录不受同样的保护：能修改条目的人改掉 URL，登录就结束了。

### 失去凭据只影响一个 Server

> 凭据失效时，只有它的 Server 不可用；Session、它的其他工具和其他 Server 照常运行，[任何环节都不会在运行中途要求登录](#使用与刷新令牌)。

Session 会按计划运行，也会为别人运行，当时没有人在场作答。

## Drawbacks

- **shell 能拿到令牌。** 能读取数据根目录的命令就能读取数据库，而[沙箱](./PRFC-0009-sandbox.zh.md#默认预设)的出厂预设限制写入，不限制读取。命令还能用本地 API token 换取视同真人登录的会话。屏蔽数据根目录并切断到服务器的网络，才能同时堵住两者。
- **名称在连接之前判断，而不是在连接上判断。** 如果名称的解析结果在这之间改变，通向的那台服务器没有对应的证书，TLS 会终止连接。经出站代理访问时，只能判断在本机也能解析的名称。
- **每个 Agent 只有一个身份。** 涉及邮件或文档时，成员可能想不到自己是以所有者的身份行事。
- **授权链接可以转发。** 批准的人会把自己的身份借给发送链接的所有者的 Agent。页面写明了批准的是什么，但没有技术手段能阻止。

## Rationale and alternatives

| 备选方案 | 不采用的原因 |
| --- | --- |
| **令牌放进 Vault** | 它的值会交给 Agent 的命令，而且每次刷新都要改写所有者编辑的文件 |
| **在 Session 里使用 SDK 的完整流程** | 刷新因暂时的原因失败时，它会发起新的授权。无人值守的运行中，没有人能完成它 |
| **在随机回环端口上监听**，像 CLI Agent 那样 | PenguinHarness 本来就运行着浏览器可达的服务器。浏览器到不了的情况下，再开一个端口也没有用 |
| **操作系统的钥匙串** | 无界面的服务器没有钥匙串，而且凭据属于 Project，不属于运行服务器的用户 |
| **一开始就按用户存凭据** | 首先要回答：计划任务或其他成员使用谁的身份 |

## Prior art

[pi](https://github.com/earendil-works/pi) 和 [Claude Code](https://code.claude.com/docs/en/mcp) 同样无需任何配置就尝试登录，并接受粘贴的地址。[Codex](https://github.com/openai/codex) 同样在刷新前重新读取已存储的令牌，并且不让取消的调用方中断刷新。只寄存答复的回调，沿用了 PenguinHarness 自己的模型供应商登录。

## Unresolved questions

1. **按用户区分身份。** 由计划任务、组织或其他成员启动 Agent 时，使用谁的凭据？这取决于 [PRFC-0026](https://github.com/Prism-Shadow/penguin-harness/pull/1875)。
2. **谁可以放宽已登录 Server 的权限。** 任何成员都能修改条目，而 `permission: r` 会让它的工具在只读模式下不经询问就运行，现在用的是所有者的身份。

---

## Changes

### v1.0.0

- 初始版本：任何回答 `401` 的 `http` 或 `sse` Server 都可以登录；凭据存在服务器的数据库中，绑定 Agent、条目、URL 和 issuer；只寄存答复的回调；答复与地址规则；同一时间只刷新一次；四条不变量。
