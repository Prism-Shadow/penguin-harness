# Escape ends what an input method composes, and the list stays

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-escape-while-composing.zh.md)

Escape pressed to drop a half-typed Chinese word no longer closes the Agent list behind `/agent`, clears the Agent search, cancels a new API key or closes a channel's `@` list. In the `@` list the arrow keys choose the input method's candidates while it is composing.
