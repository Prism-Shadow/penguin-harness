# Find opens and folds step groups around the line you are at

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-23-find-keeps-the-line.zh.md)

A search in a conversation opens its folded groups of steps, and closing the find bar folds them again. Both could push the line you were reading off the screen, and a conversation you left while searching came back at another place. Now that line, or the match you went to, stays where it is. If it is inside a group that folds, the head of the group takes its place.
