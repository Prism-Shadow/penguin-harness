# @prismshadow/penguin-library-scope

The L1 scope domain (PRFC-0029): the identity model every other domain addresses resources
through — a **Scope** (an owning `serverId` plus the containers the address descends
through) and the dual identity a resource carries inside it: the readable **ResourceRef**
(URLs, CLI arguments and logs, answers to renames) and the immutable **Qid** (the
`(serverId, scopeUid, kind, resourceUid)` tuple caches, subscriptions and cross-node
routing key by) — plus the registry module that lets `project`, `machines`, `organization`
and whoever comes next register their dimension upward, without this package importing any
of them. Its dependencies are `@prismshadow/penguin-core` and `@scure/base`.

## What lives here

- `src/base58.ts` — a thin wrapper over `@scure/base`: the fixed-width Base58 encode/decode
  the two PRFC-0029 encodings build on (pad to the exact width, refuse overflow).
- `src/server-id.ts` — the 48-bit `serverId`, fixed-width 9-character Base58: encode,
  decode, validate, generate.
- `src/instance-id.ts` — the self-routing generated ids `<kind>-YYYY-MM-DD-<14-char>`,
  80 bits packed losslessly (`serverId ‖ random`), with `extractServerId`, real-calendar-day
  date validation and graceful handling of legacy ids.
- `src/scope.ts` — the `Scope` model, its canonical text `@<serverId9>[/<kind>/<id>…]`
  and its parser; at most one container per kind — a repeated kind is malformed, not a
  deeper address.
- `src/resource-ref.ts` — the `ResourceRef`, the readable address
  `<scope>/<kind>/<id>`: format, parse, compare, and nothing immutable about it.
- `src/qid.ts` — the `Qid`, its canonical text
  `qid:<serverId9>/<scopeUid>/<kind>/<resourceUid>[@<vers>]` and parser, plus `qidFromRef`
  bridging a readable ref to the owner-minted uids. Where the ref follows a rename, the Qid
  does not.
- `src/provider.ts` — the `ScopeProvider` contract (`kind`, `parse`, `resolve` with the
  resolved parent prefix, `resolveLayout?`), the slot's code half. Addressing alone:
  granting capabilities belongs to the PRFC-0026 layer, not to a scope provider.
- `src/registry.ts` — the `ScopeRegistry` interface (parse, validate, resolve, layout), its
  slots (`ScopeRegistrySlots`: `ScopeModule.providers`, `ScopeModule.lifecycle`), and the
  default registry.
- `src/lifecycle.ts` — the unified cascade-deletion slot: `onScopeDeleting` /
  `onScopeDeleted` participants plus the owner-supplied `performDelete` that runs exactly
  once between the two phases — deleting in contribution order (a throw aborts before the
  owner touches anything), a failed removal skips cleanup entirely, and cleanup runs in
  reverse with failures collected.
- `src/layout.ts` — the `ScopeLayout` contract.
- `src/module.ts` — the `ScopeModule` tree node that turns slot contributions into the
  registry and lifecycle services.

## Who registers

`library/project` contributes the first provider (`ProjectScopeProvider`, the `project`
dimension: parse by the repo's id rule, resolve through `Projects`, layout through the
Project folder port). The server mounts `ScopeModule` beside the domain groups; a domain
adds one `@Component` declaring
`contributes: { "ScopeModule.providers": [{ id, kind }] }` with the provider bound as the
code half.
