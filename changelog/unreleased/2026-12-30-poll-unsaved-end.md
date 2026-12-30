# `penguin session input` says when the end of a run isn't saved

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `session`

[中文版](2026-12-30-poll-unsaved-end.zh.md)

When the disk is full or can't be written, part of a Session waits in memory until it can be saved. Without `-m`, `penguin session input` read the history on disk and could print the answer of an earlier run as if it were the last one.

It now prints that text with the reason on stderr and exits 1. Under `--json` the object has the error `session_unsaved` and no `lastRun`. Ask again once the Session is saved.
