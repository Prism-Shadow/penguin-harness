# PRFC-0048 MCP OAuth 登录

[English](PRFC-0048-mcp-oauth.md)

- Feature Name: `mcp-oauth`
- Start Date: 2026-12-04
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.zh.md) "Agent Sandbox", [PRFC-0015](./PRFC-0015-agent-state.zh.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.zh.md) "AMSP 与 Agent API", [PRFC-0022](./PRFC-0022-rfc-invariant.zh.md) "RFC Invariant", [PRFC-0026](./PRFC-0026-authorization.zh.md) "Authorization", [PRFC-0047](./PRFC-0047-on-demand-mcp.zh.md) "按需 MCP 发现与执行"

## Summary
[summary]: #summary

本 RFC 让要求 OAuth 的远程 MCP 服务器可以在 PenguinHarness 中登录。登录遵循 [MCP 规范](https://modelcontextprotocol.io/specification)的授权流程：带 PKCE 的 OAuth 2.1 授权码模式，受保护资源与授权服务器从服务器本身发现，客户端身份按 Client ID Metadata Document、动态客户端注册、预注册客户端的顺序选取。浏览器的重定向落在 PenguinHarness 服务端的一个路由上；浏览器够不到这个路由时，改为粘贴重定向 URL。得到的令牌归属 Agent，存放在服务端持有、位于一切 Agent 可达路径之外的凭据存储中，绑定到服务器的规范资源 URL，只在宿主建立连接或发起调用时才附加到请求上。密钥脱敏扩展到所有 MCP 结果。自带 `Authorization` 头的条目行为不变。

## Motivation
[motivation]: #motivation

### 只支持 OAuth 的服务器如今会被跳过

Agent 的 MCP 服务器声明在其 `system_config.yaml` 的 `tools.mcpServers[]` 中。条目能携带的凭据只有静态的一种：请求头（`http` / `sse`）或环境变量（`stdio`），写成指向 Agent vault（`agent_state/.vault.toml`）的 `${KEY}` 引用，在服务器连接时替换。声明了 `oauth` 块却没有自带 `Authorization` 头的条目根本不会被连接：连接阶段以错误码 `mcp_sign_in_required` 报告它，消息说明当前版本不支持登录。Web App 在这类服务器上显示需要登录的标记，却没有可以点的操作。插件已经在发布 `oauth` 块（`scopes`、`client_id`、`client_secret`），它们通过了形状校验，之后无人使用。

托管 MCP 服务器中只接受 OAuth 的越来越多。对它们，今天唯一的办法是在别处手动拿到一个令牌，作为静态 bearer 头粘进 vault，过期一次就再粘一次。

### vault 不是放 OAuth 令牌的地方

vault 是 Agent 状态目录里的一个明文 TOML 文件。Project 成员读到的是掩码值，所有者负责写入；其中的值会作为环境变量进入 `exec_command` 子进程，并被替换进 MCP 传输配置。对于所有者自己选择粘贴的密钥，这可以接受。对于第三方代所有者签发的访问令牌与刷新令牌则不行：刷新令牌是长期授权，令牌每次刷新都会轮换，而且二者都不应被使用它的那个 Agent 读到。目前的脱敏只覆盖连接错误与抛出的调用错误中的 vault 值，因此一个在成功结果或 `isError` 结果中回显 bearer 令牌的服务器，会把令牌交给模型。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 在 Web App 中登录

Project 所有者打开某个 Agent 的 MCP 设置或某张插件卡片，看到一台标记为需要登录的服务器。这个标记现在带有“登录”操作。点击后，服务器的授权页面在新的浏览器标签页中打开。所有者在那里同意之后，授权服务器把浏览器重定向到 PenguinHarness 服务端的回调路由，服务端用授权码换取令牌，标签页关闭或显示登录已完成。服务器的标记变为已登录，下一次连接就使用这个令牌。

非所有者的成员能看到同样的状态（已登录、需要登录、已过期），但不能发起或结束登录，与今天 vault 的分工相同。桌面端在系统浏览器中打开授权页面；由于桌面端连接的是本机的 PenguinHarness 服务端，重定向落在同一个服务端路由上。

### 回调不可达时的登录

只有当执行同意操作的浏览器能以授权服务器接受的重定向 URL 访问到 PenguinHarness 服务端时，回调路由才可用。做不到时（服务端运行在经 SSH 访问的远程主机上、Web App 以纯 HTTP 在局域网地址上提供服务，或者登录从 CLI 发起），登录改用环回重定向 URL。浏览器落到一个什么也加载不出的环回地址上，所有者从地址栏复制这个 URL，粘贴到 Web App 对话框或 CLI 提示中。服务端用待完成的登录校验粘贴的 URL，并以同样的方式完成交换。

### 登出与过期

登出会删除已存储的凭据；如果授权服务器公布了撤销端点，还会请求它撤销令牌。令牌过期时，宿主自行刷新，无需任何人参与。刷新因授权已被撤销或过期而失败时，该服务器回到需要登录的状态：它上面的工具调用以需要登录的错误失败，其余工具与服务器照常工作，Session 继续进行。Session 中途不会弹出浏览器。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 哪些条目可以登录

登录适用于声明了 `oauth` 块、且没有自带 `Authorization` 头的 `http` 与 `sse` 条目。静态 `Authorization` 头优先：带有它的条目照旧用它连接，也不会被提供登录，所有现存基于请求头的条目由此保持原有行为。`stdio` 条目上的 `oauth` 块会被忽略并给出警告，因为 MCP 规范把 `stdio` 的凭据交给环境变量。

`oauth` 块沿用插件已在校验的形状，并赋予每个字段含义：

- `scopes`：服务器的质询或元数据没有给出 scope 时所请求的 scope。
- `client_id`：一个预注册客户端，用来代替自动选取的客户端身份。
- `client_secret`：该客户端的密钥，与条目的其他密钥一样写成 `${KEY}` vault 引用。

条目还可以指定一个授权服务器元数据 URL 来代替发现，用于受保护资源元数据缺失或有误的服务器。

### 登录流程

1. **发现。** 宿主不带令牌访问服务器，读取 `WWW-Authenticate` 质询，获取受保护资源元数据（[RFC 9728](https://www.rfc-editor.org/rfc/rfc9728)），再由此获取授权服务器元数据（[RFC 8414](https://www.rfc-editor.org/rfc/rfc8414) 或 OpenID Connect 发现）。配置了元数据 URL 时，它取代授权服务器这一步。元数据中给出的资源 URL 必须与条目的 URL 一致；服务器的**规范资源 URL** 由它确定。
2. **客户端身份**（见下文）。
3. **授权请求。** 宿主创建一个待完成的登录，其中保存 PKCE verifier（[RFC 7636](https://www.rfc-editor.org/rfc/rfc7636)，仅 S256）、`state` 值、重定向 URL、规范资源 URL、issuer、Agent、服务器条目，以及发起登录的用户。verifier 从不离开服务端。请求携带设为规范资源 URL 的 `resource` 参数（[RFC 8707](https://www.rfc-editor.org/rfc/rfc8707)）。待完成的登录只能使用一次，几分钟后过期。
4. **回调。** 无论经由服务端路由还是粘贴的 URL，重定向只在对应一个仍有效、`state` 匹配的待完成登录时才被接受；授权服务器在响应中带有 `iss` 参数时（[RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)），其 issuer 也必须匹配。授权码连同 verifier 与 `resource` 参数一起交换，令牌直接写入凭据存储。授权码与任何令牌都不会返回给浏览器、写进 URL 或记入日志。

流程中的每个 URL（服务器、元数据文档、授权端点与令牌端点）都必须是 HTTPS，环回地址除外。

### 客户端身份

设置了 `oauth.client_id` 的条目使用该预注册客户端，这是运营者的明确选择。否则宿主按以下顺序自动选取客户端身份：

1. **Client ID Metadata Document。** 授权服务器声明支持时，客户端 id 是 PenguinHarness 在其自有站点上发布的一份元数据文档的 HTTPS URL。由于一份文档服务所有安装，它只列出环回重定向 URL；仅在服务端回调本身位于环回地址或使用粘贴路径时采用。
2. **动态客户端注册**（[RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)）。授权服务器提供注册端点时，宿主以本安装自己的重定向 URL 注册一个客户端，并把注册结果保存在凭据存储中，向同一 issuer 的后续登录复用它。
3. **预注册客户端。** 两者都不可用时，登录停下，请所有者提供客户端 id（若为机密客户端，还需提供密钥）。

这一选取过程不对任何 MCP 服务器、授权服务器或厂商做特殊处理。

### 凭据存储

OAuth 凭据存放在 PenguinHarness 服务端持有的存储中，位于 home root 之内、一切 Project 与 Agent 目录之外。一条已存储凭据以 Project、Agent、服务器条目名与规范资源 URL 为键，记录 issuer、客户端身份、已授予的 scope、访问令牌及其过期时间，以及刷新令牌。

这个存储不是 vault，也从不经由 vault 访问：没有 `${KEY}` 引用会解析为已存储的令牌，`exec_command` 子进程从不收到令牌，文件工具与沙箱视图都够不到该存储，Agent 的导出、快照与导入也从不携带它。按照 [PRFC-0026](./PRFC-0026-authorization.zh.md)，对 home root 的读权限即管理员权限，这使该存储与服务端自己的 API 令牌处在边界的同一侧。

### 令牌的使用与刷新

宿主在 MCP provider 内部打开传输或发送请求时附加访问令牌；令牌从不经过 Agent 的配置、模型上下文、工具参数，或 [PRFC-0047](./PRFC-0047-on-demand-mcp.zh.md) 桥接层的载荷。令牌只发送给签发它时对应的规范资源 URL。

刷新在临近过期时进行，或在资源返回 `401` 时进行。同一凭据的刷新在共享该 home root 的所有 PenguinHarness 进程之间串行执行，因此两个使用同一凭据的 Session 不会把同一个轮换中的刷新令牌用两次；等待锁的进程读取刷新后的令牌，而不是再刷新一次。刷新以 `invalid_grant` 失败，或刷新成功后资源仍持续返回 `401`，该凭据就被标记为已过期。带 `insufficient_scope` 的 `403` 把它标记为需要以更宽的 scope 重新登录。两种情况下服务器都变为需要登录；不结束任何 Session，也不影响其他服务器。

### 凭据与资源的绑定

已存储的凭据只有在条目的规范资源 URL 与 issuer 正是登录时记录的那两个时，才适用于该条目。如果 Agent 配置、Agent 对自身状态的编辑或一次插件更新改变了条目的 URL 或元数据覆盖，已存储凭据便不再匹配，服务器变为需要登录，凭据也绝不会发往新地址。加上现有的“URL 的 authority 中拒绝 `${KEY}` 引用”的规则，任何配置都无法把已存储令牌引向它选定的主机；只有人类重新登录，才能把凭据绑定到新的资源。

### 归属与登录权限

在本版本中，凭据归属 Agent。其语义与今天的 vault 相同：每个 Agent 与服务器对应一个身份，该 Agent 的所有 Session 都使用它，无论由谁触发，包括可使用该 Agent 的 Project 成员、定时任务与组织运行。谁可以登录、登出或替换凭据，就是今天谁可以写 vault，即 Project 所有者。发起或完成登录需要人类主体：Agent 的角色令牌、子进程令牌或 Session 都不能经由任何路由发起登录、应答回调或读取已存储凭据。

删除 Agent 或 Project 会删除其已存储凭据。

### 脱敏

宿主在每一个 MCP 输出离开 provider 之前对密钥做脱敏：成功结果、`isError` 结果、抛出的错误、连接错误与资源内容，以及 [PRFC-0047](./PRFC-0047-on-demand-mcp.zh.md) 由它们派生出的每一种投影。被脱敏的集合是该服务器已解析的 vault 值，加上它的 OAuth 访问令牌、刷新令牌与客户端密钥，涵盖原始、百分号编码与 JSON 转义三种形式，沿用现有的最短长度规则。

### 协议表面

不新增任何 AMSP 记录、字段或枚举值。需要登录的服务器，对 direct 服务器继续在 `mcp_connect_end` 结果中报告 `mcp_sign_in_required`，对 on-demand 服务器继续在 [PRFC-0047](./PRFC-0047-on-demand-mcp.zh.md) 桥接层上报告 `sign_in_required` 状态；只有消息从“不支持”改为提示去登录。已过期的凭据以同样方式报告。登录、登出与状态查询是 HTTP 表面上的管理操作，不是 Session 记录。任何记录中都不出现令牌、授权码、verifier 或客户端密钥。

### 与现有条目的兼容

磁盘上的任何内容都不迁移。带静态 `Authorization` 头的条目照旧连接。声明了 `oauth` 而没有这种请求头的条目今天被跳过，此后变为可登录，在所有者登录之前保持需要登录。插件的 `oauth` 块按上文给出的含义读取。vault 内容不变。

## Invariants
[invariants]: #invariants

### Agent 从不持有自己的 OAuth 凭据

> 无论 Agent 以何种方式访问 MCP 服务器，宿主都在连接或调用时从[凭据存储](#凭据存储)附加令牌，Agent 可见的任何模型上下文、工具输出、vault、文件、沙箱视图、导出或协议记录中都从不包含已存储的令牌。

把令牌移出 vault 的意义在于：被提示注入或正在自我修改的 Agent 读不到它据以行事的授权。只要有任何面向 Agent 的路径暴露令牌，这个存储就只是多绕一步的第二个 vault，而泄露的刷新令牌是一份长期授权，不再是所有者自己选择粘贴的一个密钥。

### 凭据只与签发时的资源对话

> 无论配置之后怎么写，已存储凭据只发送给[登录时记录](#凭据与资源的绑定)的规范资源 URL 与 issuer，二者任一改变都使服务器变为需要登录，而不是把凭据转发出去。

Agent 配置可以被插件写入，在自我修改时也可以被 Agent 自己写入。把凭据绑定到其受众，意味着这些写入者都无法靠修改一个 URL 带走令牌；只有一次新的、由人完成的登录，才会为新资源创建凭据。

### 登录是人的行为

> 无论从哪个表面发起，登录、登出或替换凭据都由持有[写入 Agent 密钥权限](#归属与登录权限)的人类主体完成，绝不由 Agent、Session、插件或子进程凭据完成。

一次登录决定 Agent 以哪个外部身份行事。允许 Agent 或插件发起或完成登录，就等于让它选择自己的权限；而今天所有者正是凭借 vault 唯一写入者的身份保有这项决定。

### 失去凭据只退化为需要登录

> 当凭据过期、被撤销或缺少 scope 时，[令牌刷新](#令牌的使用与刷新)只让这一台服务器回到需要登录，不结束 Session、不干扰其他服务器，也不在 Session 中途弹出交互提示。

Session 会无人值守地运行，按计划运行，也替其他成员运行。一台服务器上的令牌生命周期事件是平常事，它看起来应当与任何一台不可用的服务器一样，而不是 Session 的失败。

## Drawbacks
[drawbacks]: #drawbacks

- **每个 Agent 一个身份。** 使用该 Agent 的每个成员都以所有者登录的身份行事，与今天的 vault 一样。对于操作个人数据的服务器（邮件、文档），这往往不是成员所期望的。
- **不受限的 shell 仍然是管理员。** 沙箱关闭且 shell 能读取 home root 的 Agent，按 [PRFC-0026](./PRFC-0026-authorization.zh.md) 持有管理员权限，也就能读到该存储。存储去掉了所有面向 Agent 的令牌路径，但不会让一个不受限的 shell 变弱。
- **粘贴路径不顺手。** 从一个显示错误页的地址栏里复制 URL 并不常见。凡是服务端回调不能作为重定向 URL 的场合，都需要它。
- **需要发布客户端元数据文档。** Client ID Metadata Document 要求 PenguinHarness 在一个稳定的 HTTPS URL 上发布并维护一份文档；无法访问它的安装回退到动态注册或预注册客户端。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

| 备选方案 | 未采用的原因 |
| --- | --- |
| 把令牌存进 `.vault.toml` | 成员可读（掩码），Agent 的 shell 环境可读，以明文放在 Agent 状态旁边，且每次刷新都要重写。它把第三方授权与所有者自己粘贴的密钥混在一起 |
| 像 CLI agent 那样在随机端口上监听环回回调 | PenguinHarness 本就运行着一个浏览器能访问的 HTTP 服务端；再开一个监听器会多一个要放行的端口，在远程主机上还会失败，而那里本来就需要粘贴路径 |
| 操作系统钥匙串 | 无界面的 Linux 服务器上没有；多用户服务端的凭据属于 Project，而不属于运行它的操作系统用户 |
| v1 即做按用户的凭据 | 需要先决定定时任务或其他成员触发 Agent 时用谁的身份；本 RFC 把它记为开放问题，而不是猜一个答案 |
| 让 Agent 通过工具执行登录流程 | Agent 会看到授权码或令牌，并且会选择自己的身份 |

## Prior art
[prior-art]: #prior-art

- **MCP 授权**（[规范](https://modelcontextprotocol.io/specification)的授权章节）。带 PKCE 的 OAuth 2.1、受保护资源元数据（[RFC 9728](https://www.rfc-editor.org/rfc/rfc9728)）、授权服务器元数据（[RFC 8414](https://www.rfc-editor.org/rfc/rfc8414)）、资源指示符、Client ID Metadata Document 与动态客户端注册。本 RFC 遵循它，并补充令牌存放在哪里、谁可以获取令牌。
- **pi**（[pi-mono 的 MCP 文档](https://github.com/badlogic/pi-mono)，“Authenticate with OAuth”一节；[那篇转向文章](https://earendil.com/posts/you-said-no-mcp/)）。PKCE 加环回回调，`/mcp login`，面向 SSH 的粘贴重定向 URL 路径，RFC 9728 与 RFC 8414 发现及 `authServerMetadataUrl` 覆盖，`clientRegistration: auto` 先选 Client ID Metadata Document 再选动态客户端注册，另有显式模式与预注册客户端可选。令牌以权限 `0600` 的明文 JSON 文件保存，按服务器名与 URL 为键，刷新通过锁文件在进程间串行。为某服务器复用 pi 登录凭据只允许出现在用户级配置中且只限 HTTPS，因此项目文件无法带走凭据；本 RFC 的资源绑定是同一种防御，只是与哪个文件声明了服务器无关。
- **pi-mcp-adapter**（[仓库](https://github.com/nicobailon/pi-mcp-adapter)，`docs/auth.md`）。使用官方 SDK 的 OAuth 支持，默认把令牌存入操作系统钥匙串，可选加密文件，支持客户端凭据模式，并为无界面机器提供手动流程。
- **Claude Code**（[MCP 文档](https://code.claude.com/docs/en/mcp)）。通过动态客户端注册、Client ID Metadata Document 或预注册客户端完成 OAuth，预注册客户端的密钥保存在 macOS 钥匙串中；headersHelper 只在工作区受信任后运行；服务器按 local、project、user 三种配置范围划分。
- **Cloudflare Code Mode**（[文章](https://blog.cloudflare.com/code-mode/)）。由监管进程为出站调用附加凭据，沙箱中的代码从不看到 API 密钥。本 RFC 把同一条规则应用到 Agent 及其工具上。
- **PenguinHarness 的模型提供方登录。** 提供方密钥签发已经在服务端执行 PKCE，把 verifier 保存在服务端内存中，把待完成的流程绑定到用户与 Project 并只保留几分钟，并把刷新材料放在服务端数据库而非 Project 文件中。MCP 登录沿用这一形态。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **按用户的身份。** 凭据是否应当可以归属用户而不是 Agent？当成员、定时任务或组织运行触发一个 Agent 时，它使用谁的身份？这取决于 [PRFC-0026](./PRFC-0026-authorization.zh.md) 列为未来可能的人类角色会话。在此之前，Agent 使用其所有者登录的身份，而凭据的键并不妨碍以后加入用户。
2. **删除时的远端撤销。** 删除 Agent 或 Project 会删除其已存储凭据。是否还应调用每个授权服务器的撤销端点，以及调用失败时怎么办，仍未决定。无论如何，导出归档、快照与导入的 Agent 都从不携带凭据；导入的 Agent 一开始就是需要登录。
3. **远程机器上的 Agent。** 当 Session 运行在另一台机器上时，使用已存储凭据的 MCP 连接应当由持有存储的服务端建立，还是可以在一次连接期间把访问令牌（绝不包括刷新令牌）交给远程主机？
4. **静态加密。** 该存储受 home root 边界保护。是否还应使用保存在 home root 之外的密钥对其加密，仍未决定。

## Future possibilities
[future-possibilities]: #future-possibilities

- **按用户的凭据**，在第一个开放问题有结论之后：同一存储再以用户为键，并为不是由该用户发起的 Session 规定解析规则。
- **客户端凭据模式**，用于机器对机器的服务器，使用条目的预注册客户端，无需浏览器。
- **企业托管授权**，由组织的身份提供方为 MCP 服务器签发令牌，无需每个所有者分别登录。
- **从需要登录的工具错误中直接登录**，当 Session 报告某台服务器需要登录时，Web App 就地为所有者提供“登录”操作。

---

## Changes

### v1.0.0

- 初始版本：面向 `http` 与 `sse` MCP 服务器的带 PKCE 的 OAuth 2.1 授权码登录，支持 RFC 9728 发现与元数据覆盖；客户端身份依次采用 Client ID Metadata Document、动态客户端注册或预注册客户端；服务端回调路由与粘贴路径；服务端持有、位于一切 Agent 可达路径之外的凭据存储，配合宿主侧令牌注入、跨进程刷新串行化与资源绑定；凭据归属 Agent，由 Project 所有者登录；从所有 MCP 输出中脱敏 vault 值与 OAuth 密钥；四条概念性不变量。
