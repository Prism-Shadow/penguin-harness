# Harness history can be read again after it failed

- **Date:** 2026-12-29
- **Type:** refactor
- **Scope:** `web`

[中文版](2026-12-29-rescue-views.zh.md)

When **Harness history** couldn't be read, its window showed the error and stayed empty until you opened it again. It now has a **Retry** button beside the words, and so has the comparison with the version before. Escape first takes back the question before a roll-back, and only the next one closes the window.

## Details

- The modules of a version are a tree that the arrow keys go through.
- The panel after a crash and the mark of safe mode are drawn with the component kit.
