# @prismshadow/penguin-library-scope

The L1 scope domain (PRFC-0029): the identity model every other domain addresses resources
through — a **Scope** (an owning `serverId` plus the containers the address descends
through) and a **Qid** (the immutable handle caches and streams key) — plus the registry
module that lets `project`, `machines`, `organization` and whoever comes next register
their dimension upward, without this package importing any of them. Its only dependency is
`@prismshadow/penguin-core`.

## What lives here

- `src/base58.ts` — Base58 over the Bitcoin alphabet, and the fixed-width encode/decode
  the two PRFC-0029 encodings build on.
- `src/server-id.ts` — the 48-bit `serverId`, fixed-width 9-character Base58: encode,
  decode, validate, generate.
- `src/instance-id.ts` — the self-routing generated ids `<kind>-YYYY-MM-DD-<14-char>`,
  80 bits packed losslessly (`serverId ‖ random`), with `extractServerId` and graceful
  handling of legacy ids.
- `src/scope.ts` — the `Scope` model, its canonical text `@<serverId9>[/<kind>/<id>…]`
  and its parser.
- `src/qid.ts` — the `Qid`, its canonical text `<scope>/<kind>/<id>[@<vers>]` and parser.
- `src/provider.ts` — the `ScopeProvider` contract (`kind`, `parse`, `resolve`,
  `authorize`, `resolveLayout?`), the slot's code half.
- `src/registry.ts` — the `ScopeRegistry` interface, its slots (`ScopeRegistrySlots`:
  `ScopeModule.providers`, `ScopeModule.lifecycle`), and the default registry.
- `src/lifecycle.ts` — the unified cascade-deletion slot: `onScopeDeleting` /
  `onScopeDeleted` participants, deleting in contribution order (a throw aborts), cleanup
  in reverse with failures collected.
- `src/access.ts`, `src/layout.ts` — the narrow `ScopeAccess` capability projection
  (PRFC-0026 / PRFC-0030) and `ScopeLayout` contracts.
- `src/module.ts` — the `ScopeModule` tree node that turns slot contributions into the
  registry and lifecycle services.

## Who registers

`library/project` contributes the first provider (`ProjectScopeProvider`, the `project`
dimension, authorized through the same owner/member check the project routes use). The
server mounts `ScopeModule` beside the domain groups; a domain adds one `@Component`
declaring `contributes: { "ScopeModule.providers": [{ id, kind }] }` with the provider
bound as the code half.
