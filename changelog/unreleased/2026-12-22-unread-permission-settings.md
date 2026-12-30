# A misspelled permission setting takes the stricter reading

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `project`, `web`, `docs`
- **PR:** [#2334](https://github.com/Prism-Shadow/penguin-harness/pull/2334)

[中文版](2026-12-22-unread-permission-settings.zh.md)

A misspelled `approval_mode` in a Project's config file read as "no default", so conversations started from the new-chat page ran on `allow-all`. It now reads as `always-ask`. The Defaults tab of Project settings quotes the line as written, and the server log names the file and the value once. The command policy follows the same rule: a switch that is neither `true` nor `false` turns the policy on instead of off.

## Details

- Any `approval_mode` that is not one of the four modes counts, an empty one included, as does a `default_chat` that is not a table. An absent key still means no default.
- A `command_policy` that is not a table is on with the factory rules. A `rules` that is not a list means the factory rules too.
- A command policy rule without a name is enforced under its place in the list (`rule 2`). A rule without a pattern still guards nothing; the Security policy tab and the log now name it.
- On both tabs Save is open while the file holds such a value, and writes what the tab shows.
- API: `approvalModeUnread` on `GET /api/projects/:projectId/chat-defaults`, `unread` on `GET /api/projects/:projectId/command-policy`.
- Core: `readCommandPolicy` replaces the exported `parseCommandPolicy`, and `readChatApprovalMode` is new.
