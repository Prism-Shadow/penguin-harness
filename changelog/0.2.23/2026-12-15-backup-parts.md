# Backup & move: back up and restore by part

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `plugins`, `server`, `web`, `cli`, `docs`
- **PR:** [#2253](https://github.com/Prism-Shadow/penguin-harness/pull/2253)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-15-backup-parts.zh.md)

Added the preinstalled `backup` plugin: Settings › Server › Backup & move and `penguin backup` back up a server by part — each Project's models and settings, the plugin list, the Agents, the conversations — or all four in one file, and restore each part here or on another computer.

## Details

- The page has five rows, Everything, Projects, Plugin list, Agents and Conversations, each with Back up, a download, and Restore…, which picks a file and opens a dialog. The dialog reads the whole file first and refuses one that is not a backup, is damaged or cut short, was made by a newer format, or lacks the part; then it shows who made the backup and when, one line of counts per part, the skipped items by name with why, and, only when something is already here, the choice to keep it (the default) or replace it. The progress has a Stop button. The row then shows what was restored and skipped and what is left to do, with a link to Archived chats and, when Projects or Agents were added or replaced, a Reload link that brings them into the app's lists.
- `penguin backup projects|plugins|agent-state|traces|all [--out]` downloads a backup and prints its counts and the Agents it left out. `penguin backup restore <part>|all <file>` prints the same plan and restores only with `--yes`, keeping what is here unless `--replace`.
- A backup file is a gzipped tar with no secret in it: API keys, the `[plugins]` table and vault values are left out, as are accounts, sign-ins, messaging bots, Workspace folders and usage. An Agent past the Agent package's caps is left out and named.
- A restore creates a missing Project through the host's own Project creation and installs each plugin from the registry into the Project that used it. Replacing a Project keeps the API keys entered here and its plugin table; replacing an Agent keeps its conversations and vault and saves a snapshot first. Restored scheduled tasks arrive switched off, and restored conversations go to Archived chats; restoring them again adds nothing.
- The routes are `GET /api/admin/backup/:part` and `POST /api/admin/backup/restore/{plan,projects,agent-state,traces}`, an admin's and a person's: the local API token gets `human_required`.
- The plugin face exports the `Snapshots` and `Traces` types, so a plugin can replace an Agent's State through the snapshot import and land conversations through the Trace import.
