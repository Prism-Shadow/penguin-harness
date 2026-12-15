# Backup & move: the server after a restore

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `backup`, `core`, `server`, `docs`
- **PR:** [#2217](https://github.com/Prism-Shadow/penguin-harness/pull/2217)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-backup-restore-runtime.zh.md)

The second part of Backup & move (PRFC-0049): what the server does with a data root restored from a backup, in the preinstalled `backup` plugin's server module. The Settings page that uses it follows.

- **Routes for Settings › Backup & move** (`/api/admin/backup/restore`): the last restore's report, what the server still holds at boot, and the data roots kept aside (`<root>.before-restore-<time>`) with their sizes; enable schedules and messaging bots, which starts them at once without a restart; dismiss the report; remove a data root kept aside. Admin only; every change takes a person's sign-in, never the local API token. A server where no Project runs the backup module answers them `404`.
- **Plugins are installed again** when the backup module first comes up after a restore onto another system or architecture: from the registry by name and version, or from the uploaded package kept in `plugins/archives/`, through the server's own plugin installer, and the server then loads them. One that fails stays as it was and is named in the report.
- **A conversation whose open model context names a data root or Workspace that has since moved** (by the data root's relocation record) gets a new context before its next run, assembled where they are now. With compaction configured, the old context is summarized first, as a model switch does; with none, the new context opens with the hand-off note that names the old context's Trace file.
- The plugin face (`@prismshadow/penguin-server/plugin`) also exports the plugin installer (`PluginPackages`) and the App's re-assembly (`Reassembly`), as types, and the server offers the installer to plugin modules.
