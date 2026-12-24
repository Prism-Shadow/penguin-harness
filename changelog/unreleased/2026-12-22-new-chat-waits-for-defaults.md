# A new conversation waits for its Project's defaults

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `web`, `docs`
- **PR:** [#2333](https://github.com/Prism-Shadow/penguin-harness/pull/2333)

[中文版](2026-12-22-new-chat-waits-for-defaults.zh.md)

The new-chat page took a slow or failed read of the Project's new chat defaults for a Project without any. The first message then ran on `allow-all` in a temporary Workspace, even when the Project asks before every tool call and names a default Workspace. The page now waits for the defaults before it sends.

## Details

- A message sent before the defaults are read stays in the input box and goes out once they are. Editing it, or going to choose another Agent or folder, takes the send back.
- A failed read is tried again up to three times. If it still fails, the page says so and offers Retry.
- A page left before the defaults arrived no longer keeps the temporary Workspace for the next visit.
