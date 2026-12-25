# @prismshadow/penguin-library-sys

## Overview

L1 system primitives package providing the injectable wall-clock contract {@link Clock}, TLS 1.3 bootstrap credential validation, and the `/api/v1/sys/*` host control module ({@link SysControlModule}) implementing PRFC-0012 Exec (`v5.channel.k8s.io`) and loopback TCP forwarding.

## Boundary

Timekeeping stays isolated on the root entry with no framework dependencies so L1+ domains inject one shared {@link Clock} contract ({@link SystemClock} / {@link SysModule}) without pulling in HTTP or WebSocket runtimes.

Bootstrap credential handling sits on a pure-Node subpath (`./bootstrap`) so the server's pre-bind entry point can read one-shot TLS 1.3 credentials and a Bearer token from `stdin`, enforce PQ-hybrid key exchange and P-384 / ML-DSA-65 leaf certificates, bind HTTPS, and hand a closure-scoped authorizer into the runtime without loading Hono, WebSocket, or business code before the port is bound.

The `/api/v1/sys/*` control plane lives on `./control` as {@link SysControlModule}, contributing HTTP routes (`GET /health`, `POST /promote`) to {@link HttpModule.routes} (`auth: "none"`, `origin: "own"`) and WebSocket endpoints (`WS /spawn` over Kubernetes `v5.channel.k8s.io`, `WS /forward` loopback TCP tunnel) to {@link HttpModule.upgrades} (`auth: "none"`). Rather than reaching into server runtime globals, {@link SysControlModule} consumes the runtime-owned {@link SysControl} capability; when the process was not started with `--bootstrap-stdin`, {@link SysControl} is inactive so no routes are mounted and upgrades under `/api/v1/sys` are refused with `404`.

**Non-goals:** No process logging (owned by `@prismshadow/penguin-library-log`), no timer scheduling or cron persistence (owned by `@prismshadow/penguin-library-session` and `@prismshadow/penguin-library-platform`), no interactive PTY emulation (owned by `@prismshadow/penguin-library-terminal`), no host listener binding or HMR blob store ownership (the server binds HTTPS and wires bare-mode HMR blob routes), and no process-global mutable clock overrides.

## Invariants

### Dependency-injected time source

> Domain services read wall time through an injected {@link Clock} interface rather than a package-global mutable hook, so multiple App trees and test harnesses in one process stay isolated.

Global clock monkey-patching leaks across concurrent module trees and breaks deterministic test isolation.

### Zero upward domain dependencies

> `@prismshadow/penguin-library-sys` imports no other `library/*` package or host runtime module.

Keeping system primitives free of sibling and upward library dependencies prevents circular imports across L1+ domains.

### Fail-closed pre-auth control boundary

> Every `/api/v1/sys/*` HTTP request and WebSocket upgrade rejects any `Origin` header (`403`), enforces a non-empty `Host` authority allowlist (`403`), and validates the closure-scoped Bearer token with constant-time comparison (`401`) without reading cookies.

Because `/api/v1/sys/spawn` holds host command-execution authority, accepting browser origins, wildcard hosts, or session cookies would turn any cross-origin page or browser session into arbitrary command execution.

### Lossless `v5.channel.k8s.io` process framing

> `WS /api/v1/sys/spawn` runs `shell: false`, pauses child output streams under WebSocket backpressure instead of dropping bytes, honors `[255, 0]` `stdin` half-close without emitting server-side channel-`255` frames, and reports both spawn errors and drained exit status on channel `3` before closing `1000`.

Dropping output bytes, skipping pipe drain before status, or emitting non-standard close frames corrupts binary streams and breaks interoperability with Kubernetes `v5.channel.k8s.io` clients (PRFC-0012).
