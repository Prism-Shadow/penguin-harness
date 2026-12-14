# Backup & move: the server after a restore

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `core`, `server`, `setting`, `trace`, `organization`
- **PR:** [#2217](https://github.com/Prism-Shadow/penguin-harness/pull/2217)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-backup-restore-runtime.zh.md)

The second part of Backup & move (PRFC-0049): what the server does with a data root restored from a backup. The Settings page that uses it follows.

- **Schedules and messaging bots stay off after a restore** until enabled — the old computer may still run them. Neither scheduler starts and no bot connects while the restore's mark is there; enabling them starts them at once, without a restart. Schedule files are not touched.
- **Admin routes for Settings › Backup & move** (`/api/admin/restore`): the last restore's report, what is still held off, and the data roots kept aside (`<root>.before-restore-<time>`) with their sizes; enable schedules and bots, dismiss the report, remove a data root kept aside. Admin only; every change takes a person's sign-in, never the local API token.
- **Plugins are installed again** on the first start after a restore onto another system or architecture: from the registry by name and version, or from the uploaded package kept in `plugins/archives/`. One that fails stays as it was and is named in the report.
- **Paths a Trace recorded on the old computer** lead to where the restore put them: a continued conversation runs in the restored Workspace, a conversation found only by its Trace is listed there, a fork attaches its own copies of earlier attachments, and files cited in company mode open.
- **A continued conversation whose model context names the old data root or Workspace** is compacted into a new context before its next run, so the model sees this computer's paths.
