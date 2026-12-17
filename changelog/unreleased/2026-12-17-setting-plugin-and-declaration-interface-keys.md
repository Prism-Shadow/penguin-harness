# Package Setting as a plugin with declaration-based interface keys

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/setting`, `library/plugin`, `library/toolchain`, `server`, `core`
- **PR:** [#2241](https://github.com/Prism-Shadow/penguin-harness/pull/2241)
- **Breaking:** yes — Interface keys now derive from their declaring package; affected generated manifests must be rebuilt.

[Chinese](2026-12-17-setting-plugin-and-declaration-interface-keys.zh.md)

Packaged `@prismshadow/penguin-library-setting` to load via the shared server plugin loader and derived interface keys from each contract's declaring package.

## Details

- Exposed Setting through `./plugin` so the shared loader loads it from server dependencies even with no Project open.
- Derived interface namespaces from declaring packages (`penguin#*` for first-party libraries, `penguin.server#*` for server declarations, `<pkg>#*` otherwise) and preserved them in published server typings, with no runtime alias table.

## Compatibility

- Rebuild only affected generated manifests with outdated keys using the updated toolchain (`pnpm gen:ifaces` and `pnpm build` in-repo, or updated `penguin-kit` and `@prismshadow/penguin-server` typings externally), and update hand-authored keys to `penguin#WorkbenchHost`, `penguin#WorkbenchMain`, and `penguin.server#WebShell`.
- Until 0.3.0, `workbench-compat.ts` translates only legacy `@prismshadow/penguin-server#WorkbenchHost` and `WorkbenchMain` keys in memory without rewriting files (see [backward compatibility](2026-12-17-backward-compatibility.md)).
