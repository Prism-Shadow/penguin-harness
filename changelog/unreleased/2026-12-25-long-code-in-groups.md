# A code block of thousands of lines grows as smoothly as a short one

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `kit`, `web`

[中文版](2026-12-25-long-code-in-groups.zh.md)

Each time an Agent added a few words to a long code block, the page laid out and painted all of its lines. Lines are now kept in groups of 100: finished groups stay as they are, and groups out of view are skipped. Finding, selecting and copying still reach every line, and the block is as wide and as high as before. Pinned headings in a conversation are also no longer searched for with every word.
