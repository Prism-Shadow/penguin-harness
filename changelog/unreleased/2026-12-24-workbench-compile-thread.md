# The server keeps answering while an app is compiled

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `library/workbench`, `server`, `desktop`

[中文版](2026-12-24-workbench-compile-thread.zh.md)

When an app was compiled, after an edit or an update of PenguinHarness, the server answered nothing else for a second or more: other pages waited, and a reply being written stopped. Apps are now compiled on a thread of their own, and everything else goes on.

## Details

- An app is checked as before, and its errors are told in the same words. The version already running serves until the new one is ready.
- The thread ends when nothing has been compiled for a minute, which gives its memory back. Quitting no longer waits for a compile.
- If the thread can't be started, the server compiles as before and says so in its log.
