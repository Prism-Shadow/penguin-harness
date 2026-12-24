# An app opens sooner the first time on a busy Mac

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `library/workbench`, `server`, `desktop`, `web`

[中文版](2026-12-24-app-first-open.zh.md)

An app is compiled when it is opened for the first time, and again after an update of PenguinHarness. On a Mac with much else to do, the desktop app could take ten seconds and more for this. It now takes two to three, and the server still answers everything else meanwhile.

## Details

- In the desktop app on macOS, apps are compiled in a process of their own that ranks with the app's server, because macOS gave the thread used before very little of a busy processor. Windows, Linux and a server started from a terminal keep the thread.
- Opening the App Center gets the compiler ready when no app there has been opened since the update, or ever. It takes about a second off the first opening, and its memory is given back after a minute without work.
- An app that is already compiled opens as fast as before, also after a restart.
