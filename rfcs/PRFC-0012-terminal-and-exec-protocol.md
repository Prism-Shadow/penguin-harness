# PRFC-0012 Terminal & Exec Protocol

[中文版](PRFC-0012-terminal-and-exec-protocol.zh.md)

- Feature Name: `terminal-and-exec-protocol`
- Start Date: 2026-12-10
- Category: Harness / Runtime

## Summary
[summary]: #summary

PenguinHarness splits remote process interaction into two independent wire protocols rather than forcing piped command execution and interactive terminals onto one format. The **Exec Protocol** strictly implements Kubernetes `v5.channel.k8s.io` over WebSocket for lossless, binary-safe, `stdout`/`stderr`-separated process execution. The **Terminal Protocol** pairs an HTTP JSON control plane with a dedicated 2-byte-framed binary WebSocket stream for stateful pseudo-terminal (PTY) sessions with server-side screen emulation, RTT-adaptive coalescing, and lagging-viewer `Restore`. Keeping the two wire protocols decoupled prevents interactive-UI concerns from leaking into low-level host execution while enabling two-axis differential verification: testing the Exec Protocol against mature Kubernetes implementations as an external oracle, and asserting observable process equivalence between Exec and Terminal where their domains overlap.

## Motivation
[motivation]: #motivation

Remote host control and interactive user shells both run OS processes over a network connection, which frequently tempts systems to either invent an ad-hoc WebSocket protocol for command execution or force non-interactive commands through a PTY stream. Both shortcuts fail under real workloads:

1. **Ad-hoc execution protocols drift and accumulate subtle edge-case bugs.** Custom mixtures of text JSON control messages and binary stream chunks routinely get half-close (`stdin` EOF without closing the socket), stream draining before exit status, non-UTF-8 binary payloads, and error reporting wrong — and because the protocol is bespoke, there is no independent reference implementation to test against.
2. **Pipe execution and interactive PTYs have opposite flow-control requirements.** A piped command (installing packages, streaming archives, collecting structured `stdout` separately from `stderr`) must never drop a byte and must backpressure the child process when the consumer slows down. An interactive PTY attached to a browser or mobile client must never stall a remote build because one viewer's radio link drops packets; instead, the server absorbs every byte into a screen emulator and resyncs lagging viewers with a full-screen repaint.
3. **Coupling low-level host execution to interactive terminal framing creates unnecessary blast radius.** Host bootstrap and minimal control-plane surfaces need a tiny, stateless execution primitive with zero dependency on terminal emulators, multi-viewer resize arbitration, or UI-driven frame extensions.

Separating the two protocols — adopting an established standard for Exec and keeping a purpose-built stateful protocol for Terminal — eliminates bespoke protocol design while letting each layer optimize for its true workload.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

PenguinHarness models remote process interaction through two distinct protocol surfaces:

### 1. The Exec Protocol (Stateless Pipe Execution)

Use the **Exec Protocol** when the caller needs a raw OS process with clean POSIX pipe semantics:

- `stdout` and `stderr` stay strictly separated on independent channels.
- Bytes flow verbatim without PTY line-discipline rewriting (`\n` is never turned into `\r\n`) or UTF-8 assumptions — arbitrary binary streams such as compressed archives pass through untouched.
- Closing `stdin` sends an explicit half-close signal so filter processes (such as `cat`, `tar -xf -`, or `wc -c`) observe EOF and finish cleanly while `stdout`, `stderr`, and the final exit status continue draining over the same socket.
- If the client disconnects early, the server terminates the child process; there is no detached session state to garbage-collect.

On the wire, the Exec Protocol speaks standard **Kubernetes `v5.channel.k8s.io`** over [RFC 6455](https://datatracker.ietf.org/doc/html/rfc6455) WebSocket. A client connects with `Sec-WebSocket-Protocol: v5.channel.k8s.io`, passes the command vector and stream flags in the upgrade query string, streams binary frames prefixed by a single channel byte (`0` stdin, `1` stdout, `2` stderr, `3` status, `4` resize, `255` close), and receives a structured exit status before the socket closes cleanly.

### 2. The Terminal Protocol (Stateful Interactive PTY)

Use the **Terminal Protocol** when a human viewer or an agent interacts with a persistent shell or terminal UI:

- **Control plane over HTTP JSON**: creating, listing, re-filing, and killing sessions, plus non-rendering `capture` (plain-text screen snapshot) and `keys` (symbolic keystrokes such as `Enter` or `C-c`) so headless callers and agents can inspect and drive a terminal without rendering ANSI.
- **Data plane over binary WebSocket**: a 2-byte header (`opcode`, `slot`) carries raw PTY output and keyboard input alongside terminal-specific controls — `Resize` with multi-viewer ownership (`claim` vs `update`), `Restore` full-screen repaints on attach or lag recovery, `Exit` metadata (`exitCode`, `signal`), and symmetric `Ping`/`Pong` probes whose round-trip samples size the output coalescing window and per-viewer lag bound.
- Disconnecting a WebSocket detaches only that viewer; the PTY session continues running until explicitly killed or the process exits.

### 3. Two-Axis Differential Verification

Decoupling the wire formats does not mean the two implementations live in separate universes. Their correctness rests on two complementary verification contracts:

1. **Exec vs. Kubernetes Oracle**: Because the Exec Protocol conforms to `v5.channel.k8s.io`, unmodified Kubernetes WebSocket exec clients and reference servers act as an external oracle. The same corpus of commands (binary `stdin` with half-close, concurrent `stdout`/`stderr`, non-zero exit codes, signal termination, spawn failures, stream flag combinations) can be run differentially against both a reference Kubernetes implementation and PenguinHarness's Exec endpoint.
2. **Exec vs. Terminal Equivalence**: For deterministic plain-text commands that do not inspect TTY state, running a command through Exec and through Terminal must agree on normalized output and normalized exit status — while explicitly asserting their deliberate divergences (stream separation, binary transparency, backpressure, and disconnect lifecycle).

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Exec Protocol (`v5.channel.k8s.io`)

#### Handshake and Upgrade Parameters

An Exec connection upgrades over WebSocket with the required subprotocol `v5.channel.k8s.io`. Upgrade requests that do not offer `v5.channel.k8s.io` are rejected before upgrade with HTTP `400`.

Execution parameters are supplied via the upgrade URL query string rather than an in-band initialization frame:

| Parameter | Required | Semantics |
| --- | --- | --- |
| `command` | Yes (1+) | Repeated parameter forming `argv` (`command[0]` is executable, executed directly without a shell). |
| `stdin` | No | Boolean (`true`/`1`/`false`/`0`, default `false`). Opens channel `0` piped to child `stdin`; when `false`, child `stdin` is detached. |
| `stdout` | No | Boolean (default `false`). Opens channel `1` piped from child `stdout`. |
| `stderr` | No | Boolean (default `false`). Opens channel `2` piped from child `stderr`. |
| `tty` | No | Boolean (default `false`). The Exec Protocol does not allocate PTYs; `tty=true` is rejected with HTTP `400`. |
| `cwd` | No | Optional PenguinHarness extension specifying the child working directory. Ignored when omitted. |
| `env` | No | Optional repeated `KEY=VALUE` extension merged onto the child environment after stripping sensitive server-internal credentials. Ignored when omitted. |

Consistent with Kubernetes exec validation, at least one of `stdin`, `stdout`, or `stderr` must be `true`; otherwise the upgrade is rejected with HTTP `400`. When `cwd` and `env` are omitted, the upgrade request is syntactically and semantically identical to a standard Kubernetes `v5.channel.k8s.io` exec request.

#### Binary Channel Framing

All data-plane messages are WebSocket binary frames whose first byte identifies the channel:

| Byte | Channel | Direction | Payload |
| --- | --- | --- | --- |
| `0` (`0x00`) | `StreamStdIn` | Client -> Server | Raw `stdin` bytes. Empty payloads (`length === 1`) are no-ops. |
| `1` (`0x01`) | `StreamStdOut` | Server -> Client | Raw `stdout` bytes. Never emitted for empty chunks. |
| `2` (`0x02`) | `StreamStdErr` | Server -> Client | Raw `stderr` bytes. Never emitted for empty chunks. |
| `3` (`0x03`) | `StreamErr` | Server -> Client | UTF-8 JSON Kubernetes `Status` object conveying final exit or spawn error. |
| `4` (`0x04`) | `StreamResize` | Client -> Server | Ignored when `tty=false`. |
| `255` (`0xFF`) | `StreamClose` | Client -> Server | Exactly 2 bytes: `[255, targetChannel]`. Signals per-channel EOF (e.g., `[255, 0]` for `stdin`) without tearing down the socket. |

#### Stream Lifecycle, Half-Close, and Status Encoding

- **Client half-close**: Sending `[255, 0]` closes the child's `stdin` cleanly (`EOF`). Subsequent `StreamStdIn` frames after half-close are silently ignored.
- **Server stream completion and final status**: The server does **not** emit channel-`255` frames to clients (matching upstream Kubernetes `client-go`, whose demux loop treats server-sent `255` as an unknown stream). Only after both output streams have drained and the child process has exited does the server emit the `Status` frame on channel `3`, followed by a clean WebSocket close (`1000`), which delivers EOF to all client stream readers:
  - Exit code `0`: `{"metadata":{},"status":"Success"}`.
  - Non-zero exit code `N` (or signal termination mapped via POSIX convention to `128 + signum`): `status: "Failure"`, `reason: "NonZeroExitCode"`, and `details.causes` containing an entry with `"reason": "ExitCode"` and `"message": "<N>"`. (Note that in Kubernetes `StatusCause`, the JSON field name is `"reason"`, matching the upstream `metav1.Status` schema.)
  - Synchronous or asynchronous spawn error (e.g., `ENOENT`): `status: "Failure"` with an explanatory `message`, followed by close `1000`, so clients surface the structured channel-3 error rather than an opaque transport drop.
- **Backpressure**: When outbound WebSocket buffering exceeds the high-water threshold, the server pauses the corresponding child output stream and resumes it once the socket drains below the low-water mark. No byte is dropped.
- **Transport keepalive (RFC 6455 Ping/Pong)**: Long-running commands often have quiet periods (such as remote downloads or builds) that trigger NAT or proxy idle timeouts, and unstable links frequently leave half-open TCP sockets. The Exec server emits standard [RFC 6455](https://datatracker.ietf.org/doc/html/rfc6455) WebSocket `Ping` control frames and terminates unresponsive sockets when `Pong` frames stop arriving. Because control frames sit beneath the subprotocol layer, they traverse NATs and detect dead peers with zero deviation from `v5.channel.k8s.io` (unlike the Terminal Protocol, which uses application-level `Ping`/`Pong` frames to carry timestamps for RTT-driven coalescing).
- **Premature disconnect and flaky-network boundary**: Ephemeral Exec intentionally binds process lifetime to the WebSocket: if the client closes or loses the connection before the process exits (including after a failed keepalive), the server destroys `stdin` and sends `SIGTERM` to the child process so flaky networks cannot accumulate orphan processes. Consequently, a single Ephemeral Exec socket cannot survive a full TCP drop mid-command without violating Exec's lossless-output guarantee (reconnecting without a server-side buffer and replay cursor would lose bytes). Callers running long, non-idempotent work over unreliable links must either structure steps to be idempotent/checkpointed, use the Terminal Protocol when interactive durability (`detach`/`reattach`) is sufficient, or layer a Detachable Exec resource on top (see [Future possibilities](#future-possibilities)).

### Terminal Protocol

#### Control Plane and Data Plane Split

The Terminal Protocol separates session management from byte streaming:

- **HTTP JSON control plane**: owns creation, listing, metadata inspection, session association, termination, plain-text screen `capture`, and symbolic `keys` injection.
- **Binary WebSocket data plane**: carries frames with a fixed 2-byte header `[opcode, slot, ...payload]`, where `slot` reserves single-socket multiplexing across sessions:
  - `Output` (`0x01`, Server -> Client): raw UTF-8 PTY output bytes.
  - `Input` (`0x02`, Client -> Server): raw keyboard or paste bytes.
  - `Resize` (`0x03`, Client -> Server): JSON viewport geometry `{cols, rows, intent}` where `intent` is `"claim"` (take size ownership) or `"update"` (apply only if already owner).
  - `Restore` (`0x05`, Server -> Client): self-contained ANSI screen-replay stream emitted once on attach and again after lagging-viewer recovery.
  - `Exit` (`0x06`, Server -> Client): JSON `{exitCode, signal}` emitted when the PTY process exits.
  - `Ping` (`0x07`) and `Pong` (`0x08`, Bidirectional): symmetric liveness and round-trip measurement probes echoing the prober's timestamp payload verbatim.

#### Attach Sequence, Backpressure, and Detach

- **Lossless attach**: On connection, the server applies optional initial viewport geometry, subscribes to live PTY output into a temporary buffer, emits one `Restore` snapshot from its headless emulator, flushes buffered output, and switches to coalesced live streaming.
- **Non-blocking backpressure**: Because stalling a PTY stalls the remote workload for every viewer, a slow viewer never pauses the child process. Once a viewer's in-flight output exceeds its link-derived lag bound, live `Output` frames are skipped for that viewer while the server's emulator continues consuming every byte from the PTY; once the viewer's socket drains below the low-water threshold, one fresh `Restore` frame repaints its screen and live streaming resumes.
- **Detach vs. kill**: Closing a viewer WebSocket unsubscribes only that viewer; the PTY process survives until it exits naturally or is terminated through the HTTP control plane.

### Differential Equivalence and Divergence Contract

The table below defines what cross-protocol differential tests must assert as **equivalent** versus **deliberately divergent**:

| Dimension | Exec Protocol | Terminal Protocol | Cross-Protocol Assertion |
| --- | --- | --- | --- |
| **Normalized exit status** | Channel `3` `Success` (`0`) or `ExitCode` (`N`, signals as `128 + signum`) | `Exit` frame `{exitCode, signal}` mapped via `exitCode ?? (128 + signum)` | **Must be equal** for the same command and termination cause. |
| **Deterministic plain-text `stdout`** | Exact bytes on channel `1` | `Output`/`Restore` or `capture` after ANSI stripping and `\r\n -> \n` normalization | **Must be equal** for commands that do not branch on `isatty()`. |
| **Interactive input -> exit** | `StreamStdIn` + `[255, 0]` EOF | `Input` / `keys` + interactive terminator | **Must produce equal** business output and exit status. |
| **`stdout` vs. `stderr`** | Strictly separated (`1` vs. `2`) | Merged by kernel PTY | **Must diverge** (assert separation in Exec). |
| **Binary payload integrity** | Byte-exact (NUL, non-UTF-8, raw `\n`) | Kernel PTY line discipline and UTF-8 ANSI emulation | **Must diverge** (assert byte-exactness in Exec). |
| **Slow consumer handling** | Backpressure pauses child; zero bytes dropped | Child never paused; slow viewer skips frames and recovers via `Restore` | **Must diverge** (assert each flow-control invariant). |
| **Socket disconnect** | Terminates child (`SIGTERM`) | Detaches viewer; session persists | **Must diverge** (assert cleanup vs. persistence). |

## Invariants
[invariants]: #invariants

### Protocol Independence

> The Exec Protocol and the Terminal Protocol share no wire framing, WebSocket subprotocol, or runtime session state.

Each protocol defines its own framing, handshake, and lifecycle rules without importing or extending the other's wire format. If the two protocols were coupled at the wire layer, browser- and mobile-driven changes to the Terminal Protocol (such as screen restoration, RTT probes, or multi-terminal slot multiplexing) would risk destabilizing low-level host execution, and strict conformance to external Kubernetes clients would be lost.

### Opposing Flow-Control Guarantee

> The Exec Protocol never drops output bytes and applies backpressure to the child process, whereas the Terminal Protocol never blocks the child process on a slow viewer and recovers lagging viewers with a `Restore` snapshot.

Exec prioritizes byte-exact reliability for programmatic consumers and pipelines; Terminal prioritizes interactive responsiveness and workload continuity across mobile and multi-viewer links. Violating either side breaks the defining guarantee of that surface: dropping bytes corrupts piped binaries and logs, while backpressuring a PTY lets one backgrounded browser tab freeze a remote build.

### Strict v5.channel.k8s.io Conformance

> When invoked using only standard Kubernetes exec query parameters, the Exec Protocol is wire-indistinguishable from a Kubernetes `v5.channel.k8s.io` server.

Subprotocol negotiation, single-byte channel prefixes (`0`, `1`, `2`, `3`, `4`, `255`), 2-byte `[255, channel]` close frames, and `metav1.Status` JSON payloads on channel `3` (including `"reason": "ExitCode"`) match the Kubernetes KEP-4006 specification without proprietary framing deviations. Breaking this invariant forfeits unmodified Kubernetes clients and reference servers as an independent differential-testing oracle.

### Observable Process Equivalence

> For deterministic commands that write plain text to `stdout` without inspecting TTY state, the Exec Protocol and the Terminal Protocol agree on normalized output and normalized exit status.

Although their wire formats and session lifecycles are intentionally separate, both protocols execute OS processes on the host and must preserve consistent process semantics where their domains overlap. Breaking this invariant indicates environment, argument-passing, signal-mapping, or stream-draining bugs in one of the two executors.

## Drawbacks
[drawbacks]: #drawbacks

1. **Two wire codecs to maintain.** Clients that consume both low-level host execution and interactive terminals must support both 1-byte `v5.channel.k8s.io` frames and 2-byte Terminal frames. In practice, the `v5.channel.k8s.io` codec is small (tens of lines), making this overhead modest.
2. **Verbose Kubernetes status schema.** Strict `v5.channel.k8s.io` conformance requires encoding exit codes inside Kubernetes `metav1.Status` JSON (`details.causes[0].reason === "ExitCode"`) and folding signal termination into POSIX `128 + signum` codes rather than returning a compact `{exitCode, signal}` object.
3. **Host-specific extensions (`cwd`, `env`) lie outside Kubernetes pod exec.** Callers that rely on `cwd` or `env` query parameters cannot send those exact query strings to an upstream Kubernetes apiserver without wrapping the command (e.g., via `env` or `sh -c`).
4. **No mid-flight survival across full TCP drops in Ephemeral Exec.** Binding process lifetime to the WebSocket prevents orphan leaks and keeps the bare execution layer stateless, but a genuine network hand-off (beyond NAT idle timeouts mitigated by RFC 6455 keepalive) aborts long-running non-idempotent commands. Lossless survival across transport drops requires a stateful server-side buffer and replay cursor rather than a simple kill-delay grace window.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### Alternative 1: Unify Exec and Terminal onto the 2-byte Terminal frame format

We considered reusing the Terminal Protocol's 2-byte `[opcode, slot]` codec for Exec by adding `Stderr` and `Close` opcodes. While this eliminates a second small codec and avoids `metav1.Status` boilerplate, it couples bare host execution to the Terminal Protocol's wire evolution and gives up external oracle testing against Kubernetes implementations. The decoupling and differential-testing benefits of keeping `v5.channel.k8s.io` independent outweigh saving ~30 lines of framing code.

### Alternative 2: Migrate the Terminal Protocol to `v5.channel.k8s.io`

We considered making interactive terminals speak `v5.channel.k8s.io` with `tty=true`. However, Kubernetes `v5.channel.k8s.io` lacks server-side screen `Restore`, symmetric `Ping`/`Pong` RTT estimation, multi-viewer resize ownership (`claim`/`update`), and single-socket session multiplexing (`slot`). Adding those extensions would turn it into a non-standard dialect that breaks Kubernetes interoperability anyway while degrading mobile and reload fidelity.

### Alternative 3: Adopt ConnectRPC / gRPC (E2B `envd` / Modal model)

E2B `envd` and Modal unify piped processes and PTYs under an HTTP/2 RPC `Process` service with protobuf schemas and PID-based detach/reattach. While clean for multi-language SDK ecosystems, it requires protobuf code generation and an HTTP/2 RPC stack that contradicts the minimal, single-bundle footprint of PenguinHarness's bare host server.

### Cost of Doing Nothing

Leaving Exec on an ad-hoc WebSocket protocol with an initial JSON message, mixed binary/text frames, and no explicit `stdin` half-close contract invites recurring protocol bugs and prevents automated verification against any external standard.

## Prior art
[prior-art]: #prior-art

- **Kubernetes KEP-4006 (`v5.channel.k8s.io`)**: Replaced legacy SPDY remotecommand streams with WebSocket multiplexing (`0`–`4`) and specifically introduced `v5` (`255` `StreamClose`) after years of operational pain where `v1`–`v4` could not express per-channel `stdin` EOF without closing the entire WebSocket. This RFC adopts `v5.channel.k8s.io` verbatim for Exec.
- **Docker Engine API (`exec/create` + `exec/start`)**: Explicitly separates `Tty: false` (8-byte multiplexed binary headers for `stdin`/`stdout`/`stderr`) from `Tty: true` (unframed raw byte stream), confirming that non-interactive pipes and interactive PTYs require distinct data-plane handling.
- **E2B `envd` (`process.proto`) and Modal Sandboxes**: Demonstrate the value of separating `stdout`, `stderr`, and `pty` data events cleanly for AI agent workloads and of treating attachable long-running processes distinctly from ephemeral runs.
- **Mosh and `tmux`**: Establish the principle that interactive remote terminals over unstable links must maintain server-side terminal state and repaint lagging clients rather than stalling the remote process via TCP backpressure — the exact principle behind the Terminal Protocol's `Restore` and RTT-adaptive coalescing.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Unary short-command exec (`POST /exec`)**: Short, non-interactive probe commands (such as checking binary versions or host state) do not strictly need a WebSocket upgrade. Whether a companion unary HTTP endpoint returning `{stdout, stderr, exitCode}` should sit alongside the streaming Exec Protocol is left out of scope until profiling shows WebSocket upgrade latency matters for host operations.
- **Signal delivery during active Exec**: Standard Kubernetes `v5.channel.k8s.io` does not define an in-band signal channel (clients interrupt processes by closing the socket or sending `Ctrl-C` in TTY mode). Whether out-of-band signal delivery is ever needed for non-interactive Exec remains open.
- **Explicit non-goal**: Supporting `tty=true` on the Exec Protocol endpoint is an explicit non-goal of this RFC; interactive PTY sessions belong exclusively to the Terminal Protocol.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Multi-terminal socket multiplexing**: Using the Terminal Protocol's existing `slot` byte to multiplex all terminal panes of a browser tab over a single WebSocket connection.
- **Detachable background Exec jobs**: Introducing an optional HTTP resource layer (`create` -> `id`, status inspection, explicit `DELETE` to kill) for long-running non-interactive processes that must survive full TCP drops over flaky WAN links. Output is buffered or spooled per stream with byte offsets so clients can reattach over the same `v5.channel.k8s.io` wire format without dropping bytes or mixing durability state into stateless Ephemeral Exec.
- **Cross-implementation conformance suite**: Packaging the `v5.channel.k8s.io` and Exec-vs-Terminal differential test corpus as a reusable verification harness run in CI against both a reference Kubernetes implementation and PenguinHarness.

---

## Changes

### v1.0.0

- Initial version defining the decoupled Exec Protocol (`v5.channel.k8s.io`) and Terminal Protocol, their opposing flow-control invariants, and the two-axis differential verification contract.
