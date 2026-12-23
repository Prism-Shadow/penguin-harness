# A backup that fails no longer deletes the one it was replacing

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `backup`, `docs`
- **PR:** [#2461](https://github.com/Prism-Shadow/penguin-harness/pull/2461)

[中文版](2026-12-23-backup-keeps-previous-file.zh.md)

Kept the earlier file when `penguin backup … --out <file>` names an existing backup and the new download does not finish.

## Details

- Downloaded and checked the new backup under a temporary name beside the file, then gave it the final name. The earlier backup used to be overwritten at the start and removed when the download was cut short.
