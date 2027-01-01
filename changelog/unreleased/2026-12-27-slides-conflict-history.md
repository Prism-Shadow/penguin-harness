# Restore a Slides edit overwritten in another window

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `use-bento-slides`

[中文版](2026-12-27-slides-conflict-history.zh.md)

When two windows changed the same title, AI Slides kept the later edit and saved the previous version under **File → Version history**. The notice no longer attributed the other edit to the Agent.

## Details

- Editing notes on different slides no longer triggered a conflict over the modification time.
- If Slides could not keep the previous version, the conflicting save stopped. The edits stayed in the editor for a retry.
