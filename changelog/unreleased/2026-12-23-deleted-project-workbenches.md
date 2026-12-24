# A Project made again under a deleted Project's id starts with its own workbenches

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`, `library/project`, `library/workbench`
- **PR:** [#2411](https://github.com/Prism-Shadow/penguin-harness/pull/2411)

[中文版](2026-12-23-deleted-project-workbenches.zh.md)

Deleting a Project now lets go of its Agents' loaded workbenches and folder watchers, as deleting an Agent already did. Before, a Project created again under the same id met the deleted Project's running workbenches: its Self-Evolution Workbench showed "No Benchmarks yet" until the server restarted.

## Details

- `Workbenches.releaseProject(projectId)` releases every Agent of the Project; `ProjectService.destroyProject` calls it after the Project's records are gone and before its folder is removed.
- Nothing on disk changes. A Project that already shows this gets its Benchmarks at the next server start.
