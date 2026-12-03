# PRFC-0031 Unified API Control Transport (`ws`, `stdio`) and Large-File Data-Plane Bypass

[中文版](PRFC-0031-api-transport.zh.md)

- Feature Name: `api-transport`
- Start Date: 2026-12-01
- Category: Harness / Runtime
- Related: [PRFC-0029](PRFC-0029-resource-identity.md), [PRFC-0030](PRFC-0030-canonical-api-routing.md)

## Summary
[summary]: #summary

This RFC defines the transport architecture carrying Penguin's canonical scoped API ([PRFC-0030](PRFC-0030-canonical-api-routing.md)) across local processes, browsers, containers, SSH tunnels, and duplex server meshes. A single multiplexed **control socket** — supporting both **`ws`** (WebSocket) and **`stdio`** (standard input/output framing) — carries structured RPCs, SSE subscriptions, `List-Watch` invalidations, and interactive sessions. To prevent large payloads from causing head-of-line blocking or memory exhaustion on the control socket, the transport provides an **optional data-plane bypass** dedicated to streaming large files, with a NAT-friendly flow-controlled binary stream fallback when direct HTTP connectivity is unavailable.

## Motivation
[motivation]: #motivation

### Control traffic spans environments with and without TCP ports

Penguin connects across diverse boundaries: browsers talking to an entry server, peer servers connected in a duplex WebSocket mesh (`x <-> y`), and CLIs or orchestrators spawning headless L0/L1 servers over SSH pipes, Docker containers, or E2B sandboxes where allocating and forwarding extra TCP ports is fragile or forbidden. Supporting both **`ws`** and **`stdio`** under one control-socket framing protocol lets the exact same API surface run portlessly over `stdio` or networked over `ws`.

### Large files destroy control-socket responsiveness

Multiplexing multi-gigabyte file uploads, archive downloads, or trace exports directly onto the same JSON/control WebSocket or `stdio` channel that carries chat tokens, heartbeats, and `WatchEvent` invalidations causes severe head-of-line blocking and OOM risk. Separating bulk transfer onto an optional data-plane bypass preserves millisecond control-plane responsiveness while maintaining full NAT traversal compatibility.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Two control-socket bindings, one logical protocol

The control socket is a bidirectional, multiplexed frame channel with two standard bindings:

- **`ws` (WebSocket)**: used for `Browser <-> Entry Server` (one multiplexed socket per tab/client) and `Server <-> Server` duplex peer meshes (`x <-> y`). Once connected, either peer may initiate scoped requests subject to owner-side authorization.
- **`stdio` (length-prefixed framing over stdin/stdout)**: used for local subprocesses, SSH `exec` pipes, containers, and air-gapped sandboxes where no listening TCP port is needed. Diagnostic logs write exclusively to `stderr` so `stdout` remains a clean binary/frame channel.

Over either binding, the control socket multiplexes:

1. **Request/Response RPC frames** (mapping cleanly to [PRFC-0030](PRFC-0030-canonical-api-routing.md) canonical routes and `PRFC-0026` credentials).
2. **Stream subscription frames** (`subscribe(qid, lastSeq)` / `unsubscribe(qid)` + ordered event frames + in-band `stream_status` frames).
3. **Cache coherence frames** (`WatchEvent`, `acl_revoked`, `resync_required`).
4. **Interactive bidirectional sub-streams** (PTY terminal / browser control frames with independent flow control).

### Optional data-plane bypass for large files

When a canonical route transfers a large file (above a configurable size threshold or explicitly flagged as bulk binary), the control plane negotiates the transfer mode automatically:

1. **Direct HTTP bypass (optional fast path, when direct reachability exists)**:
   - The caller completes route resolution and authorization on the control socket.
   - The owning server mints a **short-lived, single-resource, action-bound transfer ticket** tied to the caller's authorization grant and returns a direct HTTP transfer descriptor.
   - The client (or entry server) streams bytes directly over native HTTP (`Range`, `206 Partial Content`, chunked upload, OS `stream.pipeline`) at full line rate, completely bypassing the control socket.
2. **Flow-controlled bulk fallback (default NAT-traversal path, when only `ws` or `stdio` is available)**:
   - When direct HTTP is blocked by NAT, firewall, or `stdio`-only confinement, the large file streams in bounded binary chunks (for example `256 KiB`–`1 MiB`) on a **low-priority, credit-based flow-controlled bulk channel** (or a separate bulk WebSocket connection) strictly isolated from high-priority control frames.
   - Chat SSE, RPCs, heartbeats, and `acl_revoked` frames preempt bulk chunks so control latency stays flat even during multi-gigabyte transfers.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Control-socket multiplexing and priorities

- Every logical exchange carries a stream identifier (`streamId`) and a priority class:
  - **High**: heartbeats, `acl_revoked`, auth handshakes, cancellation/abort.
  - **Normal**: structured RPCs, SSE event streams, `List-Watch` events, interactive terminal/UI frames.
  - **Bulk (fallback only)**: chunked large-file data when no direct bypass is used.
- **Per-stream credit-based flow control**: receivers grant explicit byte credits per stream so a slow file reader or stalled terminal consumer cannot stall unrelated streams on the same `ws` or `stdio` link.
- **Stream fan-out and singleflight**: an entry server terminates multiple browser tabs onto one upstream peer subscription per `(qid, isolationKey)` and fans out incoming frames locally.

### Duplex peer authorization boundary

- Establishing a duplex `ws` or `stdio` link between servers `x` and `y` authenticates the **transport peer** only; it grants **zero implicit application permissions**.
- Every forwarded request frame carries the originating actor's signed grant/token and target canonical scope. The owning server evaluates route-level authorization independently before executing or minting any bypass transfer ticket.

### Bypass ticket lifecycle

- A bypass transfer ticket is:
  - **Single-resource & single-direction**: bound to one `(qid, vers?, method: GET | PUT, byteRange?)`.
  - **Short-lived**: expires quickly (e.g. seconds to minutes) and is invalidated immediately if `aclEpoch` advances.
  - **Zero full-buffering**: both sender and receiver stream directly between disk/store and socket; payloads exceeding the memory threshold never enter in-memory caches.

## Invariants
[invariants]: #invariants

### Transport equivalence for control semantics

> The `ws` and `stdio` bindings expose identical control-socket semantics for canonical routing, stream resumption, and authorization.

Higher layers (routing, caching, domain plugins, and CLIs) depend on the control-socket abstraction rather than transport specifics. A headless server reachable only over an SSH `stdio` pipe supports the same scoped API and event streaming as a networked peer over `ws`.

### Control-plane isolation from bulk transfers

> Large-file transfers MUST never cause unbounded memory buffering or head-of-line blocking on control, heartbeat, or event-stream frames.

Whether transferred over an optional direct HTTP bypass or over the NAT-friendly bulk fallback channel, large files remain bounded by explicit chunk sizes and receiver credits, and control/high-priority frames always preempt bulk data.

### Transport link does not imply application trust

> An authenticated duplex `ws` or `stdio` connection between peers never bypasses owner-side authorization for any resource request or bypass transfer ticket.

Because duplex links allow bidirectional initiation (`x <-> y`), keeping application authorization per-request and owner-enforced prevents lateral privilege escalation across connected machines.

## Drawbacks
[drawbacks]: #drawbacks

- Implementing credit-based flow control and priority scheduling on the control socket adds framing complexity compared to plain HTTP/1.1 requests.
- Supporting an optional direct HTTP bypass requires reachability probing and fallback handling when peers sit behind symmetric NAT or restrictive firewalls.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **HTTP-only peer links (no duplex `ws` / `stdio`)**: rejected because peers behind NAT cannot accept inbound HTTP connections, and portless sandboxes/SSH pipes cannot expose TCP listeners cleanly.
- **Raw WebSocket without large-file bypass or flow control**: rejected because large workspace files and archive exports would stall chat streaming and exhaust server memory.
- **Mandating HTTP/3 QUIC for every peer link**: rejected as a baseline requirement because Node/enterprise proxy environments and `stdio` pipes cannot assume UDP/QUIC availability; QUIC may still be added as a future bypass binding.

## Prior art
[prior-art]: #prior-art

- **HTTP/2 & HTTP/3 stream multiplexing**: per-stream flow control windows and priority scheduling to avoid head-of-line blocking.
- **Language Server Protocol (LSP) & Model Context Protocol (MCP)**: clean `stdio` framing for portless subprocess and container transports.
- **S3 Pre-Signed URLs / Git LFS**: control-plane authorization minting short-lived direct data-plane transfer tickets.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Exact wire encoding for `stdio` and `ws` binary frames (length-prefixed CBOR vs minimal binary header + JSON metadata).
- Threshold size and heuristic for automatically preferring direct HTTP bypass over the bulk fallback stream.

## Future possibilities
[future-possibilities]: #future-possibilities

- Additional data-plane bypass bindings (such as QUIC/WebTransport or Unix domain sockets for co-located local processes).
- Content-addressed chunk deduplication across repeated large-file transfers between peers.

---

## Changes

### v1.0.0

- Initial version
