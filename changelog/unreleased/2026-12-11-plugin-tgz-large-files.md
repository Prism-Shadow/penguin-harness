# Installing a plugin tarball with large files no longer exits without a word

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `library/plugin`, `cli`, `server`
- **PR:** [#2149](https://github.com/Prism-Shadow/penguin-harness/pull/2149)
- **Issue:** [#2130](https://github.com/Prism-Shadow/penguin-harness/issues/2130)

[中文版](2026-12-11-plugin-tgz-large-files.zh.md)

`penguin plugin install <file.tgz>` now unpacks a tarball whose files are larger than a write stream's buffer, such as a workbench carrying base64 previews, and uploads it the same way as the unpacked folder. Before, `extractTarballToDirectory` paused reading the archive whenever a file's write stream filled up, and resumed only on that stream's `drain`. A stream that filled up on its file's last chunk was ended at once and never drained, so reading stopped with nothing pending: the CLI exited 0 without printing anything or sending the package. The extractor now waits, before each chunk of the archive, until every file being written has room again, and a write stream that finishes or closes gives its room back as well. A tarball past the caps is still refused with `tarballRefused` and a failing exit code.

The server's plugin installs that run without npm (registry and published-index downloads) read their tarball with the same function and may have stalled on such a package; this fix covers them too.
