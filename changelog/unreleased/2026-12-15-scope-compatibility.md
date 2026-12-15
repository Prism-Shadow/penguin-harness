# Backward compatibility candidates (0.2.x -> 0.3.0)

Status: draft candidate for the 0.3.0 cleanup ledger.

Normal live `ProjectsRepo` <-> `ScopeNodes` binding (`insert` -> `ensure`, `delete` -> one-way
`unlink`) is part of the permanent target architecture and is **not** marked for removal in 0.3.0.
Per-machine plugin preference selection (`machine_id` passed to `loadPluginHost`) is also **not**
scheduled for removal without a confirmed replacement.

Only the time-limited 0.2.x migration / deprecation items below carry `COMPAT(0.3.0)` markers:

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

## 2. Deprecated `formatPageId()` export in `@prismshadow/penguin-core`

- **Code location**: `formatPageId()` in `packages/core/src/internal/session-support.ts` and
  re-export in `packages/core/src/index.ts` (`@deprecated`, `COMPAT(0.3.0)`)
- **Why it exists**: Server Workbench page IDs now use PRFC-0029 `page-YYYY-MM-DD-<14-char Base58>`
  allocated via `ScopeIds` (`library/scope`) with no server fallback to `formatPageId`. The old
  public formatter remains exported during 0.2.x so external or test consumers are not broken
  mid-minor.
- **Removal owner**: L1 and Scope / Workbench (`packages/core` + `library/workbench` + `library/scope`)
- **Prerequisites before removal**:
  1. Confirm no remaining production or plugin callers import `formatPageId` from
     `@prismshadow/penguin-core`.
  2. Review during 0.3.0 breaking-API window whether to drop `formatPageId` from the public barrel.
- **Verification on removal**:
  1. Repo-wide grep confirms zero remaining `formatPageId` imports.
  2. `packages/core`, `packages/amsp`, `library/workbench`, and `packages/server` typechecks and
     tests pass.

## 3. Transitional read compatibility for legacy `page-YYYY-MM-DD-HH-mm-ss-<8 hex>` sources

- **Code location**: `isPageSource()` in `packages/amsp/src/records/page-id.ts` (`COMPAT(0.3.0)`)
  and Trace resumption readers (`packages/core/test/session-source.test.ts`).
- **Why it exists**: Existing 0.2.x Traces and session listings store legacy
  `page-YYYY-MM-DD-HH-mm-ss-<8 hex>` values in `session_meta.source`. `isPageSource` accepts both
  new PRFC-0029 `page-YYYY-MM-DD-<14-char Base58>` IDs and legacy page IDs so historical Traces
  remain readable without rewriting files.
- **Removal owner**: L1 and Scope / Workbench (`packages/amsp` + `packages/core` + `library/scope`)
- **Prerequisites before removal**:
  1. Explicit 0.3.0 review confirming whether historical 0.2.x Traces with legacy page sources still
     need read compatibility (narrowing `isPageSource` is optional and must not silently misclassify
     retained historical Traces).
- **Verification on removal**:
  1. Confirm `packages/amsp/test/page-id.test.ts` and `packages/core/test/session-source.test.ts`
     reflect the 0.3.0 policy for legacy page sources.
