# PRFC-0048 MCP OAuth 登录

[English](PRFC-0048-mcp-oauth.md)

- Feature Name: `mcp-oauth`
- Start Date: 2026-12-04
- Category: Harness / Agent
- Related: [PRFC-0015](./PRFC-0015-agent-state.zh.md)「Agent State」、[PRFC-0018](./PRFC-0018-amsp.zh.md)「AMSP 与 Agent API」、[PRFC-0026](https://github.com/Prism-Shadow/penguin-harness/pull/1875)「Authorization」（提案中）、[PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034)「按需 MCP 发现与执行」（提案中）

## Summary
[summary]: #summary

Project 所有者可以在 Web App 或 CLI 中，让 Agent 登录需要 OAuth 的远程 MCP Server。流程由 PenguinHarness 服务器执行，令牌存在服务器自己的数据库里，由它附加到请求上；Agent 永远拿不到令牌。凭据只对签发时的那个 Server 地址有效。凭据失效时，只有这一个 Server 要求重新登录，Session 继续运行。

## Motivation
[motivation]: #motivation

许多托管的 MCP Server 只接受 OAuth，而今天的条目只能携带静态请求头或环境变量。声明了 `oauth` 的条目会以 `mcp_sign_in_required` 被跳过，提示说尚不支持登录；粘贴一个 URL 而没有这个配置块，则只得到普通的连接错误。唯一的办法是在别处取得令牌，粘贴进 Vault，过期一次就重来一次。

Vault 也不适合存放这类令牌。它的值会作为环境变量交给 Agent 执行的命令。对所有者自己选择粘贴的密钥来说，这可以接受；对刷新令牌则不行，因为它是长期授权，而且会随着使用不断更换。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 登录

所有者用 URL 添加一个 Server。Server 回答 `401`，Agent 的 MCP 设置里就出现**登录**。对话框先写明将在哪个主机上请所有者授权，再在浏览器中打开那个页面。授权之后，浏览器回到 PenguinHarness，Server 显示**已登录**。按需 Server（[PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034)）从下一次调用起可用，直接 Server 从下一个模型上下文起可用。

有时浏览器回不来：局域网中的纯 HTTP 地址、远程机器、CLI。这时所有者复制浏览器最后停留页面的完整地址，粘贴到对话框或终端里。

也可以使用 `penguin agent mcp ls`、`login` 和 `logout`，前提是所有者已用 `penguin auth login` 登录。

### Server 状态的含义

| 状态 | 含义 | 怎么做 |
| --- | --- | --- |
| 已登录 | 有凭据，并且就目前所知有效。不会为了确认而询问 Server | 无需操作 |
| 登录 | Server 要求登录，或条目声明需要登录，而没有适用于这个地址的凭据 | 登录 |
| 重新登录 | 授权已撤销或过期，或者登录服务不再接受这个客户端 | 登录 |
| 无法检查 | Server 或它的登录服务没有应答 | 等待或重试；凭据保留 |
| 不需要 | Server 不登录也能应答，或条目自带 `Authorization` 请求头 | 无需操作 |
| 尚未检查 | 还没有询问过 Server，或条目引用的 Vault 键缺失 | 无需操作，或补上该键 |

如果某个工具需要的权限超出已授予的范围，只有那次调用失败。Server 保持连接，所有者会看到**授予更多权限**。

所有使用这个 Agent 的人，都以所有者登录时的身份行事，与今天的 Vault 相同。成员能看到状态以及用的是谁的登录，但不能更改。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 哪些 Server 可以登录

凡是没有自带 `Authorization` 请求头的 `http` 或 `sse` 条目都可以。是否需要登录由 Server 的 `401` 决定，不由配置决定。自带请求头的条目与今天一样，用那个请求头连接。`sse` Server 共用同一套凭据，除此之外不再投入，因为 MCP 已弃用这种传输方式。

`oauth` 配置块可有可无，只用来覆盖：client id 与 secret、scope，以及 issuer，后者用于元数据缺失或有误的 Server。

### 凭据存在哪里

凭据是 PenguinHarness 服务器数据库中的行，与模型供应商的刷新信息放在一起。每份凭据绑定 Project、Agent、条目名称、条目的规范 URL 和 issuer。其中任何一项改变，凭据就不再适用，Server 要求登录；令牌不会发往新地址。在 Agent 配置中修改地址或移除条目，还会彻底结束登录：凭据被删除，把地址改回来也不会恢复。删除 Agent 或 Project 时，其凭据一并删除。

没有任何路由返回令牌，令牌也不出现在提示词、命令的环境变量、Trace、导出或日志中。MCP Server 返回的一切内容都会对访问令牌、刷新令牌和 client secret 脱敏。被刷新或登出替换掉的旧值也包括在内：每个 Server 保留最近 16 个，只存在内存里，重启后不再记得。文件工具拒绝读取这个数据库。

### 流程

协议遵循 [MCP 授权规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) 2026-07-28 版，发现、注册、PKCE、换取和刷新都使用官方 SDK 的函数。外围流程由我们自己实现：

1. **开始。** 宿主发现受保护资源及其授权服务器，创建一个待完成的登录，内含 PKCE verifier 和随机的 `state`。它的有效期是十分钟，只能使用一次。
2. **返回。** 浏览器到达唯一的固定路径 `/api/mcp-oauth/callback`，按 `state` 找到待完成的登录。回调只寄存授权码。它不要求登录 PenguinHarness，因为浏览器在那个地址上可能没有登录状态。
3. **完成。** 发起登录的所有者，其页面或 CLI 会轮询，由轮询触发换取令牌。回调页面写明 Project、Agent 和 Server，收到别人转来的授权链接的人能看出它的用途。
4. **粘贴。** 粘贴的地址必须与预期的源、路径和 `state` 相符，之后走同样的流程。

开始、粘贴、轮询和登出，都要求是 Project 所有者，并且是真人登录。Agent 的命令所持有的 API token 会被拒绝。

### 信任之前的检查

| 对象 | 规则 |
| --- | --- |
| 响应中的 `iss`（[RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)） | 声明支持却没有给出：拒绝。给出时：必须与记录的 issuer 完全一致。不一致时，不显示响应中的错误文本 |
| PKCE | 元数据没有列出 `S256` 就拒绝。没有这份列表视为不支持 |
| `resource`（[RFC 8707](https://www.rfc-editor.org/rfc/rfc8707)） | 元数据可以写条目的 URL，也可以写同源的上级路径。原样发送该字符串。没有元数据时发送条目的 URL；其中含有 Vault 引用时，只发送第一个引用之前、到最后一个 `/` 为止的部分，Vault 的值因此不会外传 |
| 条目自己的 URL | `https`，或回环、私有地址上的 `http`。条目使用公网 `http` 地址时拒绝登录，因为令牌会以明文传输。`http` 域名在每次请求前重新解析，一旦指向公网地址就不再交出令牌 |
| 每个 OAuth URL | 必须是 `https`。只有条目自己的 URL 是回环或私有地址时，才允许这类地址，并按实际连接到的地址检查；`http` 只允许用于这类地址，而且条目必须直接写出本地地址。条目使用域名时，以登录期间其 Server 实际应答的地址为准；单独的一次 DNS 查询不能说明什么。指向本机的域名只能访问它自己，不能借此进入私有网络。刷新因此被拒绝时，会再联系一次该 Server：如果它现在从私有地址应答，这个结论只用于这一次刷新，不会保存。经过出站代理时，域名由代理解析，因此只能判断直接写出的 IP 地址。不跟随跨源重定向；限制时间和大小 |
| 授权页面 | 只打开 `https` 地址，或回环上的 `http` 地址 |
| 条目的请求头 | 只发往 MCP Server 自己的源，绝不发往发现或 OAuth 的 URL |

### 客户端身份

按以下顺序：

1. 条目中配置的 client id。没有写 `oauth.issuer` 时，它发往 MCP Server 指明的 issuer。如果还配置了 client secret，条目必须写明 `oauth.issuer`，密钥只发往这个 issuer。授权服务器由 MCP Server 自己指明，它可能指向一个专门收集密钥的服务器。没有写 issuer 时不开始登录，提示中给出发现的 issuer 和需要添加的那一行。
2. 安装实例自己提供的 [Client ID Metadata Document](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-client-id-metadata-document-00)，前提是它有公开的 `https` 源，并且授权服务器支持这种文档和 `iss`。
3. 动态客户端注册（[RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)）。用它完成一次登录之后，注册结果才按 issuer 和重定向地址保存。用它发起的登录始终没有得到答复，或者登出后没有凭据再使用它时，就会丢弃。授权服务器如果已经忘记这个客户端，只会把错误显示给人看，否则失效的注册会一直被使用下去。MCP 2026-07-28 已弃用这种方式，但许多 Server 只提供它。
4. 都不行时，请所有者提供 client id。

不支持 `iss` 的授权服务器可能与另一个混淆：恶意 Server 可以让诚实 Server 的授权码送到自己手里。因此这类服务器会为该条目单独注册，并在注册允许时，使用附加了条目哈希的回调路径。

### Scope

条目自己写了 scope 就以它为准，因为那是人写下的。否则请求 Server 质询中给出的 scope，再否则请求其元数据列出的 scope。授权服务器声明支持 `offline_access`，并且至少已知一个其他 scope 时，加上 `offline_access`；一个都不知道时，请求不带 scope。**授予更多权限**会再加上目前已授予的 scope 和失败调用所需的 scope，所以已授予的权限不会丢失。

### 使用和刷新令牌

Session 在每个请求之前向宿主索取当前令牌，遇到 `401` 就上报。它不缓存令牌，也绝不发起登录。宿主的做法是：

- 在过期前 30 秒或收到 `401` 之后刷新；随后该请求重试一次；
- 每份凭据同一时间只有一次刷新，刷新前先重新读取已存的凭据，别人刚刚更新过的令牌就直接使用；
- 新令牌先保存、后使用，而且只有存储中的版本仍是刷新开始时的版本才写入。发送请求之前先确认数据库可以写入。如果答复途中数据库出错，新令牌先从内存使用，数据库恢复后立即保存；
- 绝不因为调用方离开而取消已发出的刷新，因为旧的刷新令牌可能已经用掉；只有请求自身的时限能结束它；
- 在四种情况下结束登录并丢弃令牌：刷新得到 `invalid_grant`；没有刷新令牌的令牌已过期；Server 对没有刷新令牌的令牌回答 `401`；Server 对 60 秒内刚更新过的令牌回答 `401`。之后所有者需要重新登录；
- 客户端被拒绝时保留令牌。遇到 `invalid_client` 或 `unauthorized_client` 时，用条目当前的 client id 和密钥再试一次。仍被拒绝时，该 Server 显示**重新登录**，但令牌保留，之后的请求会再次尝试，每分钟最多一次。新的登录会替换凭据和注册。网络错误、超时和服务器错误都是暂时的，凭据保留。

按需使用的 Server 始终以当时登录的账户使用。登录之后，下一次搜索或调用在同一个模型上下文中就能用，交给模型的工具列表保持不变。登出或换另一个账户登录之后，原账户能看到的工具不再能搜到。一个连接只属于建立它时的账户：登录改变时正在进行的调用不会以另一个账户重发，而是失败，并说明它可能已经生效。

这些规则适用于整个进程，而不只是平台的某一个实例：热更新会把运行中的 Session 交给新一代平台（[PRFC-0015](./PRFC-0015-agent-state.zh.md#移交)），在一段时间内，两代可能使用同一份凭据。

### 登出

本地凭据立即删除，随后尝试在授权服务器上撤销；撤销失败对用户没有影响。该 Server 的[按需工具目录](https://github.com/Prism-Shadow/penguin-harness/pull/2034)一并丢弃。

### 远程机器

另一台机器上的 Session，使用那台机器自己的服务器和数据库。凭据存在那里，登录走粘贴方式，令牌不在机器之间复制。

### 兼容性

- 带 `Authorization` 请求头的条目和 Vault 的全部内容不变。Agent 一侧没有任何迁移。
- 今天因声明 `oauth` 而被跳过的条目可以登录了。已经带有这个配置块的插件无需改动。
- 导入的 Agent 没有凭据，显示**登录**。
- AMSP 不增加记录或错误码：需要登录的 Server 上报已有的 `mcp_sign_in_required`。
- [PRFC-0047](https://github.com/Prism-Shadow/penguin-harness/pull/2034) 列为前置的 MCP 连接修复，包括结果脱敏，这里同样需要；按需工具则不需要。

### 测试必须证明什么

全部针对本地的假授权服务器：

- 粘贴没有 `oauth` 配置块的 URL 会进入登录；静态请求头优先。
- `iss` 错误、声明支持却缺失、缺少 `S256`、`state` 已用过、过期或不属于本流程：一律拒绝，不发送授权码。
- 十个 Session、两代平台，都只产生一次刷新。暂时性失败保留凭据，`invalid_grant` 则不保留。`invalid_client` 保留令牌，并要求登录。
- URL 或 issuer 改变后，新地址上的 Server 收不到令牌。
- 成员、本地 API token 和 Session 在每条登录路由上都被拒绝。
- 元数据指向私有地址时，无论是直接写明、经由重定向，还是在没有出站代理时经由 DNS，都不会去获取。
- 条目使用公网 `http` 地址时，登录不会开始。
- `403 insufficient_scope` 只让一次调用失败，其余照常工作。
- 即使 MCP Server 把令牌原样返回，它也不出现在 Trace、导出、提示词、命令的环境变量、API 响应或日志中。

## Invariants
[invariants]: #invariants

### 凭据从不交给 Agent

> PenguinHarness 提供给 Agent 的任何接口，无论提示词、工具结果、环境变量、文件工具、导出还是 API，都不携带[凭据存储](#凭据存在哪里)中的令牌。

Agent 会受它读到的文本左右。从未交给它的东西，它就无法泄露。

### 凭据只用于签发它的 Server

> 只有条目的 URL 仍与[登录时记录的](#凭据存在哪里)一致，并且条目写明 issuer 时该 issuer 也一致，已存的凭据才会发送；换成别的 URL 或 issuer，Server 就重新要求登录。

成员、插件和 Agent 自己都能编辑条目。没有这层绑定，改一个 URL 就足以骗走令牌。条目没有写 `oauth.issuer` 时，以登录时 Server 指明的 issuer 为准，配置的 client id 也发往那里。client secret 绝不会这样发送。

### 登录是人的行为

> [发起和完成登录](#流程)必须由 Project 所有者本人进行，绝不能由 Agent、Session、插件或本地 API token 代劳。

登录决定 Agent 以谁的身份行事。这个选择不能落到 Agent 手里。结束登录没有这层保护。登出操作本身要求所有者，但凡是可以编辑 Agent 配置的人，只要修改 Server 的地址或移除条目，就会彻底结束登录，因为令牌不能发往另一个地址。shell 如何绕过这条规则，见 [Drawbacks](#drawbacks)。

### 失去凭据只影响一个 Server

> 凭据失效时，[只有对应的 Server](#server-状态的含义) 不可用；Session、它的其他工具和其他 Server 继续工作，运行途中也不会弹出登录要求。

Session 会按计划运行，也会替其他人运行，当时没有人在场应答。

## Drawbacks
[drawbacks]: #drawbacks

- **shell 可以取得令牌。** 能读取数据根目录的命令就能读取数据库，令牌也在其中。命令还持有本地 API token，可以用它换到一个视同真人的会话。沙箱默认关闭，出厂预设也不能去除这些途径：在 Linux 和 macOS 上，它们限制写入但不限制读取，数据根目录没有特殊待遇，网络是开放的（[PRFC-0009](./PRFC-0009-sandbox.zh.md#默认预设)）。要去除这些途径，两项都需要：用屏蔽路径覆盖数据根目录，并使用到不了服务器的网络档位。`none` 符合要求；`local` 仍能连到同一台机器上的服务器。屏蔽整个数据根目录时，其中的 Session scratchpad 也会一并隐藏。
- **经过出站代理时，不判断域名。** 域名由代理解析，因此 Server 的元数据可以写一个域名，让代理在私有网络中找到它。这时只能拒绝直接写出的私有地址。
- **每个 Agent 只有一个身份。** 对邮件或文档类 Server，成员未必料到自己是以所有者的身份行事。
- **授权链接可以转发。** 谁批准了链接，谁就把自己的身份借给了发出链接的所有者的 Agent。授权页面和回调页面会写明批准的内容，但没有技术手段阻止这种情况。
- **粘贴地址很笨拙。** 此时浏览器显示的是错误页面，所有者要复制它的地址。
- **部分预注册客户端有缺口。** 如果 client id 由所有者提供，而授权服务器不支持 `iss`，就既不能强制单独注册，也不能强制使用独立的回调路径，防止两个授权服务器混淆的保护因此缺失。
- **令牌没有静态加密。** 它们的可读范围与同一数据库中模型供应商的令牌完全相同。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

| 备选方案 | 不采用的原因 |
| --- | --- |
| **令牌放进 Vault** | Vault 的值会交给 Agent 的命令，而且每次刷新都要改写所有者编辑的文件 |
| **在 Session 中使用 SDK 完整的 `auth()` 流程** | 刷新因暂时原因失败时，它可能注册客户端或发起新的授权，而无人值守的运行中没有人能完成授权。我们使用它的单个函数 |
| **在随机回环端口上监听**，像 CLI Agent 那样 | PenguinHarness 本来就运行着浏览器能访问的服务器。访问不到时，再开一个端口也没有用 |
| **操作系统的钥匙串** | 无界面的服务器上没有钥匙串，而且凭据属于 Project，不属于运行服务器的用户 |
| **跨进程锁** | 一个数据根目录只归一个服务器所有，进程内的锁加上数据库中的版本检查就够了 |
| **必须写 `oauth` 配置块** | 粘贴 URL 的人不知道需要它，只看到连接失败 |
| **一开始就按用户存凭据** | 先要回答计划任务或其他成员使用谁的身份 |
| **什么都不做** | 只支持 OAuth 的 Server 仍然用不了，或者令牌最终被放进 Vault |

## Prior art
[prior-art]: #prior-art

截至 2026 年 12 月：

- **[pi](https://github.com/earendil-works/pi)**（MCP 自 2026-09-29 起进入核心）对任何没有自带请求头的 HTTP Server 都尝试登录，接受以上级路径作为 resource，有粘贴方式，并优先使用发布在自己网站上的客户端文档，其次才注册。它把令牌存在 JSON 文件里，并使用锁文件，因为多个 pi 进程共用该文件。我们借鉴前三点。
- **[Codex](https://github.com/openai/codex)** 刷新前重新读取已存的令牌，不让取消的调用方中断刷新，并为不支持 `iss` 的 Server 使用单独的回调路径。它还区分「尚未登录」与「状态未知」。这些我们全部借鉴。它把令牌存在钥匙串里，以文件作为后备，这适合单人使用的程序。
- **[Claude Code](https://code.claude.com/docs/en/mcp)** 有带粘贴选项的 `login` 与 `logout` 命令，并让配置的 scope 优先于发现的 scope。
- **PenguinHarness 自己的模型供应商登录**已经把 verifier 留在服务器上，把流程限制为十分钟、使用一次，并让回调只寄存授权码。本设计沿用这一做法。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **按用户区分身份。** 凭据是否应当可以属于某个用户？由计划任务、组织或其他成员启动 Agent 时，又该使用谁的凭据？这取决于 [PRFC-0026](https://github.com/Prism-Shadow/penguin-harness/pull/1875)。
2. **共享的客户端文档。** 由项目发布一份文档，可以让没有公开源的安装实例免去注册。项目必须长期托管它，这要由维护者决定。
3. **谁可以放宽已登录 Server 的权限。** 任何成员都能编辑条目，而 `permission: r` 会让它的工具在只读模式下不经询问就运行，现在用的还是所有者的身份。这是否应当只允许所有者来做？

## Future possibilities
[future-possibilities]: #future-possibilities

- client credentials 授权方式，用于没有人参与的机器间 Server。
- 通过组织的身份提供方登录。
- 调用因缺少登录而失败时，在对话中直接给出**登录**按钮。
- 静态加密，统一覆盖服务器存储的所有令牌。

---

## Changes

### v1.0.0

- 初始版本：任何回答 `401` 的 `http` 或 `sse` Server 都可以登录；凭据存在服务器数据库中，绑定 Project、Agent、条目、URL 和 issuer；只寄存授权码的固定回调，以及粘贴方式；关于响应、地址和 scope 的规则；每份凭据同一时间只有一次刷新；四条不变量。
