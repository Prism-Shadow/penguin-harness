# Core, server: a Project the server creates is linked at its old place, so an older build can't make a second folder for it

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `core`, `server`
- **PR:** [#2202](https://github.com/Prism-Shadow/penguin-harness/pull/2202)
- **Issue:** [#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192)

[中文版](2026-12-14-fix-layout-conflict-default-project.zh.md)

A build from before the `projects/` level (0.2.18 and earlier) opens every Project at `<root>/<id>`. On a data root whose Project folder this build made under `projects/` (most often a fresh root's `default_project`), nothing was at that old place, so the older build's first write there (renaming the Project, saving a model, creating an Agent) made a second, real folder with its own `.project_config.toml`. The next start of this build then stopped with `LayoutMigrationError` (`project_folder_conflict`), and the desktop app could not start.

## Details

- Creating a Project, and seeding `default_project` on a fresh data root, now leaves the same link at `<root>/<id>` that the layout migration leaves for a Project it moves: a relative symbolic link on POSIX, a directory junction on Windows. An older build's writes there land in the Project's folder. If anything is already at that name, it is left as it is and no link is made.
- Deleting a Project also removes the link at its old place when the link points to that Project.
- What compatibility this keeps, and for how long: [2026-12-14 backward compatibility](2026-12-14-backward-compatibility.md).
