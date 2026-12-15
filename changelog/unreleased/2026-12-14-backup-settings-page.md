# Backup & move: the Settings page and the desktop app's restore

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `backup`, `web`, `desktop`, `cli`, `core`
- **PR:** [#2219](https://github.com/Prism-Shadow/penguin-harness/pull/2219)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-backup-settings-page.zh.md)

The second visible part of Backup & move (PRFC-0049): the backup plugin's page in Settings › Server, and restoring from a backup in the desktop app. Both are the plugin's contributions; the host gains only the generic shell-step bridge below.

- **Settings › Server › Backup & move** (admins). «Back up now» measures what the backup holds, part by part with sizes, and lists the Workspaces outside the data root with their sizes, none ticked to begin with. Logs are optional. A passphrase typed twice carries the secrets, encrypted; the dialog says plainly that a forgotten passphrase cannot be recovered, and, without one, which secrets a restore leaves to type in again. The backup runs on the server while conversations keep running, its progress shown on every admin's page; it ends with the file's path and «Show in folder» in the desktop app, or a download in a browser. One backup runs at a time, and it can be cancelled.
- **The last restore's report** stays on the page until dismissed: what is left to do — secrets, machines, Workspaces not found, plugins — and the schedules and messaging bots held at boot, with «Enable all» or one kind at a time.
- **The data roots a restore moved aside** (`<root>.before-restore-<time>`) are listed with their size, to show in the file manager or delete after a confirmation.
- **Restore from a backup in the desktop app**: from the page, or from a notice while the install holds no conversation. Choose the file, read its summary, give the passphrase or skip the secrets, map Workspaces from other paths, confirm — the app stops its server, runs `penguin backup restore`, starts the server again and shows what is left to do. Dismissing the notice is kept on the server, for every admin and window. A browser shows the `penguin backup restore` command instead.
- **Shell steps** (desktop and CLI). A shipped CLI command can declare subcommands a desktop window may have the app run (`shellStep`); the backup declares `backup restore`. The app's window gets a generic bridge (`penguinWindow.shellStep`): the system's file and folder dialogs, and running a declared command on the app's own CLI, optionally with its server stopped around it. Under `PENGUIN_SHELL_STEP=1` the CLI registers only declared steps and answers in JSON lines; the app refuses any other command before it stops anything, and hands a command only a file its own dialog returned.
- Starting a backup, cancelling one, downloading its file and dismissing the notice need a person's sign-in: an Agent's API token is refused.
