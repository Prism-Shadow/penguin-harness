# A new conversation waits for its Project's defaults

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `web`, `docs`
- **PR:** [#2333](https://github.com/Prism-Shadow/penguin-harness/pull/2333)

[中文版](2026-12-22-new-chat-waits-for-defaults.zh.md)

The new-chat page took a slow or failed read of the Project's new chat defaults for a Project without any. The first message then ran on `allow-all` in a temporary Workspace, even when the Project asks before every tool call and names a default Workspace. The page now waits for the defaults before it sends.

## Details

- A message sent before the defaults are read goes out once they are; the Send button shows that it waits.
- A failed read is tried again up to three times. If it still fails, the message stays in the box and the page says so, with a Retry. Pressing it takes the notice back and returns to the text box.
- The permission button shows a dimmed shield until the level is known, and a shield with a question mark, which reads it again, when reading it failed.
- A page left before the defaults arrived no longer keeps the temporary Workspace for the next visit.
- On a machine, the Project's approval mode wins over an older one in that machine's copy.
