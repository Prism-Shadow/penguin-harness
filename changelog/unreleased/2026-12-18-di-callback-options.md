# Match inline and named callback options structurally in DI checks

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `core`

[Chinese](2026-12-18-di-callback-options.zh.md)

Extended `extendsExpr` in the kernel signature checker to bridge inline `{ object }` callback options with equivalent named `{ iface }` method shapes in both directions without altering existing `object`/`object` or named `satisfies` checks.

## Details

- Added narrow `{ object }` <-> `{ iface }` matching in `packages/core/src/kernel/sig.ts` gated on bridging at least one method callback, preserving parameter/return variance, required vs. optional and nullable key rules, opaque boundaries, and coinductive cycle checks via object identity.
- Added a cross-package `gen-ifaces` regression test in `packages/core/test/gen-ifaces.test.ts`.
