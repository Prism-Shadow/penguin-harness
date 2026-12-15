# Backup & move: back up a whole install into one file, restore it on another computer

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `backup`, `core`, `server`, `docs`
- **PR:** [#2214](https://github.com/Prism-Shadow/penguin-harness/pull/2214)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-backup-and-restore-cli.zh.md)

The first part of Backup & move (PRFC-0049): the backup file, `penguin backup` and `penguin backup restore`, all in the preinstalled `backup` plugin. The Settings page, the desktop app's restore and scheduled backups follow.

- **`penguin backup`** packs the whole data root into one `.tar.gz` — every Project, Agent, conversation and Trace, temporary Workspaces, accounts and settings, model configuration, installed plugins and app data. It reads the files directly, so it works while a server runs: each file is taken as it is when read, and `web.db` as one consistent copy. Dependency folders, Agents' tool environments, caches and logs (unless `--include-logs`) stay out. A Workspace outside the data root is listed with its size and packed only with `--include-workspace`. The disk's free space is checked first.
- **Secrets** — model API keys, Agents' vaults, messaging bots' credentials, sign-in refresh tokens, SSH passwords, plugin settings declared secret — are taken out of the copy. With `--secrets` they travel encrypted under a passphrase (scrypt and AES-256-GCM); without it they are left out, and the command says how many.
- **`penguin backup verify <file>`** checks the summary and every file's checksum.
- **`penguin backup restore <file>`** replaces the data root with the backup's while no server runs on it. The old data root is kept beside it as `<root>.before-restore-<time>`. Every path the data records is moved to this computer, between Windows, macOS and Linux and under another user name; Workspaces outside the data root are suggested under this home folder and can be remapped with `--map`. A backup from a newer version is refused. A restore cut short continues where it stopped. It ends with a report, also saved as `restore-report.json`: what came back, secrets to type in again, machines to set up again, Workspaces not found. Sign-ins are cleared, and schedules and messaging bots are held at the next start until they are turned on. The CLI compiles the command in, so it needs no server and no plugin loader.
- **A data root's relocation record.** A data root can record that its places moved (`relocations.json`: from where to where, and between which systems). Traces are never rewritten; a resumed or forked conversation, the conversation list's index of Traces, a file an organization's message cites and the assistant's text in a conversation's history all find a path recorded before the move where the record says it is now.
- **Start holds.** The server can be told, in `web.db`, to leave the schedulers or the messaging bots stopped at its next start; a held part starts once it is released, without a restart. A company's calendar events are held with the schedules.
- `penguin auth login`, `penguin backup --secrets` and the restore's passphrase prompt fail at once when their input ends before a line, instead of exiting as if they had succeeded.
