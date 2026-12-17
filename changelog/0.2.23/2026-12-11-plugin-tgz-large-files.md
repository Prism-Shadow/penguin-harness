# Regression tests: a plugin tarball with large files unpacks and installs whole

- **Date:** 2026-12-11
- **Type:** process
- **Scope:** `library/plugin`, `cli`
- **PR:** [#2149](https://github.com/Prism-Shadow/penguin-harness/pull/2149)
- **Issue:** [#2130](https://github.com/Prism-Shadow/penguin-harness/issues/2130)

[中文版](2026-12-11-plugin-tgz-large-files.zh.md)

Tests only; no behaviour changes. `penguin plugin install <file.tgz>` exited 0 without printing anything or sending the package when the tarball held files larger than a write stream's buffer, such as a workbench carrying base64 previews. The tar 8 rewrite of `extractTarballToDirectory` ([#2141](https://github.com/Prism-Shadow/penguin-harness/pull/2141)) already fixes this, because it waits for each chunk's write before it ends the file. Two tests now hold the fix in place:

- `library/plugin/test/tarball-extract-large.test.ts`: a tarball of a few MB whose large text files come before small ones unpacks every file with its bytes, and the same package over the unpacked cap the caller passes is refused, naming the cap.
- `packages/cli/test/plugin-commands.test.ts`: such a tarball installs the same way as its directory, and one that unpacks past the server's 50 MB is refused with the reason, a failing exit code and nothing posted.
