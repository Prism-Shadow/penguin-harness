# A panel closes smoothly after you come back to a conversation

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/session`

[中文版](2026-12-24-panel-closes-after-coming-back.zh.md)

After a visit to a page without panels, such as Agents, the first press that closed the right or the bottom panel made it vanish at once. Now it glides shut, as every other time.

## Details

- After such a visit, a terminal whose shell you ended also kept its old text in the panel until you closed the panel. Now the panel offers a new terminal at once.
