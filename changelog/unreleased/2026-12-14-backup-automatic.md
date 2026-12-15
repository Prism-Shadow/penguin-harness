# Backup & move: automatic backups

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `backup`, `web`, `web-plugin`, `cli`
- **PR:** [#2227](https://github.com/Prism-Shadow/penguin-harness/pull/2227)
- **Issue:** [#2195](https://github.com/Prism-Shadow/penguin-harness/issues/2195)

[中文版](2026-12-14-backup-automatic.zh.md)

The last part of Backup & move (PRFC-0049): backups the server makes on a schedule. They are the backup plugin's, like the rest of the feature; the host gains only a generic system notification for plugin web halves.

- **Settings › Server › Backup & move › Automatic backups** (admins), off by default: a folder on the server's computer, daily or weekly, the time, how many to keep (7 by default), and whether they carry the secrets. The section is one form, saved with Save. Under it, the last successful backup and the next one; when the last one failed, why, and how many failed in a row.
- **The secrets without the passphrase.** Turning the secrets on asks for a passphrase once, typed twice. The server keeps a key pair: the public half encrypts each backup's secrets, the private half is stored only sealed under the passphrase, which is never stored. Restoring one of these backups asks for that passphrase; a new passphrase makes a new pair.
- **When.** The server's clock: every day, or every week on the weekday the settings were saved. A backup missed while the server was off runs once after its next start. One backup runs at a time: a backup made by hand that is still running delays the automatic one, which the page shows and can cancel like any other.
- **The folder must be there.** A removable drive not connected or a network folder not mounted is a failure, never a folder made on the computer's own disk instead.
- **Retention counts only automatic backups.** Each backup's `backup.json` now says what made it, `trigger: "manual"` or `"schedule"` (a file without it reads as manual; the format version is unchanged). After each automatic backup the folder keeps the newest `keep` automatic backups of this install; a file is deleted only when its name is a backup's and its `backup.json` says automatic backups made it from this data root. Backups saved there by hand, another computer's backups and every other file in the folder stay, and none of them counts.
- **They keep running during a restore's pause**, while the restored install holds its schedules and messaging bots off until enabled.
- **Three failures in a row** bring a system notification, once per streak (again only after a success): in every admin's open window, the browser's included, when notifications are turned on in its settings and the system allows them; in the desktop app it is an OS notification. With no window open there is none; the page still says how many failed.
- **`notifySystem({ title, body, tag? })`** on `@prismshadow/penguin-web-plugin`: a plugin's web half asks the Web App for a system notification behind the task-completion notification's own switch and permission, and learns whether it showed. The plugin never reads the Web App's storage and never asks for permission.
- **After the first backup made by hand**, the page suggests turning automatic backups on, until turned on or dismissed.
- **`penguin backup schedule status | set --folder <dir> --every daily|weekly [--at HH:MM] [--keep N] [--secrets] | off`**, through the server. Changing the schedule, on the page or here, needs a person's sign-in: an Agent's API token is refused.
