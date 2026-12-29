# Misspelled keys in a Project's permission settings are named

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `core`, `project`, `web`, `docs`
- **PR:** [#2586](https://github.com/Prism-Shadow/penguin-harness/pull/2586)

[中文版](2026-12-22-unknown-permission-keys.zh.md)

A misspelled key in a Project's config file, such as `aproval_mode`, had no effect and nothing said so. The Defaults and Security policy tabs of Project settings now name such keys, and the server log names the file and the keys once.

## Details

- It covers the keys of `[default_chat]` and `[command_policy]`.
- The key still has no effect, because a newer version may know it. Saving the tab removes it, as before.
- API: `unknownKeys` on `GET /api/projects/:projectId/chat-defaults` and `GET /api/projects/:projectId/command-policy`.
