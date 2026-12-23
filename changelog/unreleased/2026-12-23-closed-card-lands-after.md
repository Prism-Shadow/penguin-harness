# Closing a long run no longer jumps on a slow computer

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-23-closed-card-lands-after.zh.md)

When you closed a long run of steps on a slow or busy computer, the conversation could scroll away from the line you had pressed. The view now waits for the closing to end.

## Details

- After a card closes, the view brings its line back if it is out of sight. That step ran after a fixed time, which could be before the closing had ended.
- Closing takes the same time and looks the same as before.
