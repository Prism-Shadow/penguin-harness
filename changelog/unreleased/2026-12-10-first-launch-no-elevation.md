# A first launch asks for no permissions; CPU and memory collection is opt-in and works on macOS and Windows

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `desktop`, `web`, `plugins`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Issue:** [#2128](https://github.com/Prism-Shadow/penguin-harness/issues/2128)
- **Breaking:** yes — the Task Manager shows no CPU or memory until an administrator turns collection on

[中文版](2026-12-10-first-launch-no-elevation.zh.md)

The desktop app no longer asks for an administrator password at launch. On macOS the automatic `penguin` install now tries only the unprivileged link at `/usr/local/bin/penguin`. On a Mac without Homebrew, creating that directory needs root, so the launch records the command as needing permission and does not prompt. The page then shows a dismissible banner, "The 'penguin' command is not installed: adding it to /usr/local/bin needs administrator permission.", with an **Install 'penguin' command…** button. The administrator prompt appears only after that button, the application-menu item or the command-palette entry. A banner closed with its cross stays closed in that browser. A cancelled prompt stops both the automatic attempt and the banner, as a declined prompt did before. Windows (user PATH) and the Linux AppImage (`~/.local/bin`) never elevated and are unchanged. An existing `penguin` link keeps working.

The Task Manager collects CPU and memory only when the new **Collect CPU and memory** setting is on. It is off by default, and administrators change it under Settings › Plugins › Task Manager. While it is off, the server reads no `/proc`, runs no `ps` and no PowerShell, and the page lists the processes without the CPU and memory columns. An administrator sees **Turn on** under the summary; a member sees who can turn it on. `GET /api/me/tasks` reports the state as `systemUsage: { collecting, canChange }`.

With collection on, the figures now appear on macOS and Windows as well as on Linux, without elevation. macOS reads one `ps -A -o pid=,ppid=,rss=,time=` per sample; Windows reads `Win32_Process` twice in one PowerShell run. CPU stays the share of one core between two readings, as on Linux, and a process's figures include its live child processes.

## Compatibility

Data roots that already exist get the same default, so a Linux server whose Task Manager showed CPU and memory shows none after the update. An administrator restores the figures with **Turn on** on the Task Manager page, or under Settings › Plugins › Task Manager.
