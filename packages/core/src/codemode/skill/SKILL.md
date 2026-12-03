---
name: codemode
description: Read files and stage related file changes in one CodeMode script.
short_description: Read files or prepare one batch of file changes.
short_description_zh: 批量读取文件，或准备一批待审的文件改动。
version: 2026.12.03.2
---

# CodeMode

Use `codemode({ description, code, input })` when a script can read several files and return the fields needed for the task. `input` is a read-only JSON object. Check each read's `kind` and `truncated` fields before parsing its content. Use `Promise.allSettled` when a failed read should leave other results available.

Use `tools.edit_file` and `tools.write_file` to stage concrete UTF-8 file changes. Await every call. A write returns `{ planned: true }` when the host has staged it. The script can compose several edits to the same file. Reads still see the current filesystem. When the script returns, the host asks once for approval of the complete diff. The result reports `files_applied` after the host applies the changes.

A read that requires separate approval returns `approval_unavailable` during preparation. Read it directly before preparing the plan. For a single file whose full content the model needs, use `read_file` directly.

In an active Agent foreground command, use `penguin codemode --file <script.js> --json` to submit an existing script. Use `penguin codemode - --json` when piping in the script. Supply parameters with either `--input-json` or `--input-file`.
