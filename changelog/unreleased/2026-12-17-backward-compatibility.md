# Backward compatibility

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2238](https://github.com/Prism-Shadow/penguin-harness/pull/2238)

[Chinese](2026-12-17-backward-compatibility.zh.md)

Time-limited 0.2.x compatibility bridges carried toward 0.3.0.

## Legacy server-lock probe and helpers

`packages/server/src/lock.ts` (`@prismshadow/penguin-server/lock`) separated single-owner OS locking on `<root>/server.owner` from `<root>/server.lock` discovery metadata for CLI and desktop clients. After taking `<root>/server.owner`, `acquireRootOwner()` still ran the pre-0.3.0 loopback probe (`liveServerLock`) as a best-effort check for older running servers without OS locks. `acquireServerLock()` and `releaseServerLock()` stayed exported as `COMPAT(0.3.0)` and remain active internal helpers (`owner.publish()` and `owner.release()` call them to write and clear `<root>/server.lock`), so neither the discovery file nor these helpers can simply be deleted. Server maintainers (`packages/server`) review removing the legacy loopback probe and retiring the `COMPAT(0.3.0)` helper exports at 0.3.0 once older servers and dependent call sites have upgraded.
