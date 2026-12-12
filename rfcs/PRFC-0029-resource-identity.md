# PRFC-0029 Multi-Node Consistent Resource Identity

[中文版](PRFC-0029-resource-identity.zh.md)

- Feature Name: `resource-identity`
- Start Date: 2026-12-01
- Category: Harness / Runtime
- Related: [PRFC-0023](PRFC-0023-harness-meta.md), [PRFC-0030](PRFC-0030-canonical-api-routing.md), [PRFC-0031](PRFC-0031-api-transport.md)

## Summary
[summary]: #summary

This RFC defines a multi-node consistent resource identity model across Penguin servers connected in a peer mesh. Every addressable entity is identified by a **Scope** (anchored by at least an immutable `serverId`) and a **Resource** identifier whose uniqueness within that scope is guaranteed by its owning server. The model separates physical host identity (`machineId`) from server data-root identity (`serverId`), pairs human-readable addresses with immutable machine handles (`Qid`), and discusses a future virtual resource tree and links while explicitly excluding links from v1.

## Motivation
[motivation]: #motivation

### Host identity and server identity are conflated

Today a server data root mints a single identifier called `machineId` alongside an independent `install-id`. When multiple server instances run on the same physical host, or when a data root is relocated across machines, routing identity and hardware identity collide. A multi-node mesh needs an unambiguous `serverId` for routing and ownership, separate from `machineId` for host hardware and sandbox capabilities.

### Bare local identifiers do not guarantee cross-node uniqueness

Resources created independently across servers use heterogeneous shapes: base64 node identifiers, ASCII container slugs (`projectId`, `orgId`, `agentId`), and date-prefixed random identifiers (`session-yyyy-mm-dd-deadbeef`, tickets, pages). A 32-bit random suffix is not globally unique across nodes, and a bare identifier carries no owner coordinate. Clients and entry servers cannot route or cache cross-node references safely without owner qualification.

### Opaque hash handles hurt human readability

Encoding nested scopes into opaque hashes (such as `scp_7k9m2x4p1q8r`) degrades URLs, CLI commands, and logs. Users need readable addresses that servers parse unambiguously, while databases, caches, and live streams need immutable handles that survive renames.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Two node identities: `machineId` vs `serverId`

- **`machineId`** identifies the physical or virtual operating-system host (hardware, local GPU, OS sandbox capabilities). Multiple server roots on the same host share a `machineId`.
- **`serverId`** identifies a single Penguin server data root (unifying the existing server own-id and install-id). `serverId` is a **48-bit (6-byte)** identifier encoded in fixed-width **9-character Base58** (for example `4k9Tz2mPq` — URL-safe, free of `-`/`_`/ambiguous glyphs, and double-click selectable). `serverId` is the routing and ownership anchor in the server mesh.
- Each known `serverId` may optionally carry a human-readable ASCII **server alias** (such as `@local` or `@gpu01`) mapped locally to its immutable `serverId`. Renaming an alias never alters the underlying `serverId`.

### Dual identity: Readable address (`Ref`) and immutable handle (`Qid`)

Every resource has two aligned representations:

- **Readable Reference (`Ref`)**: composed of a **Scope** and a **Resource**, intended for URLs, CLI arguments, logs, and user-facing links.
  - A **Scope** contains **at least a `serverId`** (written via its 9-char Base58 `serverId` or local `@alias`, with `@local` omittable when unambiguous) and zero or more container segments (for example project or organization slugs).
  - A **Resource** identifier is **format-agnostic**: it may be a user-chosen ASCII slug (`agent/coder`, `page/roadmap`), a self-routing generated instance ID (`session-2026-12-01-4k9Tz2mPq7xW8n`), or a legacy local identifier (`session-2026-12-01-deadbeef`). The owning server is solely responsible for guaranteeing uniqueness of the resource identifier within its scope.
- **Self-routing 80-bit generated IDs (`<kind>-YYYY-MM-DD-<14-char Base58>`)**:
  - For machine-generated instance resources (`session`, `ticket`, `page`), the recommended canonical format preserves the familiar `<kind>-YYYY-MM-DD-` prefix followed by a **14-character fixed-width Base58** suffix losslessly encoding **80 bits (10 bytes)**:
    - **High 48 bits (bytes 0–5)**: the owning server's `serverId`.
    - **Low 32 bits (bytes 6–9)**: per-server per-day random bits checked for uniqueness against the owner's local store.
  - Because $58^{14} > 2^{80}$, all 80 bits round-trip losslessly in 14 Base58 characters (only 6 characters longer than the legacy 8-hex suffix). Decoding the 14-character suffix recovers the 48-bit owning `serverId` in $O(1)$ without any central lookup table, making even bare instance IDs self-routing and globally collision-free across peers.
- **Immutable Handle (`Qid`)**: the tuple `(serverId, scopeUid, kind, resourceUid)` (with an optional monotonic `vers`), used internally by caches, subscriptions, and cross-node routing. Even if two servers independently create identical legacy resource strings, their `Qid`s never collide because `serverId` is mandatory.

### Single-writer ownership

Every resource has exactly one authoritative owning server identified by the `serverId` in its Scope. Other servers and browsers hold only cached projections and route mutations back to the owner.

### Links and virtual trees are deferred in v1

Although the Scope/Resource hierarchy naturally admits a Plan 9-style virtual resource tree with symlinks or bookmark links, **v1 intentionally does not support links**. Every resource has a single canonical address under its owning server. Link semantics are reserved for a future revision so v1 avoids cycle detection, dangling-link invalidation, and cross-node rename complexity.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Identity grammar and resolution

1. **Scope structure**:
   - Minimum valid scope: `{ serverId }` (representing a server root with no project or organization layer, suitable for L1 headless deployments).
   - Extended scope: `{ serverId, containers[] }`, where container kinds (such as `project`, `org`) are registered dynamically by plugins rather than hard-coded as a closed enum.
   - Actors (`User` / agent principal) are orthogonal to Scope except for personal user-private namespaces.
2. **Resource uniqueness contract**:
   - The format of a resource identifier is left to the owning domain plugin.
   - The owning server MUST reject duplicate resource identifiers within the same `(scope, kind)` and MUST preserve read compatibility for legacy `session-yyyy-mm-dd-<hex>` identifiers.
   - Where human-friendly slugs can be renamed (such as session titles), a domain MAY attach a stable short anchor within the container (for example `42-fix-auth`, matched by anchor `42`) so external links redirect rather than break.
3. **Resolution flow (`walk` semantics)**:
   - An entry server resolves the leading server segment (`@alias` or raw `serverId`) against its local server directory.
   - If the target `serverId` is local, the local domain mount resolves the remaining segments and returns the authoritative `Qid`.
   - If the target `serverId` is remote, the entry server forwards the remaining path in a **single hop** over the control transport ([PRFC-0031](PRFC-0031-api-transport.md)) so the owning server resolves the resource and evaluates authorization.
   - Entry servers MAY accelerate repeated lookups with an in-memory dentry cache (`dcache`) invalidated by owner events.

### Compatibility with existing identifiers

- Existing `projectId`, `orgId`, and `agentId` ASCII names map directly into readable Scope/Resource segments.
- Existing `session-yyyy-mm-dd-deadbeef` identifiers remain valid resource identifiers when qualified by their owning `serverId`.
- Existing `machineId` records stored per data root migrate cleanly to `serverId`, while physical host identity is tracked separately as `machineId`.

## Invariants
[invariants]: #invariants

### Mandatory server anchor

> Every multi-node Scope includes an authoritative `serverId` identifying the single server that owns the addressed resources.

No resource reference in cross-node routing, caching, or subscription state may omit its owning `serverId`. Requiring `serverId` at the base of every Scope guarantees global uniqueness across peers regardless of local resource naming schemes and establishes unambiguous single-writer ownership.

### Owner-guaranteed local uniqueness

> Within a given Scope and resource kind, the owning server guarantees that every Resource identifier resolves to at most one entity.

Resource formats remain open to domain plugins (slugs, numbers, or legacy strings), but uniqueness is enforced authoritatively by the owner rather than assumed from random bit-lengths. Without this invariant, cross-node resolution and cache keying would remain vulnerable to silent collisions.

### Control-plane readability, data-plane immutability

> Human-facing addresses resolve through Scope and Resource names, while caches, subscriptions, and long-lived streams key on immutable `Qid` tuples.

Separating readable references from immutable handles lets users rename server aliases or container slugs without tearing down active streams or corrupting client caches.

## Drawbacks
[drawbacks]: #drawbacks

- Requiring `serverId` in every cross-node scope adds a mandatory server resolution step and requires maintaining local alias mappings.
- Deferring links in v1 means users cannot yet mount cross-server shortcuts or custom virtual folders until a subsequent RFC specifies link semantics.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Opaque global hashes (`scp_<hash>`)**: rejected as the primary user-facing identifier because random strings hurt readability in URLs, CLI workflows, and logs.
- **Globally coordinated UUID-only IDs without `serverId`**: rejected because a bare UUID cannot tell an entry server which peer owns the entity without a global directory or broadcast lookup.
- **Full 9P filesystem with symlinks in v1**: rejected for v1 because symlink cycles, cross-node invalidation, and file-stream-only RPCs add significant complexity before core addressing stabilizes.

## Prior art
[prior-art]: #prior-art

- **Plan 9 / 9P2000**: namespace mounting, single-RTT multi-component `Twalk`, and immutable `Qid` handles.
- **Linux VFS**: separation of mutable `dentry` path names from immutable `(dev, ino, gen)` inodes and `dcache` acceleration.
- **Google AIP-122**: dual exposure of human-readable resource names alongside immutable `uid` values.
- **Matrix / Email (`local@domain`)**: explicit node anchoring for federation without central ID coordination.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Exact alias conflict resolution rules when two remote servers advertise the same default hostname slug.
- Whether `@local` is always omitted in canonical serialization or emitted explicitly in machine-to-machine frames.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Virtual Resource Tree & Links (v2)**: supporting Qid-backed bookmark links and symlink mounts with bounded hop depth (`MAX_DEPTH`), `ESTALE` handling, and event-driven `dcache` invalidation.
- **Short prefix disambiguation**: Git-style unique prefix matching for CLI convenience.

---

## Changes

### v1.0.0

- Initial version
