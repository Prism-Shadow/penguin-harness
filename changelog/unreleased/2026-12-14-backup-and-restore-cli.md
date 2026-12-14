# Backup & move: back up a whole install into one file, restore it on another computer

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `core`, `server`, `cli`, `db`, `backup`
- **PR:** [#2214](https://github.com/Prism-Shadow/penguin-harness/pull/2214)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-backup-and-restore-cli.zh.md)

The first part of Backup & move (PRFC-0049): the backup file, `penguin backup` and `penguin restore`. The Settings page, the desktop app's restore and scheduled backups follow.

- **`penguin backup`** packs the whole data root into one `.tar.gz` — every Project, Agent, conversation and Trace, temporary Workspaces, accounts and settings, model configuration, installed plugins and app data. It reads the files directly, so it works while a server runs: each file is taken as it is when read, and `web.db` as one consistent copy. Dependency folders, Agents' tool environments, caches and logs (unless `--include-logs`) stay out. A Workspace outside the data root is listed with its size and packed only with `--include-workspace`. The disk's free space is checked first.
- **Secrets** — model API keys, Agents' vaults, messaging bots' credentials, sign-in refresh tokens, SSH passwords, plugin settings declared secret — are taken out of the copy. With `--secrets` they travel encrypted under a passphrase (scrypt and AES-256-GCM); without it they are left out, and the command says how many.
- **`penguin backup verify <file>`** checks the summary and every file's checksum.
- **`penguin restore <file>`** replaces the data root with the backup's while no server runs on it. The old data root is kept beside it as `<root>.before-restore-<time>`. Every path the data records is moved to this computer, between Windows, macOS and Linux and under another user name; Workspaces outside the data root are suggested under this home folder and can be remapped with `--map`. A backup from a newer version is refused. A restore cut short continues where it stopped. It ends with a report, also saved as `restore-report.json`: what came back, secrets to type in again, machines to set up again, Workspaces not found. Sign-ins are cleared, and schedules and bots are marked as waiting to be enabled.
- The `backup` plugin is preinstalled and carries the command; the restore is built into the CLI, so it works even when a plugin is broken.
