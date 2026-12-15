# Web App: the update button sits beside the account, and an update is announced once after the restart

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `web`, `ui`, `desktop`
- **PR:** [#2237](https://github.com/Prism-Shadow/penguin-harness/pull/2237)

[中文版](2026-12-14-update-next-to-account.zh.md)

A software update now has one prompt: a compact outlined button at the right of the sidebar's account row. It appears only while there is something to do or something moving, and says where the update stands in plain text: **New version**, **Downloading 42%**, **Restart to update**, **Restarting…**. Its tooltip gives the full sentence with the version. A click opens a small update dialog whose title is the state, with one sentence and at most one button:

- A release on offer: **Download and update**, with a link to its release notes. Nothing is downloaded before that click.
- Downloading: the progress bar.
- Ready: **Install and restart** in the desktop app. It goes through the same path as before, so a window with unsaved edits can still call the update off. On a server it is **Restart and update**.

On a server, only an administrator sees the button, because only they can run the update. On the collapsed sidebar the same states appear as an icon button above the avatar.

The old update surfaces are gone: the avatar's update dot and its tooltip, the status line under **About** in the account menu, the update link after the version on the start page, and the "ready, restart to update" toast after a download. The **About PenguinHarness** dialog keeps its **Software Update** section for manual checks, failures and the reasons an install cannot update itself. In the desktop app its restart button now also reads **Install and restart**.

After the app runs a newer version, each account sees a small **Updated to vX.Y.Z** dialog once. **See what's new** opens the **About PenguinHarness** dialog at the release notes. The version the account last ran is kept in its preferences (`ui_prefs.lastSeenVersion`). An account without that record — a fresh install, a new account, or the first run of this release — gets the record and no notice.
