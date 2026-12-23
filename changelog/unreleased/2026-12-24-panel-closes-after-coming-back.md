# A panel closes smoothly after you come back to a conversation

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/session`

[中文版](2026-12-24-panel-closes-after-coming-back.zh.md)

After a visit to a page without panels, such as Agents, the first press that closed the right or the bottom panel made it vanish at once. Now it glides shut, as every other time.

## Details

- The panel also counted as out of sight until that press. Now the files and the terminal in it are active as soon as the conversation is back.
