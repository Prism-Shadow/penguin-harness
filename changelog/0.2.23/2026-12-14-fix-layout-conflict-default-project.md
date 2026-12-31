# Core, server: a Project with a second folder from an older build no longer stops the start

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `core`, `server`
- **PR:** [#2202](https://github.com/Prism-Shadow/penguin-harness/pull/2202)
- **Issue:** [#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192)

[中文版](2026-12-14-fix-layout-conflict-default-project.zh.md)

A build from before the `projects/` level (0.2.18 and earlier) opens every Project at `<root>/<id>`. On a data root whose Project folder this build made under `projects/` (most often a fresh root's `default_project`), nothing was at that old place, so the older build's first write there (renaming the Project, saving a model, creating an Agent) made a second, real folder with its own `.project_config.toml`. The next start of this build then stopped with `LayoutMigrationError` (`project_folder_conflict`), and the desktop app could not start.

## Details

- **When one of the two folders is untouched, the start goes on.** Untouched means it holds only the built-in Agents, with no conversation, Workspace, draft, Memory or organization. The start moves the untouched folder to `<root>/.layout-conflicts/<id>-<UTC time>/` and uses the other one. If both folders are untouched, the top-level one is moved. If both hold work, the start still stops and nothing is moved. The message now names what each folder holds, why there are two, and where to move the one the user doesn't keep. Nothing is ever deleted.
- **New Projects get a link at their old place.** Creating a Project, and seeding `default_project` on a fresh data root, now leaves the link at `<root>/<id>` that the layout migration leaves for a Project it moves: a relative symbolic link on POSIX, a directory junction on Windows. An older build's writes there land in the Project's folder.
- **Each start adds the link for Projects that don't have one.** This covers Projects created by 0.2.19 to 0.2.22.
- **Limits on the link:** a link is made only when nothing is already at that name, and only for an id containing an underscore. The server and its plugins create their own top-level folders as they need them, named in one word or kebab-case, so a link can't take over one of them. An older build writing to a Project without a link is handled by the first point.
- Deleting a Project also removes the link at its old place when the link points to that Project.
- What compatibility this keeps, and for how long: [2026-12-14 backward compatibility](2026-12-14-backward-compatibility.md).
