# Backward compatibility candidates (0.2.x -> 0.3.0)

Status: draft candidate for the 0.3.0 cleanup ledger.

The `/projects` registration in `ProjectsRepo.setup()` and live bindings are permanent.
`insert` calls `ProjectsFs.create(projectId)`; `delete` calls the one-way `ScopeNodes.unlink`.
Per-machine plugin preference selection (`machine_id` passed to `loadPluginHost`) is also **not**
scheduled for removal without a confirmed replacement.

Only the time-limited 0.2.x migration bridge below carries a `COMPAT(0.3.0)` marker:

## 1. Pre-Scope 0.2.x `projects` table backfill

- **Code location**: `ProjectsRepo.setup()` in `library/project/src/repos/projects.ts` (`COMPAT(0.3.0)`)
- **Removal scope**: Remove only the legacy backfill loop and its guard after the compatibility
  window. Keep the `this.#fs()` call that registers `/projects`.
- **Why it exists**: Pre-Scope 0.2.x `web.db` databases contain `projects` rows without matching
  `scope_inodes` / `scope_dentries` rows. Startup skips backfill if `/projects` was ever detached.
  Otherwise it creates a binding only if that name has neither a live entry nor a tombstone under
  `/projects`. Tombstones under other parents do not block backfill.
- **Removal owner**: L1 and Scope (`packages/server` + `library/project` + `library/scope`)
- **Prerequisites before removal**:
  1. All supported 0.2.x installations have run through a 0.2.x release that binds every live
     `projects` row into `scope_inodes` / `scope_dentries`.
  2. Pre-Scope 0.2.x direct upgrades without an intermediate hop are dropped in 0.3.0.
- **Verification on removal**:
  1. Confirm `ProjectsRepo.insert` and `ProjectsRepo.delete` still maintain Scope bindings on live
     project CRUD and tombstone isolation on name reuse.
  2. Update the pre-Scope seed scenario in `packages/server/test/l1.test.ts` (introduced in the
     following L1 PR) to reflect the 0.3.0 baseline and confirm the test passes.
