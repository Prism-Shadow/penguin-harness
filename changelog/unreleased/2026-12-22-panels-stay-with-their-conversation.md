# Opening a conversation shows its panels in place, instead of sliding them open again

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `library/session`, `web`

[中文版](2026-12-22-panels-stay-with-their-conversation.zh.md)

Switching to a conversation whose side or bottom panel is open used to slide that panel in from nothing, and all the text beside it wrapped again on the way. The conversation you left also lost its panel while it was still on screen. A conversation now appears with its panels at their full size, and the one you leave keeps its own until it is gone.

While you resize the window, a panel follows its edge in the same frame. Before, the conversation moved back and forth beside it and its text wrapped to and fro.

- Pressing a panel's button, or its keys, still opens and closes it with the same motion.
- Coming back from a page without panels, such as Agents, does not play the motion either.
