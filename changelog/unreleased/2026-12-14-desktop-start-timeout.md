# Desktop: a slow first start is waited for, and a failed one is explained with Retry

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `desktop`, `server`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Issue:** [#2194](https://github.com/Prism-Shadow/penguin-harness/issues/2194)

[中文版](2026-12-14-desktop-start-timeout.zh.md)

The desktop app gave the server it starts 30 seconds to announce its port and otherwise quit with an error box showing a bare stack trace ("Timed out waiting for the embedded server's port announcement"). It now waits for as long as the server is working, and a start that does fail is explained in a window that offers Retry.

- **Start progress from the server.** A server started with a port file (`PENGUIN_PORT_FILE`) prints a line as it begins each start step (`[server] starting: <step>`) and repeats it every 5 seconds while the step lasts, with the seconds the step has taken. A server run from a terminal prints nothing new. The format is exported at `@prismshadow/penguin-server/start-progress`.
- **No fixed time limit.** The app keeps waiting while the server process is alive and printing. It gives up only when the process exits, or prints nothing at all for 120 seconds.
- **Start window.** When starting the server takes longer than 0.8 seconds, a small window shows the current step. After 10 seconds it also shows the time taken. After 30 seconds it adds a note that the first start after installing or updating can take a few minutes, with **Open Log** and **Quit**. The window closes when the main window appears; closing it quits the app.
- **Failures in the same window.** The error box is gone. The window says what happened (the server exited, stopped responding, or did not answer where it announced). It also shows the reason the server printed, if any, the step it was on, the last lines of its output and the path of `desktop.log`. It offers **Retry**, **Open Log** and **Quit**. A failed restart after a crash ends in the same window.
- **No leftover process.** A start that fails stops the server process before it reports, so a retry does not find the data root's `server.lock` held by a server that never answers.
