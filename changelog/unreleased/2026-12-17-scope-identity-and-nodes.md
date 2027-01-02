# Persist server identity and scope nodes in shared database

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/scope`, `library/db`, `library/project`, `server`
- **PR:** [#2005](https://github.com/Prism-Shadow/penguin-harness/pull/2005)

[Chinese](2026-12-17-scope-identity-and-nodes.zh.md)

Added `@prismshadow/penguin-library-scope` with `<root>/server-id` as the authoritative server identity, while the shared `web.db` stored hierarchical scope nodes and only the last observed server-identity marker for recovery detection, without changing the `Db` interface.

## Details

- Bound Project creation and deletion to `/projects` in shared SQLite savepoints: unlinking moves the last entry to logical trash without deleting physical project directories, and reusing a name allocates a new ID.
- Backfilled pre-Scope 0.2.x projects at startup unless `/projects` was detached (see [backward compatibility](2026-12-17-backward-compatibility.md)).
- Moved domain event types out of `library/project` to their owning libraries without changing wire payloads.
