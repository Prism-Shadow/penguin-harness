# The conversation list comes at once after a start, however many conversations there are

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `trace`
- **PR:** [#2382](https://github.com/Prism-Shadow/penguin-harness/pull/2382)

[中文版](2026-12-23-first-list-after-start.zh.md)

After every start the server compares its index of conversations with the files on disk. It asked for the files one after another and wrote every entry again, whether it had changed or not, which took many seconds for an Agent with thousands of conversations. It now writes only what changed and asks for the files in short runs, with other requests answered in between.
