# Backward compatibility candidates (0.2.x -> 0.3.0)

Status: draft candidate for the 0.3.0 cleanup ledger.

Normal live `ProjectsRepo` <-> `ScopeNodes` binding (`insert` -> `ensure`, `delete` -> one-way
`unlink`) is part of the permanent target architecture and is **not** marked for removal in 0.3.0.
Per-machine plugin preference selection (`machine_id` passed to `loadPluginHost`) is also **not**
scheduled for removal without a confirmed replacement.

Only the time-limited 0.2.x migration bridge below carries a `COMPAT(0.3.0)` marker:

## 1. Pre-Scope 0.2.x `projects` table backfill

- **Code location**: `ProjectsRepo.setup()` in `library/project/src/repos/projects.ts` (`COMPAT(0.3.0)`)
- **Why it exists**: Pre-Scope 0.2.x `web.db` databases contain `projects` rows without matching
  `scope_inodes` / `scope_dentries` rows. On startup, `ProjectsRepo.setup()` ensures a Scope node
  only for rows that have neither a live Scope dentry nor an existing tombstone, so Scope `unlink`
  tombstones are never resurrected across restarts or reloads.
- **Removal owner**: L1 and Scope (`packages/server` + `library/project` + `library/scope`)
- **Prerequisites before removal**:
  1. All supported 0.2.x installations have run through a 0.2.x release that binds every live
     `projects` row into `scope_inodes` / `scope_dentries`.
  2. Pre-Scope 0.2.x direct upgrades without an intermediate hop are dropped in 0.3.0.
- **Verification on removal**:
  1. Confirm `ProjectsRepo.insert` and `ProjectsRepo.delete` still maintain Scope bindings on live
     project CRUD and tombstone isolation on name reuse.
  2. Confirm `packages/server/test/l1.test.ts` passes after updating the pre-Scope seed scenario to
     0.3.0 baseline assumptions.
