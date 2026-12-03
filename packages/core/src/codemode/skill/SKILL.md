---
name: codemode
description: Read several files in one CodeMode script and return the JSON fields or summaries needed for the task.
short_description: Read several files and return compact JSON.
short_description_zh: 批量读取文件并返回精简的 JSON 结果。
version: 2026.12.02.1
---

# CodeMode

Use the built-in `codemode` tool for batch reads and comparisons. Pass `description`, `code`, and optionally `input`. Keep the description short and write it in the user's language.

In the script, `input` is a read-only JSON object and `tools.read_file` uses the current Session's permissions. Check each result's `kind` and `truncated` fields before parsing its content. Use `Promise.allSettled` when one refused or failed read should leave the other results available.

Await each read and return a JSON value containing the fields needed for the task. For a single file whose full content the model needs, use `read_file` directly.
