# PRFC-0029 多机器一致资源标识符

[English](PRFC-0029-resource-identity.md)

- Feature Name: `resource-identity`
- Start Date: 2026-12-01
- Category: Harness / Runtime
- Related: [PRFC-0023](PRFC-0023-harness-meta.zh.md), [PRFC-0030](PRFC-0030-canonical-api-routing.zh.md), [PRFC-0031](PRFC-0031-api-transport.zh.md)

## Summary
[summary]: #summary

本 RFC 定义多台互联 Penguin 服务器之间的一致资源标识模型。每个可寻址实体由 **Scope**（至少包含不可变的 `serverId`）与 **Resource** 标识共同确定，其中 Resource 在该 Scope 内的唯一性由属主服务器保证。本模型将物理宿主机身份（`machineId`）与服务器数据根身份（`serverId`）分离，采用「可读地址（`Ref`）+ 不可变句柄（`Qid`）」双轨制，并讨论未来的虚拟资源树与 Link 演进空间，但 **v1 明确暂不支持 Link**。

## Motivation
[motivation]: #motivation

### 宿主机身份与服务器身份当前混用

目前单个数据根在数据库中以 `machineId` 记录服务器自身标识，同时又在 `<root>/install-id` 中单独生成 UUID。当同一物理机运行多个数据根，或数据根迁移至另一台机器时，硬件身份与路由身份会发生冲突。多机网格需要用独立的 `serverId` 锚定路由与数据归属，并与代表宿主机能力的 `machineId` 分离。

### 裸本地标识无法保证跨机器唯一性

系统内现有资源标识形态各异：节点类采用 base64，容器类采用 ASCII 名称（`projectId`、`orgId`、`agentId`），实例类采用 `session-yyyy-mm-dd-deadbeef` 形态（session、ticket、page）。32 位随机后缀在多机并发或克隆场景下并不保证全局唯一，且裸 ID 本身不含属主坐标，接入节点无法据此安全路由与缓存。

### 不透明哈希不利于人类阅读

将嵌套作用域压缩为类似 `scp_7k9m2x4p1q8r` 的随机短串会显著降低 URL、CLI 与日志的可读性。系统需要面向人类可读、服务端可无歧义解析的地址，同时在底层保留不受重命名影响的不可变句柄。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 区分两类节点标识：`machineId` 与 `serverId`

- **`machineId`**：标识物理或虚拟操作系统宿主机（硬件、GPU、OS 沙箱能力）；同宿主机上的多个数据根共享同一 `machineId`。
- **`serverId`**：标识单个 Penguin 服务器数据根（统一现有 server own-id 与 install-id），采用 **48 bit（6 字节）定长 9 位 Base58** 编码（如 `4k9Tz2mPq`——URL 安全、无 `-`/`_` 与易混字符、支持双击全选），作为多机网格中的路由与属主锚点。
- 每个已知 `serverId` 可选配置人类可读的 ASCII **服务器别名**（如 `@local`、`@gpu01`），在本地映射到不可变 `serverId`。修改别名不影响底层 `serverId`。

### 双轨标识：可读地址（`Ref`）与不可变句柄（`Qid`）

每个资源同时具备两层一致表示：

- **可读引用（`Ref`）**：由 **Scope** 与 **Resource** 组成，用于 URL、CLI 参数、日志与用户可见链接。
  - **Scope** **至少包含一个 `serverId`**（书写时可使用 9 位 Base58 `serverId` 或本地 `@alias`，本机 `@local` 在无歧义时可省略），其后可按需挂载零个或多个容器段（如 project、org）。
  - **Resource** **格式开放随意**：可以是用户编写的 ASCII 名称（`agent/coder`、`page/roadmap`）、自带路由能力的 80-bit 生成式实例 ID（`session-2026-12-01-4k9Tz2mPq7xW8n`），或历史本地格式（`session-2026-12-01-deadbeef`）。属主服务器全权负责保证该 Resource 在其 Scope 内的唯一性。
- **自带路由的 80-bit 生成式实例 ID（`<kind>-YYYY-MM-DD-<14位 Base58>`）**：
  - 对机器生成的实例类资源（`session`、`ticket`、`page`），推荐保留既有 `<kind>-YYYY-MM-DD-` 前缀，后缀采用 **14 位定长 Base58** 无损编码 **80 bit（10 字节）**：
    - **高 48 bit（字节 0–5）**：属主服务器的 `serverId`。
    - **低 32 bit（字节 6–9）**：单节点单日随机位，由属主服务器在创建时查重保证本地绝对唯一。
  - 因为 $58^{14} > 2^{80}$，14 位 Base58 可 1:1 无损承载完整 80 bit（仅比历史 8 位 hex 后缀多 6 字符）。任意节点将 14 位后缀解码回 10 字节即可 $O(1)$ 提取高 48 bit 属主 `serverId`，即使面对裸实例 ID 也能直接跨机路由且全球零碰撞。
- **不可变句柄（`Qid`）**：`(serverId, scopeUid, kind, resourceUid)`（可附单调递增 `vers`），用于内部缓存键、流订阅与跨机路由。即便两台服务器独立生成了相同的历史本地 ID，只要带 `serverId` 锚点，其 `Qid` 绝不碰撞。

### 单写属主模型

每个资源有且仅有一个权威属主服务器（由 Scope 中的 `serverId` 确定）。其他节点与浏览器仅持有只读缓存副本，所有写操作路由至属主执行。

### v1 暂不支持 Link

虽然 Scope / Resource 结构天然可演进为 Plan 9 风格的虚拟资源树并支持软/硬链接，但 **v1 明确不支持 Link**。每个资源在属主节点下仅对应一条规范主路径，避免在第一版引入链接环检测、悬空引用失效与跨机重命名同步复杂度。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 标识文法与解析流程

1. **Scope 结构**：
   - 最小合法 Scope 为 `{ serverId }`（无项目、无组织的 L1 无头节点场景）。
   - 扩展 Scope 为 `{ serverId, containers[] }`，容器类型由插件动态注册，不写死为封闭枚举。
   - 操作者（`User` / Agent 凭证）是与 Scope 正交的 `Actor` 维度，仅个人私有数据区归属个人作用域。
2. **Resource 唯一性契约**：
   - Resource 字符串格式由各领域插件自行定义。
   - 属主服务器 MUST 拒绝同一 `(scope, kind)` 下的重复 Resource 标识，并保持对历史 `session-yyyy-mm-dd-<hex>` 标识的读取兼容。
   - 对允许改名的对象（如会话标题），领域插件 MAY 采用容器内稳定短锚点加可读后缀（如 `42-fix-auth`，服务端按 `42` 匹配并重定向新后缀），兼顾可读性与链接稳定性。
3. **解析流程（9P `walk` 语义）**：
   - 接入服务器先解析首段服务器标识（`@alias` 或原始 `serverId`）。
   - 若目标为本机，由本地领域挂载点解析剩余路径并返回权威 `Qid`。
   - 若目标为远端，接入服务器将剩余路径经控制面传输（[PRFC-0031](PRFC-0031-api-transport.zh.md)）**单跳整段转发**至属主服务器完成解析与鉴权。
   - 接入服务器 MAY 维护内存 `dcache` 加速热路径解析，并由属主变更事件驱动失效。

### 与既有标识的兼容

- 既有的 `projectId`、`orgId`、`agentId` ASCII 名称直接作为可读 Scope / Resource 段。
- 既有的 `session-yyyy-mm-dd-deadbeef` 在冠以属主 `serverId` 后保持合法且跨机无碰撞。
- 数据根中既有的 `machineId` 平滑归位为 `serverId`，宿主机硬件标识独立为 `machineId`。

## Invariants
[invariants]: #invariants

### 必选服务器锚点

> 每一个多机 Scope 必须包含权威的 `serverId`，唯一指明所寻址资源的属主服务器。

跨机路由、缓存与订阅中的任何资源引用都不得省略属主 `serverId`。将 `serverId` 作为所有 Scope 的最小底座，可在不限制本地 Resource 命名形态的前提下保证全局唯一性并确立单写属主。

### 属主保证本地唯一性

> 在给定 Scope 与资源类型内，属主服务器保证每个 Resource 标识最多解析到一个实体。

Resource 格式向领域插件开放（slug、序号或历史格式均可），但唯一性由属主权威强约束，而非依赖随机字节长度赌碰撞概率。破坏此不变量会导致跨机路由与缓存键发生静默冲突。

### 控制面可读、数据面不可变

> 面向人类的地址通过 Scope 与 Resource 名称解析，而缓存、订阅与长连接流以不可变 `Qid` 元组作为键。

将可读引用与不可变句柄解耦，可保证修改服务器别名或容器名称时不会打断正在运行的流或污染客户端缓存。

## Drawbacks
[drawbacks]: #drawbacks

- 强制在多机 Scope 中携带 `serverId` 会引入服务器别名映射与解析步骤。
- v1 暂不支持 Link 意味着跨节点快捷方式与自定义虚拟目录需留待后续修订。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **不透明哈希短串（`scp_<hash>`）**：不适合作为面向人类的主地址，会降低 URL、CLI 与排障日志可读性。
- **不带 `serverId` 的纯全局 UUID**：接入服务器无法在无中心目录或全网广播的情况下定位实体属主节点。
- **v1 直接实现完整 9P 符号链接**：引入循环链接检测、跨机悬空失效与重命名复杂度，过早加重核心寻址层负担。

## Prior art
[prior-art]: #prior-art

- **Plan 9 / 9P2000**：命名空间挂载、单 RTT 多段 `Twalk` 与不可变 `Qid` 句柄。
- **Linux VFS**：可变 `dentry` 路径名与不可变 `(dev, ino, gen)` inode 分离及 `dcache` 加速。
- **Google AIP-122**：同时提供人类可读资源名与不可变 `uid`。
- **Matrix / Email（`local@domain`）**：通过显式节点锚点实现无中心协调的联邦唯一性。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 当两台远端服务器上报相同默认主机名 slug 时，本地别名的默认消歧策略。
- 规范序列化形式中本机 `@local` 是在展示层省略还是在机器间帧中始终显式携带。

## Future possibilities
[future-possibilities]: #future-possibilities

- **虚拟资源树与 Link（v2）**：支持基于 `Qid` 的软引用与虚拟挂载链接，配合跳数上限、`ESTALE` 语义及事件驱动 `dcache` 失效。
- **Git 风格唯一短前缀解析**：供 CLI 快捷输入。

---

## Changes

### v1.0.0

- 初始版本
