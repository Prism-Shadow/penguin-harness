# Add TLS 1.3 bootstrap, listener pre-auth gate, and MCP-over-stdio server control

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/sys`, `server`, `cli`
- **PR:** [#2094](https://github.com/Prism-Shadow/penguin-harness/pull/2094)

[中文版](2026-12-25-sys-tls-bootstrap.zh.md)

Added pure-Node TLS 1.3 + PQ-KEX bootstrap validation and a closure-scoped pre-auth authorizer to `@prismshadow/penguin-library-sys/bootstrap`, wired `--bootstrap-stdin` HTTPS binding and fail-closed HTTP/WebSocket pre-auth enforcement with Node IPC bind notification into `@prismshadow/penguin-server`, and added `penguin server stdio` using `@modelcontextprotocol/server` over stdio for extensible, zero-polling detached server startup.

## Details

- Added `@prismshadow/penguin-library-sys/bootstrap` with one-shot `stdin` credential loading, ECDSA P-384 / ML-DSA-65 certificate allowlisting, TLS 1.3 PQ-hybrid key-exchange options, and a closure-scoped pre-auth authorizer enforcing `Origin` rejection, `Host` allowlisting, and constant-time `X-Penguin-Bootstrap` header checks with zero framework dependencies.
- Wired optional TLS 1.3 listener binding and fail-closed HTTP + WebSocket `upgrade` pre-auth gating into `packages/server/src/hmr/listener.ts`, lazy `--bootstrap-stdin` parsing and immediate post-bind Node IPC reporting in `packages/server/src/index.ts`, and `https://` startup logging in `packages/server/src/boot.ts`.
- Added `penguin server --bootstrap-stdin` and `penguin server stdio` (`@modelcontextprotocol/server` `McpServer` + `StdioServerTransport`) in `packages/cli` exposing `server_start` (detached launch with anonymous stdin bootstrap pipe and instant IPC bind return), `server_status`, and `server_stop`.
