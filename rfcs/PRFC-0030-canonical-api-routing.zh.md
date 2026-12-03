# PRFC-0030 规范作用域 API 路由、缓存与离线语义

[English](PRFC-0030-canonical-api-routing.md)

- Feature Name: `canonical-api-routing`
- Start Date: 2026-12-01
- Category: Harness / Runtime
- Related: [PRFC-0029](PRFC-0029-resource-identity.zh.md), [PRFC-0031](PRFC-0031-api-transport.zh.md)

## Summary
[summary]: #summary

本 RFC 定义单机与多机 Penguin 部署统一的规范作用域 HTTP API 路径形态（`/api/scope/<scope>/res/<res>/<subpaths>`）。文档规范了五类载荷语义——结构化 HTTP API、不可变静态资源、大文件、有序 SSE 事件流与双向交互 WS——在统一路由面下的行为，说明路由级权限与多机缓存、短暂离线续传的联动机制，并确立默认缓存隔离策略（默认防直接越权、不考虑侧信道，按需通过配置开启严格抗侧信道隔离）。

## Motivation
[motivation]: #motivation

### 零散的 URL 形态把业务域与前端绑死在固定层级上

当前逾百个接口将路径硬编码为 `/api/projects/:projectId/...`，即便底层领域（如模型、定时任务、存储、工作台）本可运行在无项目的 L1 节点或更深层的组织作用域下。前端模块因此被迫读取全局 `Project` 与 `Machines` 上下文才能拼出请求地址。

### 不同载荷特征缺少统一的路由、缓存与离线规则

结构化 JSON API、静态资源、GB 级大文件、有序 SSE 流与交互式 PTY/浏览器 WS 具有截然不同的缓存、流控与断线恢复特征。一刀切处理会导致队头阻塞、脏缓存或危险的离线写重放。

### 多机缓存需要明确的权限与侧信道边界

接入服务器缓存远端响应或合并并发请求时，必须复用既有路由级权限模型而非另造体系，并明确说明是否默认防御时间与存在性侧信道。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 统一规范路径

所有带作用域的端点均基于 [PRFC-0029](PRFC-0029-resource-identity.zh.md) 标识模型采用同一规范路径：

```text
/api/scope/<scope>/res/<res>[/<subpaths>]
```

示例：

- 结构化 API：`GET /api/scope/@gpu01/penguin/res/agent/coder`
- 不可变静态资产：`GET /api/scope/@gpu01/penguin/res/asset/<sha256>`
- 大文件传输：`GET /api/scope/@gpu01/penguin/res/file/archive.tar.gz`
- 有序 SSE 事件流：`GET /api/scope/@gpu01/penguin/res/ses/42/events`
- 双向交互 WS：`WS /api/scope/@gpu01/penguin/res/term/1`

各领域插件仅需挂载在 `res/<kind>` 下，无需关心 `<scope>` 是裸 L1 服务器（`@local`）、项目（`@gpu01/penguin`）还是组织子作用域（`@gpu01/penguin/acme`）。

### 统一控制面下的五类载荷特征

| 载荷类别 | 缓存策略 | 离线 / 短暂断线语义 |
| :--- | :--- | :--- |
| **HTTP API（读）** | 内存/磁盘缓存 + `vers` / `List-Watch` 失效 | Stale-while-offline 只读快照 |
| **HTTP API（写）** | 永不缓存，Write-Through 直达属主 | 明确拒绝，绝不盲目离线重放（草稿保留在本地 UI） |
| **静态资源** | 不可变强缓存（`ETag`、`Cache-Control: immutable`） | 拉取后离线可用 |
| **大文件** | 绕过内存缓存；可选受配额管控的磁盘分块缓存 | HTTP `Range` / 分片续传；与控制面隔离（[PRFC-0031](PRFC-0031-api-transport.zh.md)） |
| **SSE 事件流** | 缓存只追加前缀 `[0..lastSeq]` | 基于 `Last-Event-ID: <epoch>-<seq>` 三档续传（环形缓冲 -> 落盘 Trace -> `resync_required`） |
| **双向交互 WS** | 不缓存按键/指令（可保留屏显回看） | 冻结画面，重连后全量重绘当前屏/帧，绝不重放离线按键 |

### 协议、序列化与校验（`ifaces.json`）及开放兼容

路由按两档编解码模式声明，既保证 Penguin 自有 API 严格受契约约束，又兼容外部生态：

- **强契约模式（`codec: "typed"`，所有 Penguin 自有 API 默认采用）**：
  - 每个端点显式声明协议类型（`rpc`、`sse`、`ws`、`blob`）、序列化方式（HTTP 默认 `application/json`，控制面通道可协商 JSON/二进制帧），并将入参、出参与事件结构投影进 `ifaces.json`。
  - 一份契约同时承担三项职责：插件热加载/升级前的静态兼容性校验、HTTP 管道内的统一运行时入参校验，以及前端/CLI/Tool 强类型契约生成。
- **开放逃生舱（`codec: "raw"`）**：
  - 第三方 Webhook（原始签名请求体）、外部协议适配层（OpenAI/Anthropic 代理、MCP HTTP、OAuth HTML 回调）、原始二进制流与自定义子协议 WS 可显式声明 `codec: "raw"`，绕过统一 JSON 编解码与入参 schema 校验，但仍受规范 Scope 路由与路由级权限治理。

### 插件作用域与按用户 / 组织动态投影（PRFC-0004 + PRFC-0026）

在多用户、多项目、多组织部署中，同一个规范路径与同一个已加载 UI 模块对不同调用方呈现的内容并不相同。有效可见能力由三层交集决定：

```text
EffectiveCapabilities(Scope, Actor) =
    ProcessLoadedPlugins(serverId)           // 进程级物理加载并集（PRFC-0004）
  ∩ ScopeEnabledPlugins(Scope)               // 机器 / 项目 / 组织作用域开关（PRFC-0004）
  ∩ ActorGrantedCapabilities(Actor, Scope)   // 用户 / 组织角色路由授权（PRFC-0026）
```

- **服务端强门控**：即使某插件因其他项目需求已加载进进程，只要目标 `Scope` 未启用该插件，对应路由一律返回 `404`（宛如未安装）；已授权的列表与 `@self` 路由按 `(Scope, Actor)` 过滤返回数据。
- **UI 模块动态投影**：服务端按 `(Scope, Actor)` 下发轻量 UI 能力清单；已加载的前端模块依据该清单过滤各 Slot 的可见性，使同一份 UI 模块在不同用户、项目与组织间实时呈现不同界面而无需重新加载代码。前端过滤仅属交互投影，安全边界始终由服务端保证。

### 权限联动缓存与侧信道配置策略

权限校验直接联动路由级授权模型（显式 `routeId`、声明式 `ROLE_TREE`、`@self` / `@withAsk` Refiner 及角色绑定会话——对应授权规范 PRFC-0026）：

- **先鉴权、后读缓存与 `varyBy` 分区**：仅允许缓存 `*.read` 路由；每条缓存携带 `cacheAuthTag`（`routeId`、目标 Scope `Qid`、所需 Refiner、`aclEpoch` 与 `varyBy: "scope" | "role" | "actor"`）。凡响应内容随调用方或组织变化的接口（如 UI 能力清单、按权限过滤的列表、`@self` 路由），声明 `varyBy: "actor"` 或 `"role"` 以防缓存串视图。所有写操作与 `@withAsk` 路由一律绕过缓存直达属主节点。
- **侧信道策略——默认不考虑侧信道，需要时可配置**：
  - 默认模式（`cacheIsolation: "auth-checked"`）：每次命中缓存前严格执行权限校验，杜绝直接越权数据泄露；但在 `varyBy: "scope"` / `"role"` 路由上允许同权调用方共享缓存本体与并发请求合并（Singleflight），**默认不防御跨用户的时间与存在性侧信道**。
  - 严格隔离模式（`cacheIsolation: "per-actor"`，可选配置）：面向多租户或高敏感部署，开启后将 `actorId` 纳入缓存键、`dcache` 键与 Singleflight 键（并将无权路径统一归一为 `404`）。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 路由分发与权限绑定

1. 接入服务器依据 [PRFC-0029](PRFC-0029-resource-identity.zh.md) 解析 `<scope>` 与 `<res>`，并匹配注册路由的显式 `routeId`。
2. 属主为本机时，先执行路由授权，再分发给对应挂载插件。
3. 属主为远端时，写操作与 `@withAsk` 请求经控制面传输（[PRFC-0031](PRFC-0031-api-transport.zh.md)）直达属主；读请求仅在验证调用方凭证满足 `cacheAuthTag` 与当前 `aclEpoch` 后方可命中本地缓存。
4. 当成员被移除、角色变更或令牌吊销时，属主递增 `aclEpoch` 并推送 `acl_revoked` 失效帧；接入服务器立即使受影响的缓存授权失效并断开对应活跃流。

### 多机缓存失效与重连对账

- **在线（`List-Watch`）**：双工控制连接存活期间，属主在增删改名时主动推送轻量 `WatchEvent { qid, vers, op }` 帧。
- **断线重连对账**：重连握手时，接入服务器提交各订阅域的 `syncSeq`；属主从变更环形缓冲补发漏掉的事件，若缓冲溢出或属主重启（`epoch` 变更）则下发 `resync_required` 触发活跃视图懒重拉。
- **并发读合并（Singleflight）**：在当前 `cacheIsolation` 策略允许范围内，接入服务器将同时到达的相同远端读请求合并为单次上游请求。

### 短暂离线 SSE 恢复链路

有序事件流为每条事件分配单调 `<epoch>-<seq>` 编号：

1. 短暂断线期间，客户端保留既有画面，采用带抖动的指数退避携带 `Last-Event-ID` 自动重连。
2. **一档（环形缓冲命中）**：`epoch` 一致且 `seq` 仍在内存缓冲 -> 无缝补发遗漏帧并切回实时流。
3. **二档（持久化存储命中）**：`epoch` 一致但已挤出内存缓冲 -> 从落盘 Trace / 存储拉取增量补齐。
4. **三档（`epoch` 变化 / 重启）**：服务端返回 `resync_required` -> 客户端拉取最新快照重建视图。
5. **双跳隔离（`Browser <-> Entry <-> Owner`）**：仅当 `Entry <-> Owner` 短暂抖动时，接入服务器保持 `Browser <-> Entry` 不断，下发带内 `stream_status`（`reconnecting`）控制事件并在上游恢复后无缝续传。

### 大文件 HTTP 契约

- 下载 MUST 支持 `Accept-Ranges: bytes`、`Range`、`206 Partial Content` 与绑定 `ETag` / `vers` 的 `If-Range`。
- 上传 MUST 支持分片可续传（`Content-Range` 或内容寻址分块提交）。
- 超过内存缓存阈值（默认 `1 MiB`）的载荷 MUST 绕过内存缓存，仅允许使用受配额管控的磁盘分块缓存。
- 非受信任工作区文件下载或预览 MUST 强制隔离来源（preview origin）或附带 `Content-Disposition: attachment` 防止同源 XSS。

## Invariants
[invariants]: #invariants

### 每次缓存命中前必先鉴权

> 在接入服务器验证调用方的路由级授权满足缓存条目的 `cacheAuthTag` 与当前 `aclEpoch` 之前，不得向其返回任何缓存响应。

任何模式下均严禁直接跨用户越权数据泄露（包括默认的 `auth-checked` 模式）。写操作与审批门控路由（`@withAsk`）永不走缓存，始终由属主权威执行。

### 侧信道防御为显式可选项

> 默认缓存模式（`auth-checked`）优先保证低延迟与内存复用，不防御时间或存在性侧信道；严格 `per-actor` 隔离由部署配置显式开启。

明文约定此边界既可避免错误的安全假设，也能让单用户桌面与可信小团队免于不必要的内存和跨机带宽开销。

### 单写属主缓存一致性

> 所有远端缓存均为属主服务器的只读投影，通过单调 `vers` / `epoch-seq` 游标与属主推送失效事件保持一致。

若放弃单写属主原则，双工服务器网格在网络分区下将产生多主脑裂与高昂冲突解决成本。

## Drawbacks
[drawbacks]: #drawbacks

- 将既有 `/api/projects/:id/...` 路径迁移到规范 `/api/scope/.../res/...` 需要保留一段兼容别名过渡期。
- 维护 `aclEpoch` 与 `List-Watch` 订阅会在接入服务器引入少量控制面状态。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **保留各领域顶层独立路径（`/api/projects/:id/...`、`/api/machines/...`）**：每次新增作用域维度都会迫使所有领域和前端重写 URL 拼接逻辑。
- **默认强制 `per-actor` 缓存隔离**：对个人单机和可信团队造成不必要的内存与上游重复拉取开销；改为可配置即可同时满足两类部署。
- **离线写队列自动重放**：对删除、审批、配置变更等操作在重连后延迟重放存在严重状态风险。

## Prior art
[prior-art]: #prior-art

- **Google AIP-122 与 HTTP `Range`（RFC 9110）**：面向资源的规范路径与标准分段流式传输。
- **Kubernetes Informer（`List-Watch`）与 AFS Callbacks**：事件驱动的元数据缓存一致性与重连对账。
- **WHATWG Server-Sent Events（`Last-Event-ID`）**：标准可续传有序事件流。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 历史 `/api/projects/:projectId/...` 路径的兼容重定向与下线节奏。
- 默认内存/磁盘缓存大小阈值，以及与存储插件共享磁盘配额的具体策略。

## Future possibilities
[future-possibilities]: #future-possibilities

- 在插件 manifest 中随 `routeId` 声明式附带缓存策略元数据。
- 支持用户显式将指定 Scope 固定（pin）到本地磁盘以实现完全离线只读访问。

---

## Changes

### v1.0.0

- 初始版本
