# Single-owner OS lock per server data root

- **Date:** 2026-12-17
- **Type:** fix
- **Scope:** `server`, `desktop`
- **PR:** [#2238](https://github.com/Prism-Shadow/penguin-harness/pull/2238)

[Chinese](2026-12-17-server-root-owner-lock.zh.md)

Enforced single-server ownership per local data root with a process-lifetime OS lock on `<root>/server.owner`, taken before binding or opening `web.db` regardless of listen address.

## Details

- Rejected competing starts on the same root with exit code `3` even if `<root>/server.lock` is missing; the OS releases the lock on exit, and failed starts clean up listeners and ownership.
- Kept `<root>/server.lock` as the post-bind discovery record for CLI and desktop clients, retaining the loopback probe for older servers (see [backward compatibility](2026-12-17-backward-compatibility.md)).
- Added `fs-native-extensions` as a standard production dependency for server and desktop packaging.
