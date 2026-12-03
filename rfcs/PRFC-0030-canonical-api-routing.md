# PRFC-0030 Canonical Scoped API Routing, Caching, and Offline Semantics

[中文版](PRFC-0030-canonical-api-routing.zh.md)

- Feature Name: `canonical-api-routing`
- Start Date: 2026-12-01
- Category: Harness / Runtime
- Related: [PRFC-0029](PRFC-0029-resource-identity.md), [PRFC-0031](PRFC-0031-api-transport.md)

## Summary
[summary]: #summary

This RFC defines the canonical scoped HTTP API path shape (`/api/scope/<scope>/res/<res>/<subpaths>`) for addressing resources across single-node and multi-node Penguin deployments. It specifies how five distinct payload semantics — structured HTTP APIs, immutable static assets, large files, ordered SSE event streams, and interactive WebSocket streams — behave under one unified routing surface, how route-level authorization integrates with caching and offline resilience, and establishes the default cache isolation posture (blocking direct cross-user data leaks while treating side-channel isolation as an opt-in configuration).

## Motivation
[motivation]: #motivation

### Ad-hoc URL shapes couple domains and frontends to fixed hierarchies

Today more than a hundred endpoints hard-code `/api/projects/:projectId/...` even when the underlying domain (such as models, schedules, storage, or workbenches) can operate at a server-only L1 scope or inside an organization sub-scope. Frontend modules are forced to read global `Project` and `Machines` contexts just to assemble request URLs.

### Heterogeneous payload classes lack uniform routing, caching, and offline rules

Structured JSON APIs, static assets, multi-gigabyte file transfers, ordered SSE streams, and interactive PTY/browser WebSockets have fundamentally different caching, flow-control, and transient-disconnect behaviors. Treating them uniformly causes head-of-line blocking, stale caches, or unsafe offline mutation replays.

### Multi-node caching needs explicit authorization and side-channel boundaries

When an entry server caches remote peer responses or coalesces concurrent requests, it must enforce route-level authorization without inventing a second permission model, and must clearly define whether timing and existence side channels are defended by default.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### One canonical path shape

All scoped endpoints share a single canonical route layout built on [PRFC-0029](PRFC-0029-resource-identity.md) identities:

```text
/api/scope/<scope>/res/<res>[/<subpaths>]
```

Examples:

- Structured API: `GET /api/scope/@gpu01/penguin/res/agent/coder`
- Static immutable asset: `GET /api/scope/@gpu01/penguin/res/asset/<sha256>`
- Large file transfer: `GET /api/scope/@gpu01/penguin/res/file/archive.tar.gz`
- Ordered SSE event stream: `GET /api/scope/@gpu01/penguin/res/ses/42/events`
- Interactive bidirectional WebSocket: `WS /api/scope/@gpu01/penguin/res/term/1`

Domain plugins mount their handlers under `res/<kind>` without hard-coding whether `<scope>` is a bare L1 server (`@local`), a project (`@gpu01/penguin`), or a deeper organization scope (`@gpu01/penguin/acme`).

### Five payload classes under one control plane

| Payload Class | Caching Strategy | Offline / Transient Disconnect Behavior |
| --- | --- | --- |
| **HTTP API (Read)** | Memory/disk cache + `vers` / `List-Watch` invalidation | Stale-while-offline read-only snapshot |
| **HTTP API (Mutation)** | Never cached; write-through directly to owner | Explicitly rejected; never blindly replayed (local drafts stay in UI) |
| **Static Assets** | Immutable strong cache (`ETag`, `Cache-Control: immutable`) | Available offline once fetched |
| **Large Files** | Bypass memory cache; optional quota-managed disk chunk cache | HTTP `Range` / resumable chunked transfer; isolated from control plane ([PRFC-0031](PRFC-0031-api-transport.md)) |
| **SSE Event Streams** | Cache append-only prefix `[0..lastSeq]` | 3-tier recovery via `Last-Event-ID: <epoch>-<seq>` (ring buffer -> persisted trace -> `resync_required`) |
| **Interactive WS** | No input/command replay cache (optional screen scrollback snapshot) | Freeze UI + full screen/frame redraw on reconnect; never replay offline keystrokes |

### Protocol, serialization, and validation (`ifaces.json`) with open compatibility

Every route declares its codec tier so Penguin's own APIs stay strictly typed while external protocols remain first-class:

- **Typed contract APIs (`codec: "typed"`, default for all native Penguin APIs)**:
  - Each route declares its protocol class (`rpc`, `sse`, `ws`, `blob`), serialization (`application/json` over HTTP, negotiable JSON/binary frames over control sockets), and structural input/output/event schemas projected into `ifaces.json`.
  - One contract serves three roles: static HMR/plugin compatibility verification before activation, centralized runtime parameter/body validation in the HTTP pipeline, and automated client/CLI/tool schema derivation.
- **Open raw escape hatch (`codec: "raw"`)**:
  - Third-party webhooks (signature-verified raw bodies), external protocol adapters (OpenAI/Anthropic proxies, MCP HTTP, OAuth HTML callbacks), static/large binary streams, and custom WebSocket subprotocols MAY declare `codec: "raw"` to bypass unified JSON serialization and body schema validation while remaining governed by canonical Scope routing and route-level authorization.

### Plugin scope and per-actor / per-org projection (PRFC-0004 + PRFC-0026)

In a multi-user, multi-project, and multi-organization deployment, the same canonical path and the same loaded UI module can produce different views for different callers. Effective visibility is the intersection of three layers:

```text
EffectiveCapabilities(Scope, Actor) =
    ProcessLoadedPlugins(serverId)           // process-wide loaded union (PRFC-0004)
  ∩ ScopeEnabledPlugins(Scope)               // machine / project / org activation (PRFC-0004)
  ∩ ActorGrantedCapabilities(Actor, Scope)   // user / org-role route grants (PRFC-0026)
```

- **Server enforcement**: if a plugin is loaded in the process for another project but disabled for the addressed `Scope`, routes belonging to that plugin answer `404` as if uninstalled. Authorized list and `@self` routes filter data according to `(Scope, Actor)`.
- **UI module projection**: the server exposes a scoped UI capability manifest for `(Scope, Actor)`. Loaded frontend modules evaluate their slot visibility predicates against this manifest so the same UI module adapts dynamically per user, project, and organization without reloading bundles. Frontend filtering is strictly a UX projection; backend enforcement remains authoritative.

### Authorization-coupled caching and side-channel posture

Authorization follows route-level grants (named `routeId`, declarative role tree, context refiners such as `@self` and `@withAsk`, and role-bound sessions — coordinated with the authorization specification PRFC-0026):

- **Auth before cache hit & `varyBy` partitioning**: only `*.read` routes may be cached. Every cached entry carries a `cacheAuthTag` (`routeId`, target scope `Qid`, required refiners, `aclEpoch`, and `varyBy: "scope" | "role" | "actor"`). Routes whose response content varies by caller or organization (such as scoped UI manifests, filtered lists, or `@self` routes) declare `varyBy: "actor"` or `"role"` so distinct views never collide in cache. Mutations and `@withAsk` routes always bypass cache directly to the owning server.
- **Default posture — side-channel defense off by default, opt-in when needed**:
  - Default (`cacheIsolation: "auth-checked"`): strictly prevents direct cross-user data leaks by evaluating authorization before returning any cached response, while allowing authorized peers with equivalent grants (on `varyBy: "scope"` / `"role"` routes) to share cached bodies and in-flight request coalescing. Cross-user timing and existence side channels are **not** defended by default.
  - Opt-in (`cacheIsolation: "per-actor"`): for multi-tenant or high-sensitivity deployments, operators may enable per-actor isolation so cache keys, `dcache` entries, and request coalescing keys include `actorId` (and unauthorized paths normalize to `404`).

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Route dispatch and authorization binding

1. The entry server parses `<scope>` and `<res>` per [PRFC-0029](PRFC-0029-resource-identity.md) and resolves the registered route's explicit `routeId`.
2. For local ownership, authorization runs before dispatching to the mounted domain plugin.
3. For remote ownership, mutations and `@withAsk` requests forward directly to the owner over the control transport ([PRFC-0031](PRFC-0031-api-transport.md)). Read requests may be served from local cache only after validating the caller's grant against the entry's `cacheAuthTag` and current `aclEpoch`.
4. When a principal's role or scope membership is revoked, the owner increments `aclEpoch` and pushes an `acl_revoked` invalidation event over the control transport; entry servers immediately invalidate matching cache authorizations and terminate affected live streams.

### Multi-node cache invalidation and reconnect reconciliation

- **Online (`List-Watch`)**: while connected over the duplex control transport, owners push lightweight `WatchEvent { qid, vers, op }` frames on create, rename, update, or delete.
- **Reconnect reconciliation**: after transport interruption, the entry server presents its last `syncSeq` per watched scope. The owner replays missed events from its ring buffer or responds with `resync_required` for active views if the buffer overflowed or the owner restarted (`epoch` changed).
- **Singleflight coalescing**: concurrent identical read requests at an entry server collapse into one upstream request when permitted by the active `cacheIsolation` mode.

### Transient-offline SSE recovery

Ordered event streams assign monotonic `<epoch>-<seq>` event IDs:

1. During a brief disconnect, clients retain rendered state and reconnect with exponential backoff + jitter sending `Last-Event-ID`.
2. **Tier 1 (ring-buffer hit)**: same `epoch` and `seq` in memory -> seamless replay of missed frames.
3. **Tier 2 (persisted store hit)**: same `epoch` but evicted from ring buffer -> incremental catch-up from durable trace/storage.
4. **Tier 3 (`epoch` mismatch / restart)**: server emits `resync_required` -> client fetches fresh snapshot.
5. **Two-hop isolation (`Browser <-> Entry <-> Owner`)**: if only `Entry <-> Owner` drops transiently, the entry server keeps `Browser <-> Entry` open, emits an in-band `stream_status` (`reconnecting`) event, and resumes seamlessly once upstream reconnects.

### Large-file HTTP contract

- Downloads MUST support `Accept-Ranges: bytes`, `Range`, `206 Partial Content`, and `If-Range` bound to `ETag` / `vers`.
- Uploads MUST support resumable chunked transfer (`Content-Range` or content-addressed chunk commit).
- Payloads above the memory-cache threshold (default `1 MiB`) MUST bypass in-memory caches and use quota-managed disk chunk caches only.
- Untrusted workspace downloads or previews MUST enforce origin isolation or `Content-Disposition: attachment` to prevent same-origin XSS.

## Invariants
[invariants]: #invariants

### Authorization precedes every cache hit

> No cached response may be returned to a caller until the entry server verifies the caller's route-level grant against the entry's `cacheAuthTag` and current `aclEpoch`.

Direct cross-user data leakage is forbidden in all modes, including default `auth-checked` caching. Mutations and approval-gated routes (`@withAsk`) never read from cache and always execute authoritatively on the owning server.

### Side-channel defense is explicit opt-in

> Default caching (`auth-checked`) prioritizes low latency and shared memory efficiency without defending against timing or existence side channels; strict `per-actor` isolation is activated explicitly by configuration.

Documenting this boundary prevents accidental security assumptions while avoiding unnecessary memory and network overhead for single-user desktops and trusted teams.

### Single-writer cache coherence

> All remote caches are strictly read-only projections of an owning server, reconciled through monotonic `vers` / `epoch-seq` cursors and owner-emitted invalidation events.

Without single-writer ownership, peer caches in a duplex server mesh would diverge on network partitions and require distributed conflict resolution.

## Drawbacks
[drawbacks]: #drawbacks

- Migrating existing `/api/projects/:id/...` endpoints to canonical `/api/scope/.../res/...` paths requires a compatibility alias period for existing clients.
- Maintaining `aclEpoch` and `List-Watch` subscriptions adds modest control-plane state on entry servers.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Keep domain-specific top-level routes (`/api/projects/:id/...`, `/api/machines/...`)**: rejected because every new scope dimension forces URL and frontend rewrites across all domains.
- **Always enforce `per-actor` cache isolation**: rejected as default because single-user and trusted-team nodes pay unnecessary duplication in memory and upstream traffic; making it configurable covers both deployment classes cleanly.
- **Offline mutation queue with automatic replay**: rejected for general mutations because delayed deletes, approvals, or config writes produce hazardous state surprises after reconnection.

## Prior art
[prior-art]: #prior-art

- **Google AIP-122 / HTTP `Range` (RFC 9110)**: resource-oriented canonical URLs and standard partial-content streaming.
- **Kubernetes Informer (`List-Watch`) & AFS Callbacks**: event-driven metadata cache coherence with reconnect resync.
- **WHATWG Server-Sent Events (`Last-Event-ID`)**: standard resumable ordered event streams.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Exact deprecation timeline and redirect/alias policy for legacy `/api/projects/:projectId/...` paths.
- Default memory-vs-disk caching size threshold and disk quota sharing policy with the storage plugin.

## Future possibilities
[future-possibilities]: #future-possibilities

- Declarative per-route cache policy metadata registered alongside `routeId` in plugin manifests.
- Selective offline pinning of designated scopes onto local disk for air-gapped read access.

---

## Changes

### v1.0.0

- Initial version
