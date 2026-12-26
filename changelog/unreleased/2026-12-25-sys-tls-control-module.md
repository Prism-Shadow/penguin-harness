# Add TLS 1.3 bootstrap and /api/v1/sys/* control module in library/sys

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/sys`, `server`
- **PR:** [#2094](https://github.com/Prism-Shadow/penguin-harness/pull/2094)

[中文版](2026-12-25-sys-tls-control-module.zh.md)

Added pure-Node TLS 1.3 bootstrap validation and the `/api/v1/sys/*` HTTP and WebSocket control module (`SysControlModule`) to `@prismshadow/penguin-library-sys`, and wired `--bootstrap-stdin` / `--bare` single-port TLS binding and in-place promotion into `@prismshadow/penguin-server` through `HttpModule.routes` and `HttpModule.upgrades`.

## Details

- Added `@prismshadow/penguin-library-sys/bootstrap` with one-shot `stdin` credential loading, ECDSA P-384 / ML-DSA-65 certificate allowlisting, TLS 1.3 PQ-hybrid key-exchange options, and a closure-scoped pre-auth authorizer enforcing `Origin` rejection, `Host` allowlisting, and constant-time Bearer token checks.
- Added `@prismshadow/penguin-library-sys/control` declaring `SysControl` and `SysControlModule`, contributing `/api/v1/sys` HTTP routes (`GET /health`, `POST /promote`) to `HttpModule.routes` (`origin: "own"`) and WebSocket endpoints (`WS /spawn` over Kubernetes `v5.channel.k8s.io` and `WS /forward` loopback TCP tunneling) to `HttpModule.upgrades`.
- Wired optional TLS 1.3 listener binding into `packages/server/src/hmr/listener.ts`, lazy `--bootstrap-stdin` / `--bare` parsing in `packages/server/src/index.ts`, `RuntimeSysControl` and `SysControlModule` in `packages/server/src/platform.ts`, and single-flight in-place `--bare` to Full Mode promotion in `packages/server/src/boot.ts`.
