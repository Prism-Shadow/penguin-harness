# Marks say what they mean instead of being coloured dots

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`, `workbench`, `organization`, `agent`, `plugin`, `browser-automation`, `kit`

[中文版](2026-12-22-no-bare-dots.zh.md)

An unread reply and an available update used to be the same blue dot. An unread chat now has a heavier title and a message mark, and the App Center says how many updates there are.

## Details

- **App Center** and **Agents** in the sidebar end with a count and its word, such as "3 updates", or "3 waiting" when errors or requests are among them. The phone's menu button shows the count alone. A folded row has no room for a number, so it shows a dot, and its hint gives the count. In a narrow sidebar the name comes first, and the count goes when there is no room.
- New models count as one, because one button adds them all. Their number is in the hint and on the page.
- The App Center's cards show how many things wait on each page.
- An approval that a subagent waits for is an hourglass on the panel buttons, the panel's tab and the floating button.
- An app that runs in the background has a small window on its card, a chat's changed memories have a pencil, and an Agent's **Overview** tab says "1 update".
- A running background task, browser tab or company desk shows the turning ring used everywhere else.
