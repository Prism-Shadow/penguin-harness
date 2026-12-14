# Backward compatibility in this batch

- **Date:** 2026-12-14
- **Type:** process
- **Scope:** `core`, `server`
- **PR:** [#2202](https://github.com/Prism-Shadow/penguin-harness/pull/2202)
- **Issue:** [#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192)

[中文版](2026-12-14-backward-compatibility.zh.md)

Every compatibility decision of this batch is recorded here once; the feature entries reference this file instead of re-telling it.

## Builds from before `projects/` on a data root whose Projects this build created

[Projects the server creates are linked at their old place](2026-12-14-fix-layout-conflict-default-project.md). The old shape still supported: a build from 0.2.18 or earlier that opens a Project at `<root>/<id>`. It now reaches the Project's folder under `projects/` through the link, as it already did for a Project the [2026-11-20 migration](../0.2.19/2026-11-20-backward-compatibility.md) moved.

### Scope

Projects created from this build on, and the `default_project` seeded on a fresh data root. Projects that 0.2.19 to 0.2.22 created get no link, and a data root that already has both `<root>/<id>` and `<root>/projects/<id>` still stops at start.

### What you need to do

Nothing.

### Lifetime

Until 1.0, removed with the layout migration by the owner of core's `state/layout-migration/`. Its cleanup step deletes these links together with the ones the migration left.
