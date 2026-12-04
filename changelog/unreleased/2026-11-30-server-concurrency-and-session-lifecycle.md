# Session cleanup and concurrent creates

- **Date:** 2026-11-30
- **Type:** fix
- **Scope:** `server`, `web`
- **PR:** [#1996](https://github.com/Prism-Shadow/penguin-harness/pull/1996)

[中文版](2026-11-30-server-concurrency-and-session-lifecycle.zh.md)

Deleting a Session now closes its Dock terminals. A follow-up sent while Stop is finishing runs as a new turn.

## API errors

- Simultaneous requests for the same Agent, organization, or user return one `201`; duplicates return `409`.
- When several requests delete the same organization, one succeeds and the rest return `404` instead of `500`.
- Model settings reject unsupported client types with `400` without saving them. Chat New shows session-creation errors and keeps the draft.
