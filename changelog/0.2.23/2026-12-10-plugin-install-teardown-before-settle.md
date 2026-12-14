# Plugin tarball extraction and asset downloads finish their teardown before they settle

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `library/plugin`, `cli`
- **PR:** [#2123](https://github.com/Prism-Shadow/penguin-harness/pull/2123)

[中文版](2026-12-10-plugin-install-teardown-before-settle.zh.md)

`extractTarballToDirectory` now settles only after every file it opened is closed, on a refusal as on success. Before, a refused tarball rejected while its destroyed write streams were still opening their files, so `penguin plugin install <file.tgz>` removing its scratch directory straight afterwards could fail on macOS with `ENOTEMPTY` in place of the refusal message.

`fetchStream` now waits for the body cancellation its stall watchdog started before it returns. Before, a release-asset download cut for silence handed the install to the next mirror while the abandoned body was still being torn down.
