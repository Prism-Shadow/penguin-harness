# PRFC-0012 Terminal & Exec Protocol

[English](PRFC-0012-terminal-and-exec-protocol.md)

- Feature Name: `terminal-and-exec-protocol`
- Start Date: 2026-12-10
- Category: Harness / Runtime

## Summary
[summary]: #summary

PenguinHarness 将远程进程交互拆分为两套相互独立的线协议，而非强行把管道式命令执行与交互式终端塞进同一种帧格式。**Exec 协议**在 WebSocket 上严格实现 Kubernetes `v5.channel.k8s.io`，提供无损、二进制安全、`stdout`/`stderr` 严格分流的进程执行能力。**Terminal 协议**采用 HTTP JSON 控制面配专用 2 字节帧头二进制 WebSocket 数据面，面向有状态的伪终端（PTY）会话，提供服务端屏幕仿真、RTT 自适应输出合并与慢客户端 `Restore` 重绘。保持两套线协议解耦既避免交互式 UI 演进耦合进底层宿主执行原语，又解锁了双轴差分验证：一方面以成熟的 Kubernetes 实现作为外部 Oracle 差分测试 Exec 协议，另一方面在语义重叠区间断言 Exec 与 Terminal 之间的可观测进程等价性。

## Motivation
[motivation]: #motivation

远程宿主机控制与交互式终端都在网络之上运行操作系统进程，这很容易诱使系统走两条捷径：要么为命令执行随手捏一套草台 WebSocket 协议，要么把非交互命令硬塞进 PTY 流里。两者在真实负载下都会出问题：

1. **自造执行协议容易漂移并隐藏边界缺陷。** 混排文本 JSON 控制帧与二进制数据块的私有协议，常常在半关闭（不关 WebSocket 仅发 `stdin` EOF）、退出状态发出前的流排空、非 UTF-8 原始二进制透传以及错误回报上出现细微 bug；更糟的是，协议私有意味着没有外部参考实现可做对照验证。
2. **管道执行与交互式 PTY 拥有截然相反的流控需求。** 管道型命令（装包、传输归档流、独立采集结构化 `stdout` 与 `stderr`）绝不能丢任何一字节，消费者变慢时必须向子进程施加背压。相反，连着浏览器或移动端的交互式 PTY 绝不能因为某个观看端的弱网丢包就把远端构建进程卡死；服务端必须持续吃干净 PTY 输出写入仿真器，等慢客户端排空后用一帧整屏快照追平。
3. **把底层宿主执行与交互终端帧格式耦合会扩大变更半径。** 宿主机引导与极简控制面需要极小、无状态的执行原语，不应依赖终端仿真器、多端窗口尺寸仲裁或面向浏览器的协议扩展。

将两套协议拆开——Exec 严格对齐成熟公开标准，Terminal 保持为交互体验定制的有状态协议——既消灭了草台协议，也让每一层都能按自身真实负载做最优设计。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

PenguinHarness 通过两套职责清晰的协议表面建模远程进程交互：

### 1. Exec 协议（无状态管道执行）

当调用方需要干净的 POSIX 管道语义来执行操作系统进程时，使用 **Exec 协议**：

- `stdout` 与 `stderr` 严格分离在各自通道，互不混杂。
- 字节原样透传，不做 PTY 行规改写（`\n` 不会被改成 `\r\n`），也不做 UTF-8 假设——压缩包等任意二进制流可无损通过。
- 关闭 `stdin` 会发送显式半关闭信号，使过滤型进程（如 `cat`、`tar -xf -`、`wc -c`）收到 EOF 并正常收尾，同时 `stdout`、`stderr` 与最终退出状态继续沿同一条连接排空。
- 客户端提前断开时，服务端立即终止子进程，不在服务端遗留需要回收的脱离会话状态。

在线协议层面，Exec 协议在 [RFC 6455](https://datatracker.ietf.org/doc/html/rfc6455) WebSocket 上严格讲 **Kubernetes `v5.channel.k8s.io`**。客户端通过 `Sec-WebSocket-Protocol: v5.channel.k8s.io` 协商子协议，在升级请求的查询参数里携带命令向量与流开关，收发带 1 字节通道前缀的二进制帧（`0` stdin、`1` stdout、`2` stderr、`3` 状态、`4` resize、`255` 关闭），并在连接正常关闭前收到结构化的退出状态。

### 2. Terminal 协议（有状态交互式 PTY）

当人工用户或智能体需要操作持久 Shell 或终端界面时，使用 **Terminal 协议**：

- **HTTP JSON 控制面**：负责会话的创建、列表、重归档与终止，并提供面向非渲染客户端的 `capture`（纯文本屏幕快照）与 `keys`（如 `Enter`、`C-c` 等符号按键），使无头调用方和智能体无需解析 ANSI 即可观察与驱动终端。
- **二进制 WebSocket 数据面**：每帧带 2 字节帧头（`opcode`、`slot`），在承载原始 PTY 输入输出的同时支持终端专属控制——带多端所有权仲裁的 `Resize`（`claim` 与 `update`）、接入或慢客户端恢复时的 `Restore` 整屏重绘、包含 `{exitCode, signal}` 的 `Exit` 事件，以及双向对称的 `Ping`/`Pong` 探针，用实测往返时延动态调节输出合并窗口与单端延迟水位。
- 断开 WebSocket 只会让该观看端脱离，PTY 会话持续运行直到进程自行退出或被显式终止。

### 3. 双轴差分验证

拆开线协议不代表两套实现各自孤立、互不校验。正确性由两条互补的验证契约共同锚定：

1. **Exec 与 Kubernetes Oracle 差分**：正因为 Exec 协议严格遵循 `v5.channel.k8s.io`，未经修改的 Kubernetes WebSocket exec 客户端与参考服务端可以直接充当外部 Oracle。同一批用例（带半关闭的二进制 `stdin`、`stdout`/`stderr` 并发、非零退出码、信号终止、启动失败、流开关组合）可同时跑在参考 Kubernetes 实现与 PenguinHarness 的 Exec 端点上做逐项比对。
2. **Exec 与 Terminal 语义等价验证**：对于不依赖 TTY 状态的确定性纯文本命令，经由 Exec 与经由 Terminal 执行必须在规范化输出与规范化退出状态上达成一致——同时显式断言两者刻意保持的差异（流分合、二进制透明性、背压策略与断连生命周期）。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Exec 协议（`v5.channel.k8s.io`）

#### 握手与升级参数

Exec 连接在 WebSocket 升级时必须协商子协议 `v5.channel.k8s.io`。未声明该子协议的升级请求会在升级前直接返回 HTTP `400`。

执行参数通过升级 URL 的查询参数传递，不再使用带内首帧 JSON 初始化：

| 参数 | 必填 | 语义 |
| --- | --- | --- |
| `command` | 是（1 个及以上） | 可重复参数，按序构成 `argv`（`command[0]` 为可执行路径，不经 Shell 直接拉起）。 |
| `stdin` | 否 | 布尔值（`true`/`1`/`false`/`0`，默认 `false`）。为 `true` 时将通道 `0` 接入子进程 `stdin`；为 `false` 时不接入。 |
| `stdout` | 否 | 布尔值（默认 `false`）。为 `true` 时将子进程 `stdout` 接入通道 `1`。 |
| `stderr` | 否 | 布尔值（默认 `false`）。为 `true` 时将子进程 `stderr` 接入通道 `2`。 |
| `tty` | 否 | 布尔值（默认 `false`）。Exec 协议不分配 PTY，`tty=true` 一律返回 HTTP `400`。 |
| `cwd` | 否 | PenguinHarness 可选扩展，指定子进程工作目录；缺省时忽略。 |
| `env` | 否 | 可选重复扩展 `KEY=VALUE`，在剔除服务端内部敏感凭据后合并进子进程环境；缺省时忽略。 |

与 Kubernetes exec 校验一致，`stdin`、`stdout`、`stderr` 至少需有一项为 `true`，否则返回 HTTP `400`。当不传 `cwd` 与 `env` 时，升级请求在语法和语义上与标准 Kubernetes `v5.channel.k8s.io` exec 请求完全一致。

#### 二进制通道帧格式

数据面所有消息均为 WebSocket 二进制帧，首字节标识通道号：

| 字节 | 通道名 | 方向 | 载荷 |
| --- | --- | --- | --- |
| `0` (`0x00`) | `StreamStdIn` | Client -> Server | 原始 `stdin` 字节。空载荷（`length === 1`）为空操作。 |
| `1` (`0x01`) | `StreamStdOut` | Server -> Client | 原始 `stdout` 字节。不发送空块。 |
| `2` (`0x02`) | `StreamStdErr` | Server -> Client | 原始 `stderr` 字节。不发送空块。 |
| `3` (`0x03`) | `StreamErr` | Server -> Client | UTF-8 编码的 Kubernetes `Status` JSON，承载最终退出或启动错误。 |
| `4` (`0x04`) | `StreamResize` | Client -> Server | `tty=false` 时忽略。 |
| `255` (`0xFF`) | `StreamClose` | Client -> Server | 固定 2 字节：`[255, targetChannel]`。在不关闭连接的前提下通知单个通道 EOF（如 `[255, 0]` 关闭 `stdin`）。 |

#### 流生命周期、半关闭与状态编码

- **客户端半关闭**：发送 `[255, 0]` 会干净地关闭子进程 `stdin`（发送 EOF）。半关闭之后再收到的 `StreamStdIn` 帧会被静默忽略。
- **服务端流结束与最终状态**：服务端**不**向客户端发送通道 `255` 帧（与上游 Kubernetes `client-go` 保持一致——其解复用循环会把服务端发来的 `255` 视为未知流）。仅在输出流全部排空且子进程退出后，服务端才在通道 `3` 发送 `Status` 帧，随后以状态码 `1000` 正常关闭 WebSocket，由正常关闭向客户端各流读取器投递 EOF：
  - 退出码 `0`：`{"metadata":{},"status":"Success"}`。
  - 非零退出码 `N`（被信号终止按 POSIX 约定映为 `128 + signum`）：`status: "Failure"`、`reason: "NonZeroExitCode"`，并在 `details.causes` 中携带 `"reason": "ExitCode"` 与 `"message": "<N>"`。（注意上游 Kubernetes `StatusCause` 的 JSON 字段名为 `"reason"`，与 `metav1.Status` 保持一致。）
  - 同步或异步启动错误（例如 `ENOENT`）：在通道 `3` 发送 `status: "Failure"` 及错误说明，随后以 `1000` 关闭，确保客户端拿到结构化错误信息而不是不透明的传输层异常断开。
- **背压**：当 WebSocket 出站缓冲超过高水位时，服务端暂停对应的子进程输出流，待缓冲回落至低水位以下再恢复；绝不丢弃任何字节。
- **传输层保活（RFC 6455 Ping/Pong）**：长时命令常有静默期（如远端下载或静默编译），极易触发 NAT 或代理空闲超时，弱网也常留下半开死连接。Exec 服务端发送标准 [RFC 6455](https://datatracker.ietf.org/doc/html/rfc6455) WebSocket `Ping` 控制帧，在持续收不到 `Pong` 时终止死连接。控制帧位于子协议之下，可无侵入地穿越 NAT 与探测死连接，与 `v5.channel.k8s.io` 保持 100% 兼容（区别于 Terminal 协议需要用应用层 `Ping`/`Pong` 携带时间戳做 RTT 合并计算）。
- **提前断连与弱网边界**：短暂型（Ephemeral）Exec 刻意将进程生命周期绑定到 WebSocket：若客户端在进程退出前断开或保活超时，服务端销毁 `stdin` 并向子进程发送 `SIGTERM`，防止弱网反复重连在远端堆积孤儿进程。因此，单条 Ephemeral Exec 连接无法在完整 TCP 断线后继续无损运行（若仅延迟杀进程而无服务端缓冲与续传游标，重连依然会丢字节、违背 Exec 的无损不变量）。在弱网上执行长时非幂等任务时，调用方应将步骤设计为幂等/可断点续跑，或在交互场景改用可脱离重连的 Terminal 协议，抑或在需要程序化无损重连时叠加可脱离 Exec 资源层（见 [Future possibilities](#future-possibilities)）。

### Terminal 协议

#### 控制面与数据面拆分

Terminal 协议将会话管理与字节流明确解耦：

- **HTTP JSON 控制面**：负责会话创建、列表、元数据查询、会话归属变更、终止、纯文本屏幕 `capture` 以及符号按键 `keys` 注入。
- **二进制 WebSocket 数据面**：采用固定 2 字节帧头 `[opcode, slot, ...payload]`，其中 `slot` 为单连接多会话复用预留：
  - `Output`（`0x01`，Server -> Client）：原始 UTF-8 PTY 输出字节。
  - `Input`（`0x02`，Client -> Server）：键盘或粘贴输入字节。
  - `Resize`（`0x03`，Client -> Server）：视口尺寸 JSON `{cols, rows, intent}`，其中 `intent` 为 `"claim"`（声明尺寸所有权）或 `"update"`（仅在已持有所有权时生效）。
  - `Restore`（`0x05`，Server -> Client）：自包含的 ANSI 整屏重放流，在接入及慢客户端追帧恢复时发送。
  - `Exit`（`0x06`，Server -> Client）：PTY 进程退出时发送 JSON `{exitCode, signal}`。
  - `Ping`（`0x07`）与 `Pong`（`0x08`，双向）：对称的保活与往返时延探测，原样回显探测方时间戳载荷。

#### 接入序列、背压与脱离

- **无漏行接入**：连接建立后，服务端先应用可选初始视口尺寸，在渲染快照前订阅实时输出并暂存缓冲，发送一帧由服务端无头仿真器生成的 `Restore` 快照，再刷出暂存输出并转入合并后的实时推送。
- **非阻塞背压**：由于反压 PTY 会把远端任务对所有观看端一起卡死，慢客户端永不暂停子进程。当某观看端的在途字节数超过基于其链路速率计算出的延迟上限时，跳过发往该观看端的实时 `Output` 帧，同时服务端仿真器照常完整消费 PTY 输出；待该观看端套接字排空至低水位以下，再发送一帧全新 `Restore` 重绘屏幕并恢复实时流。
- **脱离与终止**：关闭观看端 WebSocket 仅取消该端订阅，PTY 进程继续存活，直到自然退出或经由 HTTP 控制面终止。

### 差分等价与差异契约

下表规定跨协议差分测试中必须断言**等价**与必须断言**刻意分化**的维度：

| 维度 | Exec 协议 | Terminal 协议 | 跨协议断言 |
| --- | --- | --- | --- |
| **规范化退出状态** | 通道 `3` `Success`（`0`）或 `ExitCode`（`N`，信号为 `128 + signum`） | `Exit` 帧 `{exitCode, signal}` 按 `exitCode ?? (128 + signum)` 映射 | 同一命令与终止原因下**必须相等**。 |
| **确定性纯文本 `stdout`** | 通道 `1` 精确字节流 | `Output`/`Restore` 或 `capture` 经 ANSI 剥离与 `\r\n -> \n` 规范化 | 不依赖 `isatty()` 时**必须相等**。 |
| **交互输入触发退出** | `StreamStdIn` + `[255, 0]` EOF | `Input` / `keys` + 交互结束符 | 业务输出与退出状态**必须一致**。 |
| **`stdout` 与 `stderr`** | 严格分流（通道 `1` 与 `2`） | 由内核 PTY 合并 | **必须分化**（断言 Exec 严格分离）。 |
| **二进制载荷完整性** | 字节级原样透传（含 NUL、非 UTF-8、原始 `\n`） | 内核 PTY 行规与 UTF-8 ANSI 仿真 | **必须分化**（断言 Exec 字节精确）。 |
| **慢消费者处理** | 背压暂停子进程，零丢字节 | 永不暂停子进程，慢端跳帧并以 `Restore` 恢复 | **必须分化**（分别断言各自流控不变量）。 |
| **连接断开语义** | 终止子进程（`SIGTERM`） | 仅脱离观看端，会话继续存活 | **必须分化**（断言清理与持久性）。 |

## Invariants
[invariants]: #invariants

### Protocol Independence

> Exec 协议与 Terminal 协议不共享线帧格式、WebSocket 子协议或运行时会话状态。

两套协议各自独立定义帧格式、握手规则与生命周期，互不引入或扩展对方的线格式。若两者在线层耦合，面向浏览器与移动端的 Terminal 协议演进（如屏幕恢复、RTT 探测或单连接多槽复用）就会波及底层宿主执行原语，同时也会破坏与外部 Kubernetes 客户端的严格兼容。

### Opposing Flow-Control Guarantee

> Exec 协议永不丢弃输出字节并向子进程施加背压，而 Terminal 协议永不因慢观看端阻塞子进程，并通过 `Restore` 快照恢复落后观看端。

Exec 为程序化消费与数据管道优先保证字节级可靠性；Terminal 为弱网与多端查看优先保证交互流畅与远端任务连续性。违背任一侧都会破坏对应表面的核心价值：丢字节会损坏管道二进制流与日志，而反压 PTY 会让一个后台休眠的浏览器标签冻结远端构建。

### Strict v5.channel.k8s.io Conformance

> 当仅使用标准 Kubernetes exec 查询参数调用时，Exec 协议在线层与 Kubernetes `v5.channel.k8s.io` 服务端不可区分。

子协议协商、单字节通道前缀（`0`、`1`、`2`、`3`、`4`、`255`）、2 字节 `[255, channel]` 关闭帧以及通道 `3` 的 `metav1.Status` JSON 载荷（含 `"reason": "ExitCode"`）严格遵循 Kubernetes KEP-4006 规范，不引入私有帧偏离。破坏这一不变量就会失去以未修改的 Kubernetes 客户端与参考服务端作为外部差分测试 Oracle 的能力。

### Observable Process Equivalence

> 对于不检查 TTY 状态且仅向 `stdout` 输出纯文本的确定性命令，Exec 协议与 Terminal 协议在规范化输出和规范化退出状态上保持一致。

尽管两套协议的线格式与会话生命周期刻意分离，但两者都在同一宿主机上执行操作系统进程，在重叠语义域内必须给出一致的进程行为。破坏这一不变量意味着某一侧执行器存在环境变量、参数传递、信号映射或流排空缺陷。

## Drawbacks
[drawbacks]: #drawbacks

1. **需要维护两套线编解码。** 同时消费底层宿主执行与交互终端的客户端需要分别支持 1 字节 `v5.channel.k8s.io` 帧与 2 字节 Terminal 帧。实际上 `v5.channel.k8s.io` 编解码本身只有几十行代码，维护成本很低。
2. **Kubernetes 状态对象偏啰嗦。** 严格遵循 `v5.channel.k8s.io` 意味着必须按 `metav1.Status` 嵌套编码退出码（`details.causes[0].reason === "ExitCode"`），并把信号终止折叠为 POSIX `128 + signum`，不如 `{exitCode, signal}` 紧凑。
3. **宿主扩展参数（`cwd`、`env`）超出 Kubernetes Pod exec 范围。** 依赖 `cwd` 或 `env` 查询参数的调用方若直接对上游 Kubernetes apiserver 发起请求，仍需通过 `env` 或 `sh -c` 包装命令。
4. **Ephemeral Exec 无法在完整 TCP 断线后存活。** 将进程生命周期绑定到 WebSocket 避免了孤儿进程并保持底层执行无状态，但一旦发生真实的链路切换/断网（超出 RFC 6455 保活能解决的 NAT 空闲超时范围），长时非幂等命令会被中止。要在断网后无损续接，必须引入有状态的服务端缓冲与重放游标，而不能靠简单的延迟 kill 宽限期解决。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### 备选方案 1：将 Exec 与 Terminal 统一到 2 字节 Terminal 帧格式

曾评估过为 Terminal 协议的 2 字节 `[opcode, slot]` 帧新增 `Stderr` 与 `Close` opcode 以同时承载 Exec。虽然这能省掉第二套小型编解码并避开 `metav1.Status` 样板，但它会把底层宿主执行与 Terminal 协议的线层演进耦合在一起，并放弃借助成熟 Kubernetes 实现做外部差分 Oracle 测试的能力。独立解耦与差分验证的收益远大于节省约 30 行帧解析代码。

### 备选方案 2：将 Terminal 协议迁移到 `v5.channel.k8s.io`

曾评估过让交互终端直接走 `v5.channel.k8s.io` 的 `tty=true` 模式。但 Kubernetes `v5.channel.k8s.io` 缺少服务端屏幕 `Restore`、对称 `Ping`/`Pong` RTT 测量、多端尺寸所有权仲裁（`claim`/`update`）以及单连接会话复用（`slot`）。硬加这些扩展仍会使其退化为不兼容上游的私有方言，反而损害移动端与刷新重连体验。

### 备选方案 3：采用 ConnectRPC / gRPC（E2B `envd` / Modal 模式）

E2B `envd` 与 Modal 通过 HTTP/2 RPC 与 Protobuf 把管道进程与 PTY 统一为带 PID 重连的 `Process` 服务。该方案适合多语言 SDK 生态，但需要引入 Protobuf 代码生成与 HTTP/2 RPC 栈，与 PenguinHarness 极简单文件宿主引导服务的定位冲突。

### 不作为的代价

继续让 Exec 使用带首帧 JSON 初始化、混排文本与二进制帧且缺少显式 `stdin` 半关闭语义的私有 WebSocket 协议，会不断滋生边界 bug，且无法对照任何外部标准做自动化验证。

## Prior art
[prior-art]: #prior-art

- **Kubernetes KEP-4006（`v5.channel.k8s.io`）**：以 WebSocket 通道复用（`0`–`4`）取代已废弃的 SPDY remotecommand 流，并在经历 `v1`–`v4` 无法在不关闭整条连接的情况下表达单通道 `stdin` EOF 的多年痛点后，专门在 `v5` 引入 `255`（`StreamClose`）。本 RFC 在 Exec 侧原样采纳 `v5.channel.k8s.io`。
- **Docker Engine API（`exec/create` + `exec/start`）**：显式区分 `Tty: false`（带 8 字节多路复用头的 `stdin`/`stdout`/`stderr` 流）与 `Tty: true`（无帧头裸字节流），印证了非交互管道与交互 PTY 在数据面本就需要不同处理模型。
- **E2B `envd`（`process.proto`）与 Modal Sandboxes**：证明了在 AI Agent 负载中清晰区分 `stdout`、`stderr` 与 `pty` 数据事件、并将可重连长任务与短暂执行解耦的价值。
- **Mosh 与 `tmux`**：确立了不稳定网络下的远程交互终端应在服务端维护屏幕状态、对落后客户端进行整屏重绘而非靠 TCP 背压拖死远端进程的原则——这也正是 Terminal 协议 `Restore` 与 RTT 自适应合并的设计基础。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **短命令同步 HTTP 执行（`POST /exec`）**：检查二进制版本或宿主状态等非交互短命令未必需要 WebSocket 升级。是否在流式 Exec 协议之外补充返回 `{stdout, stderr, exitCode}` 的同步 HTTP 端点，留待实际性能分析确认握手开销成为瓶颈后再决定。
- **Exec 运行期带内信号投递**：标准 Kubernetes `v5.channel.k8s.io` 未定义带内信号通道（客户端通过断开连接或在 TTY 下发送 `Ctrl-C` 中断进程）。非交互 Exec 是否需要带外信号投递仍待后续明确。
- **明确非目标**：在 Exec 协议端点上支持 `tty=true` 明确不属于本 RFC 目标；交互式 PTY 会话完全归属 Terminal 协议。

## Future possibilities
[future-possibilities]: #future-possibilities

- **多终端单连接复用**：利用 Terminal 协议既有的 `slot` 字节，将同一浏览器标签页内的全部终端面板复用到单条 WebSocket 连接上。
- **可脱离的后台 Exec 任务**：为必须在弱网/公网完整 TCP 断线后存活的长时非交互进程引入可选 HTTP 资源层（创建返回 `id`、查询状态、显式 `DELETE` 终止）。按流带字节偏移缓冲或落盘输出，使客户端重连附加时沿用同一套 `v5.channel.k8s.io` 线格式无损续读，同时不污染无状态的 Ephemeral Exec 原语。
- **跨实现一致性测试套件**：将 `v5.channel.k8s.io` 与 Exec/Terminal 差分测试语料封装为可复用验证套件，在 CI 中同时对照参考 Kubernetes 实现与 PenguinHarness 运行。

---

## Changes

### v1.0.0

- 初始版本：定义相互解耦的 Exec 协议（`v5.channel.k8s.io`）与 Terminal 协议、两者相反的流控不变量，以及双轴差分验证契约。
