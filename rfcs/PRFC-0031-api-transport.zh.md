# PRFC-0031 统一 API 控制面传输（`ws`、`stdio`）与大文件数据面旁路

[English](PRFC-0031-api-transport.md)

- Feature Name: `api-transport`
- Start Date: 2026-12-01
- Category: Harness / Runtime
- Related: [PRFC-0029](PRFC-0029-resource-identity.zh.md), [PRFC-0030](PRFC-0030-canonical-api-routing.zh.md)

## Summary
[summary]: #summary

本 RFC 定义在本地进程、浏览器、容器、SSH 管道与双工服务器网格之间承载规范作用域 API（[PRFC-0030](PRFC-0030-canonical-api-routing.zh.md)）的传输架构。系统以一条多路复用的**控制面通道（Control Socket）**统一承载结构化 RPC、SSE 订阅、`List-Watch` 失效事件与交互流，同时支持 **`ws`（WebSocket）** 与 **`stdio`（标准输入输出帧通道）** 两种绑定。为避免大文件传输阻塞控制面或耗尽内存，协议提供**可选的数据面旁路（Optional Data-Plane Bypass）** 专用于大文件流式传输，并在无法直连时自动退化为带背压的穿透 NAT 二进制分块流。

## Motivation
[motivation]: #motivation

### 控制面需同时覆盖有端口网络与无端口环境

Penguin 需要跨越多种连接边界：浏览器连本地接入服务器、多台服务器之间建立双工 WebSocket 网格（`x <-> y`），以及 CLI / 编排器通过 SSH 管道、Docker 容器或 E2B 沙箱拉起无头 L0/L1 服务——在这些场景里额外分配并转发 TCP 端口既脆弱又常常受限。在同一套控制面帧协议下同时支持 **`ws`** 与 **`stdio`**，可让完全相同的 API 既能走网络 `ws`，也能零端口走 `stdio`。

### 大文件直接塞进控制面会拖垮实时交互

如果把数 GB 的文件上传、归档下载或大 Trace 导出直接塞进承载对话 token、心跳与 `WatchEvent` 的控制面 WS / `stdio` 通道，会造成严重的队头阻塞与内存 OOM 风险。将大文件剥离到可选的数据面旁路，既能保证控制面毫秒级响应，又保留完整的 NAT 穿透能力。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 两种控制面绑定，同一套逻辑协议

控制面通道是一条双向多路复用帧通道，提供两种标准绑定：

- **`ws`（WebSocket）**：用于 `Browser <-> Entry Server`（单标签页/客户端复用一条连接）与 `Server <-> Server` 双工网格（`x <-> y`）。建连后双方均可发起带作用域请求，但权限仍由资源属主独立裁决。
- **`stdio`（stdin/stdout 长度前缀帧）**：用于本地子进程、SSH `exec` 管道、容器与气隙沙箱等零端口场景；诊断日志严格输出至 `stderr`，保证 `stdout` 纯净无污染。

在两种绑定之上，控制面统一多路复用四类帧：

1. **请求/响应 RPC 帧**（直接映射 [PRFC-0030](PRFC-0030-canonical-api-routing.zh.md) 规范路由与 `PRFC-0026` 授权凭证）。
2. **流订阅帧**（`subscribe(qid, lastSeq)` / `unsubscribe(qid)` + 有序事件帧 + 带内 `stream_status` 控制帧）。
3. **缓存一致性帧**（`WatchEvent`、`acl_revoked`、`resync_required`）。
4. **双向交互子流**（PTY 终端 / 浏览器操控帧，具备独立流控）。

### 大文件可选数据面旁路

当规范路由涉及大文件传输（超过配置阈值或显式标记为大体积二进制流）时，控制面自动协商传输方式：

1. **直连 HTTP 旁路（可选高速路径，直连可达时启用）**：
   - 调用方先在控制面上完成路径解析与路由级授权。
   - 属主服务器签发一个**短生命周期、绑定单资源与单向动作的传输 Ticket**，返回直连 HTTP 传输描述符。
   - 客户端或接入服务器直接通过原生 HTTP（`Range`、`206 Partial Content`、分片上传、流式管道）满速传输字节流，彻底绕过控制面通道。
2. **背压大块流兜底（默认 NAT 穿透路径，仅 `ws` 或 `stdio` 可用时启用）**：
   - 当直连 HTTP 受限于 NAT、防火墙或纯 `stdio` 隔离环境时，大文件按固定分片（如 `256 KiB`–`1 MiB`）走**低优先级、基于信用窗口背压（Credit-Based Flow Control）的独立二进制数据通道**（或独立数据 WS 连接），与高优先级控制帧严格隔离。
   - 对话 SSE、RPC、心跳与 `acl_revoked` 帧始终抢占大文件分片，确保传输数 GB 文件时控制面延迟依然平稳。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 控制面多路复用与优先级调度

- 每个逻辑流携带 `streamId` 与优先级类别：
  - **高优先级**：心跳、`acl_revoked`、鉴权握手、取消/中止信号。
  - **普通优先级**：结构化 RPC、SSE 事件流、`List-Watch` 事件、交互式终端/UI 帧。
  - **大块优先级（仅兜底通道）**：未启用直连旁路时的分片大文件数据。
- **按流信用窗口背压**：接收方按流发放字节信用额度，防止慢速文件读端或卡顿终端拖垮同一条 `ws` / `stdio` 链路上其他正常流。
- **订阅扇出与 Singleflight**：接入服务器将多个浏览器标签页合并为面向远端属主的单份上游订阅，并在本地扇出。

### 双工对等连接的权限边界

- 服务器 `x` 与 `y` 建立双工 `ws` 或 `stdio` 连接仅完成**传输层对等认证**，**不授予任何隐式应用层权限**。
- 每一条转发请求帧均须携带原始操作者的签名授权凭证与目标规范 Scope；属主服务器在执行操作或签发旁路 Ticket 前独立完成路由级鉴权。

### 旁路传输 Ticket 生命周期

- 旁路传输 Ticket 满足以下约束：
  - **单资源、单方向**：仅绑定单个 `(qid, vers?, method: GET | PUT, byteRange?)`。
  - **短生命周期**：快速过期（秒级至分钟级），且一旦关联 `aclEpoch` 推进即刻作废。
  - **零全量内存缓冲**：收发两端直接在磁盘/存储与 socket 间流式转发，超过内存阈值的载荷永不进入内存缓存。

## Invariants
[invariants]: #invariants

### 控制面语义与传输绑定无关

> `ws` 与 `stdio` 两种绑定对规范路由、流续传与授权提供完全等价的控制面语义。

上层路由、缓存、领域插件与 CLI 仅面向控制面抽象编程而不耦合具体传输方式，使仅通过 SSH `stdio` 管道可达的无头节点与通过 `ws` 互联的网络节点具备同等能力。

### 大文件传输与控制面严格隔离

> 大文件传输 MUST 不得在控制帧、心跳帧或事件流上引发无界内存缓冲或队头阻塞。

无论走可选直连 HTTP 旁路还是走穿 NAT 兜底大块通道，大文件均受显式分片上限与接收方信用窗口约束，且高优先级控制帧始终可抢占大文件分片。

### 传输建连不等价于应用授权

> 节点间已认证的双工 `ws` 或 `stdio` 连接绝不绕过任何资源请求或旁路 Ticket 的属主侧授权校验。

由于双工链路允许双向发起访问（`x <-> y`），坚持逐请求由属主执行应用层权限裁决可彻底防止跨机横向越权。

## Drawbacks
[drawbacks]: #drawbacks

- 在控制面通道中引入按流信用背压与优先级调度，相较朴素 HTTP/1.1 请求实现复杂度更高。
- 可选直连 HTTP 旁路需要可达性探测与对称 NAT / 防火墙下的自动回退处理。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **纯 HTTP 互联（无双工 `ws` / `stdio`）**：NAT 后节点无法接受入站 HTTP，且无端口沙箱与 SSH 管道难以安全暴露 TCP 监听端口。
- **裸 WebSocket 不做大文件旁路与流控**：大工作区文件与归档下载会直接阻塞对话流并耗尽内存。
- **强制要求 HTTP/3 QUIC**：企业代理、部分云环境与 `stdio` 管道无法假定 UDP/QUIC 可用；QUIC 可作为未来可选旁路绑定扩展。

## Prior art
[prior-art]: #prior-art

- **HTTP/2 与 HTTP/3 多路复用**：按流流控窗口与优先级调度以消除队头阻塞。
- **LSP 与 MCP**：成熟的无端口 `stdio` 帧协议，广泛用于子进程与容器通信。
- **S3 Pre-Signed URL 与 Git LFS**：控制面完成鉴权并签发短时数据面直传凭证。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- `stdio` 与 `ws` 二进制帧的具体线格式选型（长度前缀 CBOR vs 极简二进制帧头 + JSON 元数据）。
- 自动启用直连 HTTP 旁路的文件体积阈值与网络探测启发式策略。

## Future possibilities
[future-possibilities]: #future-possibilities

- 扩展更多数据面旁路绑定（如 QUIC / WebTransport，以及同机进程间的 Unix Domain Socket）。
- 跨节点重复传输大文件时的内容寻址分块去重。

---

## Changes

### v1.0.0

- 初始版本
