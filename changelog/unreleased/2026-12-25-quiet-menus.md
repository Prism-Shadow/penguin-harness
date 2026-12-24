# The Agent list is quieter, and its menu holds actions alone

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `web`, `kit`, `agent`, `organization`

[中文版](2026-12-25-quiet-menus.zh.md)

The "…" menu of an Agent had thirteen entries, eight of them counts of what the Agent holds. It now has Settings, Cost Center and Export Agent, and Delete Agent for an Agent that can be deleted. What an Agent holds is on its settings page, as before.

A row shows the Agent's name and description. Its id is there only when two Agents have the same name. The number of conversations and the date of the last change are gone. "Kernel update needed" stands once above the list instead of in every row, except for Agents on another machine.

The three create buttons are one: New Agent, with a menu of the three ways to make it. The part is new in the component library, `CreateMenu`.

In a company's chart the CEO's menu no longer shows a Leave that can't be used, and the menu of the all-hands channel no longer explains why it has no Archive.
